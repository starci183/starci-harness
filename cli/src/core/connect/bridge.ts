import { bridgeCycle, releaseBridge, runBridge, takeBridge } from "../integration/telegram-bridge.js"
import { bridgeLiveness, channelCounts, connectedChannel, loadTelegram, readChannel, telegramBot, tokenSource, withChannelStore } from "../integration/telegram.js"
import { EXIT_USAGE, Refusal } from "../../shared/errors.js"
import { callerRole } from "../../shared/role.js"
import type { VerbContext, VerbResult } from "../../shared/verb.js"

/** What `connect telegram bridge` does: run the bridge, or report its liveness. */
export const BRIDGE_MODES = ["run", "status"] as const

/** Run the release alert bridge or report its liveness without contacting Telegram. */
export const telegramBridge = async (context: VerbContext, mode: string | undefined, once: boolean): Promise<VerbResult<unknown>> => {
    const action = BRIDGE_MODES.find((known) => known === mode)
    if (action === undefined) throw new Refusal("CLI_USAGE", `connect telegram bridge takes ${BRIDGE_MODES.join(" or ")}, not ${String(mode)}`, EXIT_USAGE)
    const config = loadTelegram()
    if (action === "status") {
        const { channel, counts } = withChannelStore((db) => ({ channel: readChannel(db), counts: channelCounts(db) }))
        const liveness = bridgeLiveness(channel, config)
        const data = { liveness, pid: channel.bridgePid, beat: channel.bridgeBeat, configured: tokenSource(config) !== null, chat: channel.chatId !== null, ...counts }
        const bridgeBeatSuffix = channel.bridgeBeat === null ? "" : ` (pid ${String(channel.bridgePid ?? "-")}, beat ${channel.bridgeBeat})`
        return { data, message: `telegram bridge: ${liveness}${bridgeBeatSuffix}` }
    }
    if (callerRole() === "debug") throw new Refusal("ROLE_REFUSED", "connect telegram bridge run is the owner's host service; Debug reads its status")
    const bot = telegramBot(config)
    connectedChannel()
    if (!takeBridge(config.staleSeconds)) return { data: { ran: false, reason: "another bridge holds the lock" }, message: "telegram bridge: another bridge is alive on this host; nothing to do" }
    if (once) {
        const cycle = await bridgeCycle(bot).finally(releaseBridge)
        const lines = [...cycle.sweep.sent.map((key) => `sent ${key}`), ...cycle.sweep.failed.map((key) => `send failed ${key}`)]
        return { data: { ran: true, ...cycle }, message: ["telegram bridge: one cycle", ...lines].join("\n") }
    }
    context.progress(`telegram bridge: running (pid ${String(process.pid)})`)
    await runBridge(bot, context.progress).finally(releaseBridge)
    return { data: { ran: true }, message: "telegram bridge: stopped" }
}
