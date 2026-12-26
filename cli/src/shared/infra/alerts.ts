import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { openCore } from "../state/ledger.js"
import { recipientPolicyFile } from "./policy.js"

/**
 * An app environment names its own alert bot with `monitoring.alerts.telegram` of its .starcistacks/application-stacks.yaml: `member`, a sealed
 * member holding ALERTS_TELEGRAM_BOT_TOKEN, and `owner`, the owner's plain Telegram username. These are the reads of that declaration and of
 * the registered checkouts that other verbs share. Which keys a member holds is read from its sops envelope, whose key names are plain.
 */

/** The key of an app's alert-bot member that holds the bot token (equal to @starci/hfs stack/monitoring.mts ALERT_BOT_TOKEN_KEY). */
export const ALERT_BOT_TOKEN_KEY = "ALERTS_TELEGRAM_BOT_TOKEN"

/** A Telegram username as the owner writes it: `@name` or `name`, 5 to 32 letters, digits and underscores, a letter first. */
export const TELEGRAM_USERNAME = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/

/** The owner username of a config value, lower case without its `@` (Telegram matches usernames case-insensitively), or null when it is none. */
export const ownerUsernameOf = (value: unknown): string | null => (typeof value === "string" && TELEGRAM_USERNAME.test(value.trim()) ? value.trim().replace(/^@/, "").toLowerCase() : null)

/** The value at a dotted path of parsed YAML or JSON, read leniently; `starci app check` (HFS_STACKS_SHAPE) owns the shape's refusals. */
export const fieldAt = (value: unknown, path: string): unknown =>
    path.split(".").reduce<unknown>((at, key) => (typeof at === "object" && at !== null && key in at ? (at as Record<string, unknown>)[key] : undefined), value)

const recordOf = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

/** The key names of a sops YAML document (its top-level keys but `sops`), read without opening it. */
export const sealedKeyNames = (text: string): string[] => {
    return Object.keys(recordOf(parse(text))).filter((key) => key !== "sops")
}

/** The project an app checkout's hfs.json names, or null. */
export const projectOf = (root: string): string | null => {
    try {
        const project = fieldAt(JSON.parse(readFileSync(join(root, "hfs.json"), "utf8")), "project")
        return typeof project === "string" && project !== "" ? project : null
    } catch {
        return null
    }
}

/** The public age recipient of a server's own key (packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml `servers.<id>.server`), or null. */
export const serverRecipientOf = (id: string, infraDir: string): string | null => {
    const file = recipientPolicyFile(infraDir)
    const recipient = fieldAt(recordOf(fieldAt(parse(readFileSync(file, "utf8")), "servers"))[id], "server")
    return typeof recipient === "string" && recipient !== "" ? recipient : null
}

/** The repository roots this harness knows (its registered ledgers, retired ones left out). */
export const registeredRoots = (): string[] => {
    const db = openCore()
    try {
        return (db.prepare("SELECT repo_root FROM ledgers WHERE state != 'retired'").all() as { repo_root: string }[]).map((row) => row.repo_root)
    } finally {
        db.close()
    }
}

