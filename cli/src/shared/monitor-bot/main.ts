/**
 * The entry of the monitor-bot container (`node /app/main.js`, charts/monitor `bot`): reads its config and each
 * app bot's token file, long-polls every distinct bot, serves Alertmanager's webhooks inside the namespace (`/alert/<slot>`) and
 * `/healthz`, and posts the daily report. One process serves every app bot of the values. Nothing here is imported by the CLI;
 * images/monitor-bot builds this folder into its own image.
 */
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import type { IncomingMessage, ServerResponse } from "node:http"
import { randomBytes } from "node:crypto"
import { pathToFileURL } from "node:url"
import { parsePayload } from "./alerting.js"
import { createBot } from "./bot.js"
import type { MonitorBot } from "./bot.js"
import { alertmanager, loki, prometheus } from "./clients.js"
import type { Fetch } from "./clients.js"
import { parseConfig } from "./config.js"
import type { BotConfig, BotEntry } from "./config.js"
import type { Sources } from "./handlers.js"
import { everyDay, localDate } from "./schedule.js"
import { fileStore, ownerKey } from "./owners.js"
import { TelegramError, telegram } from "./telegram.js"

const log = (line: string): void => {
    process.stderr.write(`${new Date().toISOString()} ${line}\n`)
}

/**
 * The entries grouped into bots: one per token and project. The first project of a token polls it; another project sharing the same token
 * polls nothing (two pollers of one token conflict, and one chat must never see two apps), so it learns no chat and its alerts wait, which is logged.
 */
export const groupByToken = (entries: readonly BotEntry[], tokenOf: (entry: BotEntry) => string, warn: (line: string) => void): { readonly token: string; readonly poll: boolean; readonly entries: BotEntry[] }[] => {
    const groups: { token: string; project: string; poll: boolean; entries: BotEntry[] }[] = []
    for (const entry of entries) {
        const token = tokenOf(entry)
        const same = groups.find((group) => group.token === token && group.project === entry.project)
        if (same !== undefined) {
            same.entries.push(entry)
            continue
        }
        const poller = groups.find((group) => group.token === token && group.poll)
        if (poller !== undefined) warn(`${entry.project}/${entry.env} shares the bot of ${poller.project}: it learns no chat, so its alerts wait (one bot per app)`)
        groups.push({ token, project: entry.project, poll: poller === undefined, entries: [entry] })
    }
    return groups.map(({ token, poll, entries: members }) => ({ token, poll, entries: members }))
}

const readBody = async (request: IncomingMessage, limit: number): Promise<string> => {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of request) {
        const buffer = chunk as Buffer
        size += buffer.length
        if (size > limit) throw new Error("the body passes its limit")
        chunks.push(buffer)
    }
    return Buffer.concat(chunks).toString("utf8")
}

const poll = async (bot: MonitorBot, client: ReturnType<typeof telegram>, name: string, stopped: () => boolean, listening: (now: boolean) => void): Promise<void> => {
    let offset = 0
    let backoff = 1000
    while (!stopped()) {
        try {
            const updates = await client.updates(offset, 50)
            backoff = 1000
            listening(true)
            for (const update of updates) {
                offset = Math.max(offset, update.update_id + 1)
                await bot.handle(update)
            }
        } catch (error: unknown) {
            listening(false)
            const conflict = error instanceof TelegramError && error.code === 409
            log(`${name}: ${conflict ? "another poller holds this bot (409); waiting" : error instanceof Error ? error.message : String(error)}`)
            await new Promise((resolve) => setTimeout(resolve, conflict ? 30_000 : backoff))
            backoff = Math.min(backoff * 2, 60_000)
        }
    }
}

/** This bot's username, asked until Telegram answers: a bot that starts while it is unreachable must still poll later, or it never learns a chat. */
const usernameOf = async (client: ReturnType<typeof telegram>, name: string, stopped: () => boolean): Promise<string | null> => {
    for (let backoff = 1000; !stopped(); backoff = Math.min(backoff * 2, 60_000)) {
        try {
            return await client.username()
        } catch (error: unknown) {
            log(`${name}: getMe failed, asking again: ${error instanceof Error ? error.message : String(error)}`)
            await new Promise((resolve) => setTimeout(resolve, backoff))
        }
    }
    return null
}

/** Starts the service from the config file. */
export const start = (config: BotConfig, fetcher: Fetch): Promise<() => void> => {
    const sources: Sources = {
        prometheus: prometheus(config.prometheus, fetcher),
        loki: config.loki === null ? null : loki(config.loki, fetcher),
        alertmanager: alertmanager(config.alertmanager, fetcher),
        grafana: config.grafana,
        renderer: config.renderer,
        memoryAlertPercent: config.memoryAlertPercent,
        diskAlertPercent: config.diskAlertPercent,
        server: config.server,
        offsetMinutes: config.reportOffsetMinutes,
        now: () => Date.now(),
    }
    const tokens = new Map(config.bots.map((entry) => [entry.slot, readFileSync(entry.tokenFile, "utf8").trim()]))
    const groups = groupByToken(config.bots, (entry) => tokens.get(entry.slot) ?? "", log)
    // One store of learned owner chats for every bot, on the container's volume (config.state).
    const store = fileStore(config.state, log)
    const bySlot = new Map<number, MonitorBot>()
    /** The slots whose bot polls Telegram and was answered at its last try. */
    const hearing = new Set<number>()
    let stopped = false
    const bots: MonitorBot[] = []
    for (const group of groups) {
        const client = telegram(config.telegram, group.token, fetcher)
        const name = group.entries.map((entry) => `${entry.project}/${entry.env}`).join(", ")
        let username = ""
        const bot = createBot(group.entries, { telegram: client, get username() { return username }, sources, id: () => randomBytes(6).toString("base64url"), log, store })
        bots.push(bot)
        for (const entry of group.entries) bySlot.set(entry.slot, bot)
        // Not awaited: one bot that Telegram does not answer holds up neither the others nor the webhooks.
        if (group.poll) void usernameOf(client, name, () => stopped).then(async (answered) => {
            if (answered === null) return
            username = answered
            const listening = (now: boolean): void => {
                for (const entry of group.entries) if (now) hearing.add(entry.slot); else hearing.delete(entry.slot)
            }
            listening(true)
            await poll(bot, client, name, () => stopped, listening)
        })
    }
    const server = createServer((request: IncomingMessage, response: ServerResponse) => {
        const done = (status: number, text: string): void => {
            response.writeHead(status, { "content-type": "text/plain" }).end(text)
        }
        // 200 also while a bot does not listen: a restart mends no unreachable Telegram and no missing /start. The words and /metrics say it.
        const states = bots.flatMap((one) => one.known()).map(({ entry, chat }) => ({ entry, chat, listening: hearing.has(entry.slot) }))
        if (request.method === "GET" && request.url === "/healthz") {
            const wrong = states.filter((one) => !one.listening || !one.chat).map((one) => `${ownerKey(one.entry)}: ${one.listening ? "no /start from the owner yet" : "not listening"}`)
            done(200, wrong.length === 0 ? "ok" : `ok, but ${wrong.join("; ")}`)
            return
        }
        if (request.method === "GET" && request.url === "/metrics") {
            const series = (name: string, value: (one: (typeof states)[number]) => boolean): string[] => [`# TYPE ${name} gauge`, ...states.map((one) => `${name}{project="${one.entry.project}",env="${one.entry.env}"} ${value(one) ? "1" : "0"}`)]
            done(200, `${[...series("monitor_bot_listening", (one) => one.listening), ...series("monitor_bot_chat_known", (one) => one.chat)].join("\n")}\n`)
            return
        }
        const match = /^\/alert\/(\d{1,2})$/.exec(request.url ?? "")
        const bot = match === null ? undefined : bySlot.get(Number(match[1]))
        if (request.method !== "POST" || match === null || bot === undefined) {
            done(404, "no such receiver")
            return
        }
        readBody(request, 1_048_576)
            .then(async (text) => {
                await bot.notify(Number(match[1]), parsePayload(text))
                done(200, "posted")
            })
            .catch((error: unknown) => {
                log(`alert slot ${match[1] ?? "?"}: ${error instanceof Error ? error.message : String(error)}`)
                done(500, "not posted")
            })
    })
    server.listen(config.listen, "0.0.0.0")
    const stopReport = everyDay(
        config.reportHour,
        config.reportOffsetMinutes,
        async (atMs) => {
            for (const bot of bots) await bot.report(localDate(atMs, config.reportOffsetMinutes)).catch((error: unknown) => {
                log(`daily report: ${error instanceof Error ? error.message : String(error)}`)
            })
        },
        {
            now: () => Date.now(),
            setTimer: (ms, run) => {
                const timer = setTimeout(run, ms)
                return { cancel: () => { clearTimeout(timer) } }
            },
        },
        (error) => { log(`daily report: ${error instanceof Error ? error.message : String(error)}`) },
    )
    log(`monitor-bot serves ${String(config.bots.length)} app bot(s) on ${String(groups.length)} token(s); webhooks on :${String(config.listen)}`)
    return Promise.resolve(() => {
        stopped = true
        stopReport()
        server.close()
    })
}

/** True when this file is the process's entry (the container), never when the specs import it. */
const isEntry = (): boolean => process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href

if (isEntry()) {
    const file = process.env.MONITOR_BOT_CONFIG ?? "/app/config.json"
    const stop = await start(parseConfig(readFileSync(file, "utf8")), fetch)
    for (const signal of ["SIGTERM", "SIGINT"] as const)
        process.on(signal, () => {
            stop()
            process.exit(0)
        })
}
