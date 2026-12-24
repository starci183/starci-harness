import { createHash } from "node:crypto"
import { appendFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { z } from "zod"
import { Refusal } from "../errors.js"
import type { SettingValue } from "../infra/host-roles.js"
import { LOCAL, machineSettingCall } from "../config/machines.js"

/**
 * The service `backup.pull` of infra/roles.yaml: copies the newest age-encrypted database dump of each named app from its registry repository
 * to a folder of this machine (contexts/machine/backup/why.yaml). A dump is an OCI artifact tagged with its UTC time; the manifest and the file
 * are held to their sha256 digests before a copy counts, and only a verified copy lets older ones go. The copy stays encrypted: nothing here
 * decrypts, names or asks for the key that opens it.
 */

/** The service id of the role catalog. */
export const BACKUP_SERVICE = "backup.pull"
/** Days without a good pull (or without a newer dump) after which the machine warns. */
export const ALARM_DAYS = 10
/** The note the copy folder holds while a warning stands. */
export const WARNING_FILE = "BACKUP IS OLD.txt"

const LOG_FILE = "pull.log"
const STATE_FILE = "state.json"
const HOUR = 3_600_000
const DAY = 24 * HOUR
/** The wait after a failed try before the schedule tries again. */
const RETRY_MS = 6 * HOUR
/** A standing warning is shown again at most this often. */
const NOTIFY_MS = 20 * HOUR
const TAG = /^\d{8}T\d{6}Z$/
const COPY = /^(\d{8}T\d{6}Z)\.tar\.age$/
const DIGEST = /^sha256:[0-9a-f]{64}$/
const ARTIFACT_TYPE = "application/vnd.starci.db-backup"
const LAYER_TYPE = "application/age"
const MANIFEST_TYPE = "application/vnd.oci.image.manifest.v1+json"
const AGE_HEADER = "age-encryption.org/v1\n"
const ANSWER_MAX_BYTES = 4 * 1024 * 1024
const byCodeUnit = (left: string, right: string): number => Number(left > right) - Number(left < right)
const LOOPBACK = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/

/** One app whose dumps are copied: its name, its repository and the registry login that reads it. */
export interface BackupApp {
    readonly name: string
    readonly registry: string
    readonly repository: string
    readonly login: string
}

/** The settings of `backup.pull`, read. */
export interface BackupSettings {
    readonly apps: readonly BackupApp[]
    readonly to: string
    readonly keep: number
}

const invalid = (message: string): Refusal => new Refusal("BACKUP_SETTINGS_INVALID", `${BACKUP_SERVICE}: ${message}`)

/** `<name>` (its repository is `<registry>/<name>/db-backup`) or `<name>=<registry>/<repository>`. */
const appOf = (entry: string, registry: string, login: string): BackupApp => {
    const match = /^([a-z][a-z0-9-]{0,62})(?:=([a-z0-9.-]+(?::\d+)?)\/([a-z0-9][a-z0-9._/-]*))?$/.exec(entry)
    if (match === null) throw invalid(`from holds ${JSON.stringify(entry)}; an app is <name> or <name>=<registry>/<repository>`)
    const [, name = "", host = registry, repository = `${name}/db-backup`] = match
    if (!/^[a-z0-9.-]+(?::\d+)?$/.test(host)) throw invalid(`registry ${JSON.stringify(host)} is no registry host`)
    const user = login.replaceAll("{app}", name)
    if (!/^[A-Za-z0-9._-]+$/.test(user)) throw invalid(`login ${JSON.stringify(login)} gives no account name`)
    return { name, registry: host, repository, login: user }
}

/** Reads the service's settings (the catalog's defaults under the machine's own); what is missing is refused naming the command that sets it. */
export const backupSettings = (settings: Readonly<Record<string, SettingValue>>): BackupSettings => {
    const { from, to, keep, registry, login } = settings
    if (!Array.isArray(from) || typeof to !== "string" || typeof keep !== "number" || typeof registry !== "string" || typeof login !== "string") throw invalid("its settings are from, to, keep, registry and login")
    if (from.length === 0) throw invalid(`no app is named: ${machineSettingCall(LOCAL, `settings.${BACKUP_SERVICE}.from`, "<app>")}`)
    if (!isAbsolute(to)) throw invalid(`to is no absolute folder: ${machineSettingCall(LOCAL, `settings.${BACKUP_SERVICE}.to`, "<folder>")}`)
    if (!Number.isInteger(keep) || keep < 1) throw invalid("keep is a whole number, at least 1")
    const apps = from.map((entry) => appOf(entry, registry, login))
    const twice = apps.find((app, index) => apps.findIndex((other) => other.name === app.name) !== index)
    if (twice !== undefined) throw invalid(`from names ${twice.name} twice`)
    return { apps, to, keep }
}

/** The key an app's registry password is sealed under in the machine's sealed file. */
export const credentialKey = (app: string): string => `BACKUP_PULL_${app.toUpperCase().replaceAll("-", "_")}`

const stateSchema = z.object({
    notifiedAt: z.string().optional(),
    apps: z.record(
        z.string(),
        z.object({
            since: z.string(),
            lastGood: z.object({ at: z.string(), tag: z.string(), digest: z.string(), bytes: z.number() }).optional(),
            lastTry: z.object({ at: z.string(), ok: z.boolean(), detail: z.string() }).optional(),
        }),
    ),
})
type BackupState = z.infer<typeof stateSchema>
type AppState = BackupState["apps"][string]

/** The run record of the copy folder; a missing or damaged one reads as empty (the copies themselves are the evidence). */
const readState = (to: string): BackupState => {
    try {
        const parsed = stateSchema.safeParse(JSON.parse(readFileSync(join(to, STATE_FILE), "utf8")))
        return parsed.success ? parsed.data : { apps: {} }
    } catch {
        return { apps: {} }
    }
}

const writeState = (to: string, state: BackupState): void => {
    const temp = join(to, `${STATE_FILE}.${String(process.pid)}.tmp`)
    writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`)
    renameSync(temp, join(to, STATE_FILE))
}

/** The times of the copies an app's folder holds, oldest first; any other file there is not a copy and is never touched. */
export const copiesOf = (to: string, app: string): string[] => {
    const folder = join(to, app)
    if (!existsSync(folder)) return []
    return readdirSync(folder).flatMap((name) => COPY.exec(name)?.[1] ?? []).sort(byCodeUnit)
}

const copyPath = (to: string, app: string, tag: string): string => join(to, app, `${tag}.tar.age`)

/** The instant of a tag (20261223T183000Z). */
const timeOf = (tag: string): number => Date.parse(`${tag.slice(0, 4)}-${tag.slice(4, 6)}-${tag.slice(6, 8)}T${tag.slice(9, 11)}:${tag.slice(11, 13)}:${tag.slice(13, 15)}Z`)

const sha256Of = async (file: string): Promise<string> => {
    const hash = createHash("sha256")
    for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
    return `sha256:${hash.digest("hex")}`
}

const manifestSchema = z.object({
    artifactType: z.literal(ARTIFACT_TYPE),
    layers: z.array(z.object({ mediaType: z.literal(LAYER_TYPE), digest: z.string().regex(DIGEST), size: z.number().int().positive() })).length(1),
})

class PullFailure extends Error {}

const reasonOf = (error: unknown): string => {
    if (!(error instanceof Error)) return String(error)
    const cause = error.cause instanceof Error ? `: ${error.cause.message}` : ""
    return `${error.message}${cause}`.replaceAll(/\s+/g, " ")
}

const originOf = (app: BackupApp): string => `${LOOPBACK.test(app.registry) ? "http" : "https"}://${app.registry}`

/** One GET with the app's login; an answer that is not 200 fails by its status, never by its body. */
const get = async (app: BackupApp, password: string, url: string, timeoutMs: number, accept?: string): Promise<Response> => {
    const response = await fetch(url, {
        headers: { authorization: `Basic ${Buffer.from(`${app.login}:${password}`).toString("base64")}`, ...(accept === undefined ? {} : { accept }) },
        signal: AbortSignal.timeout(timeoutMs),
    })
    if (response.status === 200) return response
    await response.body?.cancel()
    if (response.status === 401 || response.status === 403) throw new PullFailure(`the registry refused the login ${app.login} (${String(response.status)})`)
    throw new PullFailure(`${app.registry} answered ${String(response.status)}`)
}

/** The text of a small answer; one over the bound fails instead of filling memory. */
const smallBody = async (response: Response): Promise<Buffer> => {
    const parts: Buffer[] = []
    let size = 0
    for await (const chunk of Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0])) {
        const part = Buffer.from(chunk as Uint8Array)
        size += part.length
        if (size > ANSWER_MAX_BYTES) throw new PullFailure("the registry's answer is too large")
        parts.push(part)
    }
    return Buffer.concat(parts)
}

/** Every tag of the repository that is a dump's time, oldest first, following the registry's pages on its own origin only. */
export const dumpTags = async (app: BackupApp, password: string): Promise<string[]> => {
    const origin = originOf(app)
    const tags: string[] = []
    let next: string | undefined = `${origin}/v2/${app.repository}/tags/list`
    for (let page = 0; next !== undefined; page += 1) {
        if (page === 100) throw new PullFailure("the tag list does not end")
        const response = await get(app, password, next, 60_000)
        const link: string | undefined = /<([^>]+)>\s*;\s*rel="?next"?/.exec(response.headers.get("link") ?? "")?.[1]
        const body = z.object({ tags: z.array(z.string()).nullish() }).safeParse(JSON.parse((await smallBody(response)).toString("utf8")))
        if (!body.success) throw new PullFailure("the registry's tag list is not one")
        tags.push(...(body.data.tags ?? []))
        const following: string | undefined = link === undefined ? undefined : new URL(link, origin).href
        if (following !== undefined && !following.startsWith(`${origin}/`)) throw new PullFailure("the tag list points to another host")
        next = following
    }
    return tags.filter((tag) => TAG.test(tag)).sort(byCodeUnit)
}

/** A verified copy. */
interface Pulled {
    readonly tag: string
    readonly digest: string
    readonly bytes: number
    readonly held: boolean
}

/** Downloads the one layer of a dump into `part` and holds the file on disk to its size, digest and age header. */
const download = async (app: BackupApp, password: string, layer: { readonly digest: string; readonly size: number }, part: string): Promise<void> => {
    const response = await get(app, password, `${originOf(app)}/v2/${app.repository}/blobs/${layer.digest}`, 30 * 60_000)
    if (response.body === null) throw new PullFailure("the registry sent no file")
    let size = 0
    const bound = new Transform({
        transform: (chunk: Buffer, _encoding, done) => {
            size += chunk.length
            if (size > layer.size) done(new PullFailure("the file is larger than its manifest says"))
            else done(null, chunk)
        },
    })
    await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), bound, createWriteStream(part, { flags: "wx", flush: true }))
    if (size !== layer.size || (await sha256Of(part)) !== layer.digest) throw new PullFailure("the file does not match its digest")
    let head = ""
    for await (const chunk of createReadStream(part, { end: AGE_HEADER.length - 1 })) head += (chunk as Buffer).toString("latin1")
    if (head !== AGE_HEADER) throw new PullFailure("the file is not age-encrypted; it is not kept")
}

/** Pulls the newest dump of an app into its folder. A copy counts only once it is verified; a tag already held under another digest is an error. */
export const pullNewest = async (app: BackupApp, to: string, password: string): Promise<Pulled> => {
    const tag = (await dumpTags(app, password)).at(-1)
    if (tag === undefined) throw new PullFailure(`${app.registry}/${app.repository} holds no dump`)
    const response = await get(app, password, `${originOf(app)}/v2/${app.repository}/manifests/${tag}`, 60_000, MANIFEST_TYPE)
    const bytes = await smallBody(response)
    if (`sha256:${createHash("sha256").update(bytes).digest("hex")}` !== response.headers.get("docker-content-digest")) throw new PullFailure(`the manifest of ${tag} does not match its digest`)
    const manifest = manifestSchema.safeParse(JSON.parse(bytes.toString("utf8")))
    const layer = manifest.success ? manifest.data.layers[0] : undefined
    if (layer === undefined) throw new PullFailure(`the manifest of ${tag} is not one encrypted dump`)
    const file = copyPath(to, app.name, tag)
    const done = { tag, digest: layer.digest, bytes: layer.size }
    if (existsSync(file)) {
        if ((await sha256Of(file)) !== layer.digest) throw new PullFailure(`the copy of ${tag} held here differs from the registry's; neither is replaced`)
        return { ...done, held: true }
    }
    mkdirSync(join(to, app.name), { recursive: true })
    const part = `${file}.${String(process.pid)}.part`
    try {
        await download(app, password, layer, part)
        renameSync(part, file)
    } finally {
        rmSync(part, { force: true })
    }
    return { ...done, held: false }
}

/** Removes the oldest copies beyond `keep`, never the one just verified; called after a verified pull only. */
const prune = (to: string, app: string, keep: number, verified: string): string[] => {
    const copies = copiesOf(to, app)
    const gone = copies.slice(0, Math.max(0, copies.length - keep)).filter((tag) => tag !== verified)
    for (const tag of gone) rmSync(copyPath(to, app, tag))
    return gone
}

/** The last Sunday's midnight, local time. */
const sundayBefore = (now: Date): number => new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay()).getTime()

/** The verified copy the record names, when its file is still there. */
const goodOf = (to: string, app: string, state: AppState | undefined): AppState["lastGood"] => (state?.lastGood !== undefined && existsSync(copyPath(to, app, state.lastGood.tag)) ? state.lastGood : undefined)

/** Whether the schedule pulls an app now: no good copy since Sunday began, and no failed try in the last hours. */
const isDue = (to: string, app: string, state: AppState | undefined, now: Date): boolean => {
    const good = goodOf(to, app, state)
    if (good !== undefined && Date.parse(good.at) >= sundayBefore(now)) return false
    return state?.lastTry === undefined || state.lastTry.ok || now.getTime() - Date.parse(state.lastTry.at) >= RETRY_MS
}

const warningOf = (app: string, to: string, state: AppState | undefined, now: Date): string | null => {
    const good = goodOf(to, app, state)
    const from = good?.at ?? state?.since
    if (from === undefined) return null
    const days = Math.floor((now.getTime() - Date.parse(from)) / DAY)
    if (days >= ALARM_DAYS) return `no copy of the ${app} database has been pulled for ${String(days)} days`
    const age = good === undefined ? 0 : Math.floor((now.getTime() - timeOf(good.tag)) / DAY)
    return age >= ALARM_DAYS ? `the newest dump of the ${app} database is ${String(age)} days old: its server has stopped making them` : null
}

/** Where one app's copies stand on this machine. */
export interface BackupAppStatus {
    readonly app: string
    readonly repository: string
    readonly copies: number
    /** The dump time of the last verified copy, and when it was pulled; null when there is none. */
    readonly lastGood: { readonly dump: string; readonly pulledAt: string; readonly bytes: number; readonly digest: string } | null
    readonly lastFailure: { readonly at: string; readonly reason: string } | null
    readonly warning: string | null
}

/** Reads the copy folder and its record; reaches no registry and opens no credential. */
export const backupStatus = (settings: BackupSettings, now: Date = new Date()): BackupAppStatus[] => {
    const state = readState(settings.to)
    return settings.apps.map((app) => {
        const own = state.apps[app.name]
        const good = goodOf(settings.to, app.name, own)
        return {
            app: app.name,
            repository: `${app.registry}/${app.repository}`,
            copies: copiesOf(settings.to, app.name).length,
            lastGood: good === undefined ? null : { dump: new Date(timeOf(good.tag)).toISOString(), pulledAt: good.at, bytes: good.bytes, digest: good.digest },
            lastFailure: own?.lastTry === undefined || own.lastTry.ok ? null : { at: own.lastTry.at, reason: own.lastTry.detail },
            warning: warningOf(app.name, settings.to, own, now),
        }
    })
}

/** One line per app: the date of its last good copy, the last failure and a standing warning. */
export const statusLines = (rows: readonly BackupAppStatus[]): string[] =>
    rows.map((row) => {
        const good = row.lastGood === null ? "no good copy yet" : `last good copy ${row.lastGood.dump.slice(0, 16).replace("T", " ")} UTC (pulled ${row.lastGood.pulledAt.slice(0, 10)}), ${String(row.copies)} held`
        return `${row.app}: ${good}${row.lastFailure === null ? "" : `; last try failed ${row.lastFailure.at.slice(0, 16).replace("T", " ")} UTC: ${row.lastFailure.reason}`}${row.warning === null ? "" : `; WARNING: ${row.warning}`}`
    })

/** What one run did for one app. */
export interface PullOutcome {
    readonly app: string
    readonly ok: boolean
    readonly detail: string
}

/** What a run reaches beyond the registry and the folder: the sealed password of an app, and the warning a person sees. */
export interface PullHooks {
    readonly password: (app: string) => Promise<string>
    readonly notify: (warning: string) => Promise<void>
}

const stamp = (now: Date): string => {
    const two = (value: number): string => String(value).padStart(2, "0")
    return `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`
}

/** Starts the ten-day count of each app at the installation of the job, for one that has never been pulled. */
export const startWatching = (settings: BackupSettings, now: Date = new Date()): void => {
    mkdirSync(settings.to, { recursive: true })
    const state = readState(settings.to)
    const apps = Object.fromEntries(settings.apps.map((app) => [app.name, state.apps[app.name] ?? { since: now.toISOString() }]))
    writeState(settings.to, { ...state, apps: { ...state.apps, ...apps } })
}

/**
 * One run: pulls each app (`only`: that one; with `dueOnly`, each that has no good copy since Sunday), one app's failure never stopping the next, writes one log line
 * when it tried anything, and sets or clears the warning. An older copy is removed only after its app's own verified pull.
 */
export const runPull = async (settings: BackupSettings, options: { readonly dueOnly: boolean; readonly only?: string | undefined; readonly now?: Date }, hooks: PullHooks): Promise<{ readonly outcomes: PullOutcome[]; readonly warnings: string[] }> => {
    const now = options.now ?? new Date()
    startWatching(settings, now)
    const state = readState(settings.to)
    const outcomes: PullOutcome[] = []
    for (const app of settings.apps.filter((one) => options.only === undefined || one.name === options.only)) {
        const own = state.apps[app.name] ?? { since: now.toISOString() }
        if (options.dueOnly && !isDue(settings.to, app.name, own, now)) continue
        const at = now.toISOString()
        try {
            const pulled = await pullNewest(app, settings.to, await hooks.password(app.name))
            const gone = prune(settings.to, app.name, settings.keep, pulled.tag)
            const detail = `${pulled.tag} ${String(pulled.bytes)} bytes ${pulled.digest}${pulled.held ? " already held" : ""}${gone.length === 0 ? "" : `, removed ${gone.join(" ")}`}`
            state.apps[app.name] = { ...own, lastGood: { at, tag: pulled.tag, digest: pulled.digest, bytes: pulled.bytes }, lastTry: { at, ok: true, detail } }
            outcomes.push({ app: app.name, ok: true, detail })
        } catch (error: unknown) {
            const detail = reasonOf(error)
            state.apps[app.name] = { ...own, lastTry: { at, ok: false, detail } }
            outcomes.push({ app: app.name, ok: false, detail })
        }
    }
    if (outcomes.length > 0) appendFileSync(join(settings.to, LOG_FILE), `${stamp(now)} ${outcomes.map((one) => `${one.ok ? "OK" : "FAILED"} ${one.app} ${one.detail}`).join("; ")}\n`)
    const warnings = settings.apps.flatMap((app) => warningOf(app.name, settings.to, state.apps[app.name], now) ?? [])
    const note = join(settings.to, WARNING_FILE)
    if (warnings.length === 0) {
        rmSync(note, { force: true })
        delete state.notifiedAt
    } else {
        writeFileSync(note, `${warnings.join("\n")}\nLog: ${join(settings.to, LOG_FILE)}\n`)
        if (state.notifiedAt === undefined || now.getTime() - Date.parse(state.notifiedAt) >= NOTIFY_MS) {
            await hooks.notify(warnings.join("; "))
            state.notifiedAt = now.toISOString()
        }
    }
    writeState(settings.to, state)
    return { outcomes, warnings }
}
