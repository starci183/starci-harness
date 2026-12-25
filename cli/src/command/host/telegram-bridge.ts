import { setTimeout as sleep } from "node:timers/promises"
import { registeredRepositories } from "./project-registry.js"
import { asRefusal } from "../../shared/errors.js"
import { now } from "../../shared/state/ledger.js"
import { inOrder } from "../../shared/sequential.js"
import { chatName, connectedChannel, processAlive, readChannel, sendMessage, withChannelStore } from "../../shared/integration/telegram.js"
import type { Channel, TelegramBot, TelegramConfig, TelegramUpdate } from "../../shared/integration/telegram.js"
import type { ReleaseNotice } from "./release-notices.js"
import { hostReleaseFailures, hostReleaseNoticesOf, polledFailedRuns, releaseNoticesOf } from "./release-notices.js"
import { configuredLanesRoot } from "../../shared/config/lanes.js"
import { projectOf } from "../../shared/state/work.js"
import type { Project } from "../../shared/state/work.js"

interface Notice extends ReleaseNotice {
    readonly project: Project
}

/** The registered repositories with the project each belongs to; a repository with no fit project is skipped. */
const repositoryProjects = async (): Promise<{ readonly repo: string; readonly project: Project }[]> => {
    const found = await inOrder(registeredRepositories(), async (repo) => {
        try {
            return [{ repo, project: await projectOf(repo, false) }]
        } catch {
            return []
        }
    })
    return found.flat()
}

/** The failed runs of the automatic release workflows (.config.example/telegram.yaml `releaseWorkflows`) of every registered repository, since `since`: a failure to fix, told once per run. */
const releaseNotices = async (since: string, config: TelegramConfig): Promise<Notice[]> => {
    if (!config.notices.includes("release")) return []
    const repositories = await repositoryProjects()
    if (repositories.length === 0) return []
    const recorded = hostReleaseFailures(configuredLanesRoot())
    const found = await inOrder(repositories, async ({ repo, project }) =>
        [...releaseNoticesOf(project, await polledFailedRuns(repo, config.releaseWorkflows, config.releasePollMinutes), since), ...hostReleaseNoticesOf(project, repo, recorded, since)].map((notice) => ({ ...notice, project })),
    )
    return found.flat().sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key))
}

/** Claims a notice to send: new, or failed with tries left; a notice sent or being sent is never claimed again. */
const claim = (notice: Notice, chatId: string, tries: number): boolean =>
    withChannelStore((db) => {
        const row = db.prepare("SELECT status, tries FROM telegram_notices WHERE key = ?").get(notice.key)
        if (row === undefined) {
            db.prepare("INSERT INTO telegram_notices (key, kind, project, project_root, workflow_id, subject, text, status, tries, chat_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, 'sending', 1, ?, ?)").run(
                notice.key,
                "release",
                notice.project.key,
                notice.project.root,
                null,
                notice.subject,
                notice.text,
                chatId,
                now(),
            )
            return true
        }
        if (row.status !== "failed" || Number(row.tries) >= tries) return false
        db.prepare("UPDATE telegram_notices SET status = 'sending', tries = tries + 1, chat_id = ?, at = ? WHERE key = ?").run(chatId, now(), notice.key)
        return true
    })

/** How many notices the minute's budget still allows. */
const allowance = (perMinute: number): number =>
    withChannelStore((db) => perMinute - Number(db.prepare("SELECT COUNT(*) AS n FROM telegram_notices WHERE kind = 'release' AND status IN ('sent', 'sending') AND at > ?").get(new Date(Date.now() - 60_000).toISOString())?.n ?? 0))

/** What one sweep did. */
export interface Sweep {
    readonly sent: readonly string[]
    readonly failed: readonly string[]
    readonly deferred: number
}

/**
 * Sends the owner every fact not sent yet, oldest first, within the minute's budget: each fact is claimed once by its key before
 * it is sent. The rest wait for the next sweep. Failed deliveries are retried up to sendTries.
 */
export const sweepNotices = async (bot: TelegramBot, channel: Channel & { readonly chatId: string; readonly connectedAt: string }): Promise<Sweep> => {
    const { config } = bot
    const notices = await releaseNotices(channel.connectedAt, config)
    const sent: string[] = []
    const failed: string[] = []
    let budget = allowance(config.sendPerMinute)
    let deferred = 0
    await inOrder(notices, async (notice) => {
        if (budget <= 0) {
            if (claimable(notice.key, config.sendTries)) deferred += 1
            return
        }
        if (!claim(notice, channel.chatId, config.sendTries)) return
        budget -= 1
        try {
            const messageId = await sendMessage(bot, channel.chatId, notice.text)
            withChannelStore((db) => db.prepare("UPDATE telegram_notices SET status = 'sent', message_id = ?, sent_at = ?, error = NULL WHERE key = ?").run(messageId, now(), notice.key))
            sent.push(notice.key)
        } catch (error: unknown) {
            const refusal = asRefusal(error)
            withChannelStore((db) => db.prepare("UPDATE telegram_notices SET status = 'failed', error = ? WHERE key = ?").run(`${refusal.code}: ${refusal.message}`, notice.key))
            failed.push(notice.key)
        }
    })
    return { sent, failed, deferred }
}

const claimable = (key: string, tries: number): boolean =>
    withChannelStore((db) => {
        const row = db.prepare("SELECT status, tries FROM telegram_notices WHERE key = ?").get(key)
        return row === undefined || (row.status === "failed" && Number(row.tries) < tries)
    })

/** Moves the stored offset past the updates read. */
export const advanceOffset = (updates: readonly TelegramUpdate[]): void => {
    const next = Math.max(...updates.map((update) => update.update_id + 1))
    if (Number.isFinite(next)) withChannelStore((db) => db.prepare("UPDATE telegram_channel SET update_offset = MAX(update_offset, ?) WHERE id = 1").run(next))
}

/** The chats that wrote to the bot among the updates, newest message last, by chat id. */
export const chatsOf = (updates: readonly TelegramUpdate[]): Map<string, string> =>
    new Map(updates.flatMap((update) => (update.message === undefined || update.message.from?.is_bot === true || update.message.chat.type !== "private" ? [] : [[String(update.message.chat.id), chatName(update.message.chat)] as const])))

/**
 * Takes the bridge's one lock on this host: false when another live bridge beat within staleSeconds. The lock holder stamps
 * its beat every cycle; a holder that finds another pid in the lock stops.
 */
export const takeBridge = (staleSeconds: number): boolean =>
    withChannelStore((db) => {
        const channel = readChannel(db)
        const fresh = channel.bridgeBeat !== null && Date.now() - Date.parse(channel.bridgeBeat) <= staleSeconds * 1000
        if (channel.bridgePid !== null && channel.bridgePid !== process.pid && fresh && processAlive(channel.bridgePid)) return false
        db.prepare("UPDATE telegram_channel SET bridge_pid = ?, bridge_beat = ? WHERE id = 1").run(process.pid, now())
        return true
    })

/** Gives the bridge's lock back, when this process holds it. */
export const releaseBridge = (): void => {
    withChannelStore((db) => db.prepare("UPDATE telegram_channel SET bridge_pid = NULL, bridge_beat = NULL WHERE id = 1 AND bridge_pid = ?").run(process.pid))
}

/** Stamps the bridge's beat; false when another bridge holds the lock now. */
const beat = (): boolean => withChannelStore((db) => db.prepare("UPDATE telegram_channel SET bridge_beat = ? WHERE id = 1 AND bridge_pid = ?").run(now(), process.pid).changes > 0)

/** The bridge only sends release alerts. Chat discovery is the sole reader of incoming messages. */
export const bridgeCycle = async (bot: TelegramBot): Promise<{ readonly sweep: Sweep }> => ({ sweep: await sweepNotices(bot, connectedChannel()) })

export const runBridge = async (bot: TelegramBot, log: (line: string) => void): Promise<void> => {
    for (;;) {
        if (!beat()) {
            log("telegram bridge: another bridge holds the lock; stopping")
            return
        }
        try {
            const cycle = await bridgeCycle(bot)
            for (const key of cycle.sweep.sent) log(`sent ${key}`)
            for (const key of cycle.sweep.failed) log(`send failed ${key}`)
            await sleep(Math.max(1, bot.config.pollSeconds) * 1000)
        } catch (error: unknown) {
            const refusal = asRefusal(error)
            log(`telegram bridge: ${refusal.code}: ${refusal.message}`)
            if (refusal.code === "TELEGRAM_TOKEN_REJECTED") throw refusal
            await sleep(5000)
        }
    }
}
