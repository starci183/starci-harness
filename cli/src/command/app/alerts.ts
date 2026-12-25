import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { parse, parseDocument } from "yaml"
import { botWithToken, loadTelegram } from "../../shared/integration/telegram.js"
import type { TelegramConfig } from "../../shared/integration/telegram.js"
import { promptHidden } from "../../shared/infra/local.js"
import { ALERT_BOT_TOKEN_KEY, fieldAt, ownerUsernameOf, projectOf, sealedKeyNames } from "../../shared/infra/alerts.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { declaredUnits, resolveUnit } from "../../shared/stack-units.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { runHfs } from "../../shared/hfs/hfs.js"
import { appRootAbove, appStore } from "../../shared/hfs/hfs.js"

/**
 * `starci app alerts --env <env> [--owner @username] [--token]`: declares an app environment's own alert bot (contexts/machine/monitoring/alert-bot.yaml), the
 * owner's one step. It writes `monitoring.alerts.telegram` (`member`, default `alerts`, and `owner`, the owner's plain Telegram username)
 * into .starcistacks/application-stacks.yaml, and, when the member holds no ALERTS_TELEGRAM_BOT_TOKEN yet (or with `--token`), asks the token
 * at a masked prompt, checks it with the Bot API (getMe) and seals it with `starci app secret set` (the member's own recipients). It then names
 * the bot to open and Start: the server's monitor bot learns the chat from that message. Which keys the member holds is read from its plain
 * sops key names, so nothing is opened to write the username, and it works when the member is sealed only to the server and CI keys.
 */

/** The unit `--env` names over the app's declaration: a unit id as it is, a bare environment holding one stack resolved; refused when unknown or ambiguous. */
const unitOf = (root: string, env: string): string => {
    try {
        return resolveUnit(declaredUnits(parse(readFileSync(join(root, ".starcistacks", "application-stacks.yaml"), "utf8"))), env)
    } catch (error: unknown) {
        throw new Refusal("ALERTS_ENV_UNKNOWN", error instanceof Error ? error.message : String(error))
    }
}

/**
 * Sets one value of a YAML file and keeps every other line byte for byte: the document is edited through `yaml`, and every line its
 * re-serialisation merely reformats (a flow map's padding) is taken back from the original. Refused when the re-serialisation moves lines
 * (the edit is then made by hand).
 */
export const setYamlPreserving = (text: string, path: readonly string[], value: unknown): string => {
    const options = [{ lineWidth: 0, flowCollectionPadding: false }, { lineWidth: 0, flowCollectionPadding: true }] as const
    const original = text.split("\n")
    // The option that keeps the most lines as written: its round trip differs from the original only in reformatted lines, never in their count.
    const best = options
        .map((option) => ({ option, round: parseDocument(text).toString(option).split("\n") }))
        .filter((candidate) => candidate.round.length === original.length)
        .map((candidate) => ({ ...candidate, same: candidate.round.filter((line, index) => line === original[index]).length }))
        .sort((left, right) => right.same - left.same)[0]
    if (best === undefined) throw new Refusal("ALERTS_CONFIG_UNEDITABLE", `the YAML would be rewritten beyond the edit; set ${path.join(".")} by hand`)
    const doc = parseDocument(text)
    doc.setIn(path, value)
    const edited = doc.toString(best.option).split("\n")
    // A line diff of the round trip against the edit (LCS): an unchanged line is the original's, an added or changed one the edit's.
    const left = best.round
    const table = Array.from({ length: left.length + 1 }, () => new Array<number>(edited.length + 1).fill(0))
    for (let i = left.length - 1; i >= 0; i -= 1)
        for (let j = edited.length - 1; j >= 0; j -= 1) {
            const row = table[i] ?? []
            row[j] = left[i] === edited[j] ? (table[i + 1]?.[j + 1] ?? 0) + 1 : Math.max(table[i + 1]?.[j] ?? 0, row[j + 1] ?? 0)
        }
    const out: string[] = []
    let i = 0
    let j = 0
    while (i < left.length || j < edited.length) {
        if (i < left.length && j < edited.length && left[i] === edited[j]) {
            out.push(original[i] ?? "")
            i += 1
            j += 1
        } else if (j < edited.length && (i >= left.length || (table[i]?.[j + 1] ?? 0) >= (table[i + 1]?.[j] ?? 0))) {
            out.push(edited[j] ?? "")
            j += 1
        } else i += 1
    }
    return out.join("\n")
}

/** The seams of the setup: the masked prompt, the seal through `app secret set`, the sealed store, and the http of the Bot API. */
export interface AlertSetupSeams {
    readonly prompt: (label: string) => Promise<string>
    readonly sealToken: (member: string, token: string) => Promise<void>
    readonly open: (file: string) => Readonly<Record<string, string>>
    readonly fetcher: typeof fetch
    readonly config: TelegramConfig
}

/** What the setup did. */
export interface AlertSetup {
    readonly member: string
    readonly owner: string
    /** The bot's username (getMe), or null when its token is sealed to keys this machine lacks. */
    readonly bot: string | null
    readonly tokenSealed: boolean
    readonly configChanged: boolean
}

/** The bot's username by its token (getMe); a rejected token is refused TELEGRAM_TOKEN_REJECTED. */
const botNameOf = async (token: string, seams: Pick<AlertSetupSeams, "config" | "fetcher">): Promise<string> =>
    (await botWithToken(seams.config, token, seams.fetcher).call("getMe", {}, z.looseObject({ username: z.string() }))).username

/** Declares the owner username (and the member) of one environment's alert bot, and seals its token when the member lacks it or `token` asks. */
export const setupAlerts = async (root: string, env: string, options: { readonly owner?: string; readonly member?: string; readonly token: boolean }, seams: AlertSetupSeams): Promise<AlertSetup> => {
    const file = join(root, ".starcistacks", "application-stacks.yaml")
    const text = readFileSync(file, "utf8")
    const environments = fieldAt(parse(text), "environments")
    const environment = typeof environments === "object" && environments !== null ? (environments as Record<string, unknown>)[env] : undefined
    if (environment === undefined) throw new Refusal("ALERTS_ENV_UNKNOWN", `environments.${env} is not declared in ${file}`)
    const declared = fieldAt(environment, "monitoring.alerts.telegram.member")
    const member = options.member ?? (typeof declared === "string" && declared !== "" ? declared : "alerts")
    if (!/^[a-z][a-z0-9-]*$/.test(member)) throw new UsageError(`--member ${member} is no member name`)
    const ownerField = options.owner ?? fieldAt(environment, "monitoring.alerts.telegram.owner")
    const ownerText = typeof ownerField === "string" ? ownerField : ownerField === undefined ? undefined : JSON.stringify(ownerField)
    if (ownerText === undefined) throw new Refusal("ALERTS_OWNER_MISSING", `environments.${env}.monitoring.alerts.telegram.owner is not set: pass --owner @<your Telegram username>`)
    const owner = ownerUsernameOf(ownerText)
    if (owner === null) throw new UsageError(`${ownerText} is no Telegram username (@name: 5 to 32 letters, digits and underscores, a letter first)`)
    const memberFile = join(root, ".starcistacks", env, "secrets", `${member}.enc.yaml`)
    const keys = existsSync(memberFile) ? sealedKeyNames(readFileSync(memberFile, "utf8")) : []
    let bot: string | null
    let tokenSealed = false
    if (options.token || !keys.includes(ALERT_BOT_TOKEN_KEY)) {
        const token = (await seams.prompt(`${ALERT_BOT_TOKEN_KEY} of ${env} (the token BotFather gave)`)).trim()
        if (token === "") throw new Refusal("ALERTS_TOKEN_MISSING", "no token was given; nothing was sealed")
        bot = await botNameOf(token, seams)
        await seams.sealToken(member, token)
        tokenSealed = true
    } else {
        try {
            const token = seams.open(memberFile)[ALERT_BOT_TOKEN_KEY]?.trim() ?? ""
            bot = token === "" ? null : await botNameOf(token, seams)
        } catch {
            // The member is sealed to the server and CI keys only: the bot is named without its username.
            bot = null
        }
    }
    // Written as the owner typed it, with its `@`; matched case-insensitively on the server.
    const written = `@${ownerText.trim().replace(/^@/, "")}`
    const prefix = ["environments", env, "monitoring", "alerts", "telegram"]
    let next = text
    if (declared !== member) next = setYamlPreserving(next, [...prefix, "member"], member)
    if (fieldAt(environment, "monitoring.alerts.telegram.owner") !== written) next = setYamlPreserving(next, [...prefix, "owner"], written)
    const configChanged = next !== text
    if (configChanged) writeFileSync(file, next)
    return { member, owner: written, bot, tokenSealed, configChanged }
}

/** The owner's next step: open the bot and press Start, in the owner's words. */
export const startLine = (setup: AlertSetup, project: string, env: string): string =>
    setup.bot === null ? `Mở bot cảnh báo của ${project} ${env} và bấm Start (từ tài khoản ${setup.owner}).` : `Mở bot @${setup.bot} và bấm Start (từ tài khoản ${setup.owner}).`

export const appAlertsVerb = defineVerb({
    path: ["app", "alerts"],
    summary: "declare an environment's own alert bot (monitoring.alerts.telegram: member and the owner's plain Telegram username), seal its token at a masked prompt when the member lacks it, and name the bot to Start: the server's monitor bot learns the owner's chat from that message; never the harness bot",
    effect: "local-write",
    roles: ["owner"],
    schema: "starci/app-alerts",
    flags: {
        env: { kind: "string", summary: "the unit (<env>/<stack>, or a bare environment holding one stack) whose alert bot it is", required: true },
        owner: { kind: "string", summary: "the owner's Telegram username (@name); kept from the config when omitted" },
        member: { kind: "string", summary: "the sealed member of the token (default: the declared one, else alerts)" },
        token: { kind: "boolean", summary: "ask and seal the token again even when the member holds one" },
    },
    // The prompt is the masked one of `vps` (a redirected stdin gives the token), the seal is `app secret set` with the token as its stdin.
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const root = appRootAbove(context.cwd)
        const unit = unitOf(root, flags.env)
        const store = await appStore(root)
        const setup = await setupAlerts(root, unit, { ...(flags.owner === undefined ? {} : { owner: flags.owner }), ...(flags.member === undefined ? {} : { member: flags.member }), token: flags.token }, {
            prompt: (label) => promptHidden(label, false),
            sealToken: async (member, token) => {
                const sealed = await runHfs({ ...context, cwd: root }, "secret", ["set", "--env", unit, member, ALERT_BOT_TOKEN_KEY], false, () => token)
                if ((sealed.exitCode ?? 0) !== 0) throw new Refusal("ALERTS_TOKEN_NOT_SEALED", `starci app secret set --env ${unit} ${member} ${ALERT_BOT_TOKEN_KEY} failed; nothing else was changed`)
            },
            open: store.open,
            fetcher: fetch,
            config: loadTelegram(),
        })
        const project = projectOf(root) ?? root
        const start = startLine(setup, project, unit)
        const done = [
            setup.configChanged ? `environments.${unit}.monitoring.alerts.telegram is {member: ${setup.member}, owner: "${setup.owner}"}` : `environments.${unit}.monitoring.alerts.telegram already names ${setup.owner}`,
            setup.tokenSealed ? `${ALERT_BOT_TOKEN_KEY} is sealed into ${setup.member}` : `${setup.member} already holds ${ALERT_BOT_TOKEN_KEY}`,
        ]
        return {
            data: { env: unit, member: setup.member, owner: setup.owner, bot: setup.bot, tokenSealed: setup.tokenSealed, configChanged: setup.configChanged },
            message: `alerts: ${done.join("; ")}.\n${start}\nThe next vps up routes ${unit}'s alerts to the server's monitor bot, which connects the chat when ${setup.owner} writes to the bot and posts the alerts that waited.`,
        }
    },
})
