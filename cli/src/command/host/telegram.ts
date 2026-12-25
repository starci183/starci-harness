import { advanceOffset, chatsOf, sweepNotices } from "./telegram-bridge.js"
import { bridgeLiveness, channelCounts, connectedChannel, getUpdates, loadTelegram, readChannel, sendMessage, storeChat, telegramBot, tokenSource, withChannelStore } from "../../shared/integration/telegram.js"
import { secretHome } from "../../shared/config/secret-env.js"
import { EXIT_USAGE, Refusal } from "../../shared/errors.js"
import { callerRole } from "../../shared/role.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { BRIDGE_MODES, telegramBridge } from "./telegram-bridge-step.js"

const ACTIONS = ["discover-chat", "status", "notify", "bridge"] as const

const CONNECTED = "StarCi is connected. This chat receives automatic release failure alerts."

/** Stores the owner chat the bot was written from, the one `--chat` names when several wrote. */
const discoverChat = async (bot: ReturnType<typeof telegramBot>, flags: { readonly chat: string | undefined }): Promise<VerbResult<unknown>> => {
    const offset = withChannelStore(readChannel).offset
    const updates = await getUpdates(bot, offset, 0)
    const chats = chatsOf(updates)
    const picked = flags.chat ?? (chats.size === 1 ? [...chats.keys()][0] : undefined)
    if (picked === undefined) {
        if (chats.size === 0) throw new Refusal("TELEGRAM_NO_CHAT", "no private chat wrote to the bot since the last read: the owner sends the bot any message (/start), then runs this again")
        const chatsText = [...chats].map(([id, name]) => `${id} (${name})`).join(", ")
        throw new Refusal("TELEGRAM_CHAT_AMBIGUOUS", `several chats wrote to the bot; pick one with --chat: ${chatsText}`)
    }
    const name = chats.get(picked)
    if (name === undefined) throw new Refusal("TELEGRAM_NO_CHAT", `chat ${picked} did not write to the bot since the last read; chats: ${[...chats.keys()].join(", ") || "none"}`)
    storeChat(picked, name, 0)
    advanceOffset(updates)
    await sendMessage(bot, picked, CONNECTED)
    return { data: { chat: { id: picked, name } }, message: `telegram: owner chat ${name} (${picked}) stored; new release failures will be reported here` }
}

/** What `host telegram status` reports: the token, the owner chat, the bridge and the notice counts. */
const telegramStatus = (config: ReturnType<typeof loadTelegram>): VerbResult<unknown> => {
    const { channel, counts } = withChannelStore((db) => ({ channel: readChannel(db), counts: channelCounts(db) }))
    const source = tokenSource(config)
    const bridge = bridgeLiveness(channel, config)
    const data = { variable: config.tokenVariable, configured: source !== null, source, chat: channel.chatId === null ? null : { id: channel.chatId, name: channel.chatName, connectedAt: channel.connectedAt }, bridge, ...counts }
    const token = source === null ? `${config.tokenVariable} not set (${secretHome(config.tokenVariable)})` : `${config.tokenVariable} set (${source})`
    const chat = channel.chatId === null ? "no owner chat (host telegram discover-chat)" : `owner chat ${channel.chatName ?? channel.chatId} since ${channel.connectedAt ?? "-"}`
    return { data, message: `telegram: ${token}; ${chat}; bridge ${bridge}; notices ${JSON.stringify(counts.notices)}` }
}

/**
 * `starci host telegram <discover-chat|status|notify|bridge>`: the owner's Telegram channel, its one home. `discover-chat`
 * reads the bot's updates once and stores the chat that wrote to it (the owner sends the bot a message first; `--chat` picks one
 * of several) in the host store, never in a repository; facts older than that moment are never sent. `status` reports the
 * channel without calling Telegram; `notify` sends every fact due once (the bridge does it every cycle); `bridge <run|status>`
 * runs the bridge as the host service or reports its liveness (command/host/telegram-bridge-step.ts). The bot token (.config.example/telegram.yaml
 * tokenVariable) is read by the secret loader, from the environment or the harness .config/secret.env, and refused TELEGRAM_NOT_CONFIGURED when
 * neither sets it.
 */
export const hostTelegramVerb = defineVerb({
    path: ["host", "telegram"],
    summary: "Telegram release alerts: discover-chat connects a private chat, status reports the connection, notify sends pending alerts and bridge runs the service",
    effect: "remote",
    roles: ["owner", "debug"],
    schema: "starci/telegram-channel",
    flags: {
        action: { kind: "string", required: true, positional: true, summary: "discover-chat, status, notify or bridge" },
        mode: { kind: "string", positional: true, summary: `bridge: ${BRIDGE_MODES.join(" or ")}` },
        chat: { kind: "string", summary: "discover-chat: the chat id to store when several chats wrote to the bot" },
        once: { kind: "boolean", summary: "bridge run: send pending alerts once, then exit" },
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const action = ACTIONS.find((known) => known === flags.action)
        if (action === undefined) throw new Refusal("CLI_USAGE", `host telegram takes ${ACTIONS.join(", ")}, not ${flags.action}`, EXIT_USAGE)
        if (action === "bridge") return telegramBridge(context, flags.mode, flags.once)
        if (flags.mode !== undefined || flags.once) throw new Refusal("CLI_USAGE", `host telegram ${action} takes no ${flags.mode ?? "--once"}; they are bridge's`, EXIT_USAGE)
        const config = loadTelegram()
        if (action === "status") {
            return telegramStatus(config)
        }
        if (callerRole() === "debug") throw new Refusal("ROLE_REFUSED", `host telegram ${action} is the owner's; Debug reads host telegram status`)
        const bot = telegramBot(config)
        if (action === "notify") {
            const sweep = await sweepNotices(bot, connectedChannel())
            return { data: sweep, message: `telegram notify: sent ${String(sweep.sent.length)}, failed ${String(sweep.failed.length)}, deferred ${String(sweep.deferred)}` }
        }
        return await discoverChat(bot, flags)
    },
})
