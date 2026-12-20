import { randomUUID } from "node:crypto"
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { parse, parseDocument, stringify } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { captureGitSync } from "../../shared/git.js"
import { LOCAL_ROOT_ENV, mainCheckoutOf, runtimeRoot } from "../state/ledger.js"
import { harnessHomeOf } from "../config/secret-env.js"

/**
 * The machines and dev settings of this installation live in .config/settings.yaml, written by `starci vps add|set|remove` and never pushed.
 * Addresses, users, ports and key paths are private to this installation.
 * A secret never does: the keys stay in the sealed stores (.config/vps/servers/<id>.enc.yaml), named only.
 * The machine `local` (this host) is always present: when the file does not list it, it reads as the catalog's `local` entry.
 */

/** A machine name: the label of its DNS names and the id the vps verbs take. */
export const MACHINE_NAME = /^[a-z][a-z0-9-]{0,30}[a-z0-9]$/
const HOST = /^(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-fA-F:]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*)$/
const ACCOUNT = /^[a-z_][a-z0-9_-]{0,31}$/

const adoptedSchema = z.strictObject({ as: z.string().min(1), image: z.string(), at: z.string().min(1) })

const machineSchema = z.strictObject({
    host: z.string().regex(HOST, "a host is an IP address or a DNS name").optional(),
    user: z.string().regex(ACCOUNT, "a login user is a POSIX account name").optional(),
    port: z.number().int().min(1).max(65535).optional(),
    // The private key file ssh logs in with (never its content); the host keys come from the user's known_hosts.
    sshKey: z.string().min(1).optional(),
    os: z.string().regex(/^[a-z]+$/).optional(),
    // The managed server of .config/vps/servers/<server>.yaml this machine is (its sealed login and choices), when it was imported from one.
    server: z.string().regex(MACHINE_NAME).optional(),
    roles: z.array(z.string().regex(/^[a-z][a-z0-9-]*$/)).min(1, "a machine hosts at least one role"),
    services: z.record(z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/), z.boolean()).default({}),
    // A service's own settings this machine overrides against the catalog's defaults (ops/host-roles.yaml `settings`, host-roles.ts serviceSettings).
    settings: z.record(z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/), z.record(z.string().regex(/^[a-z][a-zA-Z0-9]*$/), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]))).default({}),
    // Services found running under another name and adopted by `host up`: recorded and checked, never redeployed.
    adopted: z.record(z.string(), adoptedSchema).default({}),
})

/**
 * The settings of this host as a machine (contexts/harness/host.md "Host settings"): the one place every CLI copy on the machine (the harness checkout,
 * its lane worktrees, a CLI installed in an app's node_modules) reads them from, fresh at each use (core/config/host-settings.ts).
 */
/** The dimensions of a task reservation, shared by ops defaults and the private settings reader. */
export const workloadSchema = z.partialRecord(z.enum(["eslint", "tsc", "build", "appBuild", "install", "uat"]), z.strictObject({
    baseMb: z.number().positive(),
    perFileMb: z.number().nonnegative().optional(),
    perKlocMb: z.number().nonnegative().optional(),
    perLockMiB: z.number().nonnegative().optional(),
}))

const hostSettingsSchema = z.strictObject({
    resources: z.strictObject({
        gbPerSlot: z.number().int().positive().optional(),
        ramReserveMb: z.number().int().nonnegative().optional(),
        pageBudgetMb: z.number().int().nonnegative().optional(),
        commitReserveMb: z.number().int().nonnegative().optional(),
        sampleIntervalMs: z.number().int().min(100).max(10000).optional(),
        bytesPerLine: z.number().positive().optional(),
        workload: workloadSchema.optional(),
        testRun: z.strictObject({ parentMb: z.number().int().positive(), workerMb: z.number().int().positive() }).optional(),
        maxTestWorkers: z.number().int().positive().optional(),
        maxHeavyCommands: z.number().int().positive().optional(),
    }).optional(),
    // The free space a heavy command's drive keeps, in MB; over .config/resources.yaml diskFloorMb, which is only the default of a host that sets none.
    diskFloorMb: z.number().int().nonnegative().optional(),
    // The free space under which `lane gate` warns early and lists the landed worktrees that can be removed (core/resources/disk-warning.ts); over diskWarnMb of .config/resources.yaml.
    diskWarnMb: z.number().int().nonnegative().optional(),
})

/**
 * A branch a lane may land into (contexts/project/branches.md PROJECT-BRANCH-4): `dev`, or an integration branch a repository's lanes land into
 * instead (`dev2`), which reaches `dev` only by `starci dev promote`. Never `main`, which moves only by a release (PROJECT-BRANCH-1).
 */
export const landBranchSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9._-]+)*$/u, "a branch name").refine((name) => name !== "main" && !name.startsWith("lane/"), "main moves only by a release and lane/* are the lanes' own branches")

export const devSyncSchema = z.object({
    /** The branch this machine's lanes land into (default dev); a repository's entry of `repos` overrides it. */
    landInto: landBranchSchema.default("dev"),
    /** After a lane lands on dev, run `dev sync --execute` on the app's main dev checkout (default off). */
    afterLand: z.boolean().default(false),
    /** The dev checkout to sync (default: the app's main checkout). */
    checkout: z.string().min(1).optional(),
    /** The dev environment of the running stack whose api and web are restarted (default dev). */
    env: z.string().min(1).default("dev"),
    /** Consecutive landings inside this window give one sync, after the last of them (default 120 s). */
    debounceSeconds: z.number().int().min(0).default(120),
    /**
     * The runner's watchdog (core/dev/sync-runner.ts): while a sync holds stack processes stopped, this long with no step said ends the sync as stalled,
     * brings the stack up again and leaves the checkout marked so the next sync redoes it whole (default 20 min).
     */
    stallMinutes: z.number().int().min(1).default(20),
    /** Harness packages the sync keeps installed from the local registry (`dev sync --local <pkg>`, or `<pkg>@<exact version>`); empty restores the registry versions. */
    local: z.array(z.string().min(1)).default([]),
    /** The stack processes of each side: a change under be/ restarts `be`, under fe/ restarts `fe`, anything else both. */
    processes: z.object({ be: z.array(z.string().min(1)).default(["api"]), fe: z.array(z.string().min(1)).default(["web"]) }).default({ be: ["api"], fe: ["web"] }),
    /**
     * Per repository a lane lands in (key: the repository path it runs in, e.g. D:/Repositories/starci-next-app): its own dev checkout and
     * overrides of afterLand, env, debounceSeconds and processes. With any entry here, a repository without one syncs nothing, so a landing never
     * syncs another app's checkout; without entries the top-level `checkout` is the single app's (a one-app machine).
     */
    repos: z
        .record(
            z.string().min(1),
            z.object({
                afterLand: z.boolean().default(true),
                /** The branch the repository's lanes land into: `dev` (the default), or an integration branch that `starci dev promote` fast-forwards dev to. */
                landInto: landBranchSchema.optional(),
                checkout: z.string().min(1).optional(),
                env: z.string().min(1).optional(),
                debounceSeconds: z.number().int().min(0).optional(),
                processes: z.object({ be: z.array(z.string().min(1)).default(["api"]), fe: z.array(z.string().min(1)).default(["web"]) }).optional(),
            }),
        )
        .default({}),
    /**
     * Batch landing (`starci lane batch`, core/lane/batch.ts): the lanes that passed their own gate merged into one batch branch, bumped once, gated once and
     * landed together, a red batch halved until the failing lanes are isolated. Off unless `enabled: true`: a missing key is off, and `lane gate` never reads it.
     * Optional, never defaulted, so a file without it parses, prints and is rewritten exactly as before.
     */
    laneBatch: z
        .object({
            enabled: z.boolean().default(false),
            /** The most ready lanes one batch takes (default 10). */
            maxLanes: z.number().int().min(1).default(10),
            /** The most gates of one batch run at once while it halves a red batch (default 2). */
            maxParallelGates: z.number().int().min(1).default(2),
        })
        .optional(),
})

export const ciWatchSchema = z.object({
    /** The coordinator session a red dev CI after a landing is sent to (`claude -p --resume <session>`); without it the verdict is only logged loudly. */
    notifySession: z.string().min(1).optional(),
    /** How long the watcher of a landed sha follows its GitHub runs before it writes `pending` (default 45 min). */
    minutes: z.number().int().min(1).default(45),
})

const settingsSchema = "starci/machines"
const fileSchema = z.strictObject({
    schema: z.literal(settingsSchema),
    host: hostSettingsSchema.optional(),
    machines: z.record(z.string().regex(MACHINE_NAME), machineSchema).default({}),
    devSync: devSyncSchema.optional(),
    ciWatch: ciWatchSchema.optional(),
})

/** The `host` block of settings.yaml. */
export type HostSettingsBlock = z.infer<typeof hostSettingsSchema>

/** The dev flow settings of this machine. */
export type DevSyncSettings = z.infer<typeof devSyncSchema>

/** The CI watch settings of this machine. */
export type CiWatchSettings = z.infer<typeof ciWatchSchema>

/** The dev flow and CI watch settings of this machine, resolved with defaults. */
export interface DevSettings {
    readonly devSync: DevSyncSettings
    readonly ciWatch: CiWatchSettings
}

/** One machine of settings.yaml. */
export type Machine = z.infer<typeof machineSchema>
/** settings.yaml, validated. */
export type MachinesFile = z.infer<typeof fileSchema>

/** The name of this harness host. */
export const LOCAL = "local"

/** Where machinesBaseOf looks, in order; each is a folder or undefined. */
export interface MachinesBaseInputs {
    /** STARCI_LOCAL_ROOT: the whole state base, as for every other host state. */
    readonly localRoot?: string | undefined
    /** STARCI_OPS_DIR: the harness ops/ folder, whose checkout holds the state. */
    readonly opsDir?: string | undefined
    /** The harness home of the working folder (secret-env.ts harnessHomeOf): the checkout itself or an ancestor's `.claude`. */
    readonly home?: string | undefined
    /** The harness checkout this CLI is built in; undefined for a published CLI (its own package is never the home). */
    readonly checkout?: string | undefined
}

const insideNodeModules = (path: string): boolean => resolve(path).split(sep).some((part) => part.toLowerCase() === "node_modules")

/**
 * The folder of the machines' sealed files: STARCI_LOCAL_ROOT, else the `.runtime` of the harness main checkout found as the
 * fleet's ops/ is (vps/policy.ts locateFleetOps): STARCI_OPS_DIR's checkout, else the harness home of the working folder, else the checkout
 * the CLI is built in. A published CLI's own package copy is never it, and no folder inside node_modules is: with none found it is refused.
 */
export const machinesBaseOf = (inputs: MachinesBaseInputs): string => {
    const local = inputs.localRoot ?? ""
    if (local !== "") {
        if (insideNodeModules(local)) throw new Refusal("HOST_STATE_NOT_FOUND", `${LOCAL_ROOT_ENV}=${local} is inside node_modules; machine state is never written into a package`)
        return resolve(local)
    }
    const homes = [inputs.opsDir === undefined || inputs.opsDir === "" ? undefined : dirname(resolve(inputs.opsDir)), inputs.home, inputs.checkout]
    const found = homes.find((home): home is string => home !== undefined && !insideNodeModules(home))
    const looked = homes.filter((home) => home !== undefined).join(", ")
    if (found === undefined) throw new Refusal("HOST_STATE_NOT_FOUND", `no harness home holds machine state (looked at ${looked === "" ? "STARCI_OPS_DIR, the working folder's harness home and the CLI's checkout" : looked}): run from the harness checkout (or below the folder whose .claude is one), or set STARCI_OPS_DIR or ${LOCAL_ROOT_ENV}; a published CLI never writes into its own package`)
    return join(mainCheckoutOf(found), ".runtime")
}

/** The checkout this CLI is built in (cli/ and ops/checks.yaml side by side), or undefined for a published copy. */
const builtCheckout = (): string | undefined => {
    const root = runtimeRoot()
    return existsSync(join(root, "cli", "package.json")) && existsSync(join(root, "ops", "checks.yaml")) ? root : undefined
}

/** The machine state base for this process, including its sealed files. */
export const machinesBase = (cwd: string = process.cwd()): string =>
    machinesBaseOf({ localRoot: process.env[LOCAL_ROOT_ENV], opsDir: process.env.STARCI_OPS_DIR, home: harnessHomeOf(cwd), checkout: builtCheckout() })

const regular = (path: string, kind: "directory" | "file"): boolean => {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (stat === undefined) return false
    if (kind === "directory" ? !stat.isDirectory() : !stat.isFile()) throw new Refusal("MACHINES_INVALID", `${path} must be a regular ${kind}, not a link`)
    return true
}

const customConfigDir = (): string | undefined => {
    if (process.env[LOCAL_ROOT_ENV]) return undefined
    const dir = process.env.STARCI_CONFIG_DIR
    if (!dir) return undefined
    if (!isAbsolute(dir) || insideNodeModules(dir)) throw new Refusal("MACHINES_INVALID", "STARCI_CONFIG_DIR must be an absolute directory outside node_modules")
    return resolve(dir)
}

/** Private configuration for a checkout and its lanes. An isolated local root contains all of its own files. */
export const configDir = (): string => {
    const dir = customConfigDir() ?? join(process.env[LOCAL_ROOT_ENV] ? machinesBase() : dirname(machinesBase()), ".config")
    if (regular(dir, "directory") && regular(join(dir, "vps"), "directory")) regular(join(dir, "vps", "servers"), "directory")
    return dir
}

/** The one settings file of this installation. */
export const machinesFile = (): string => join(configDir(), "settings.yaml")

/** The sealed file a machine's generated keys are sealed in: `.config/vps/servers/<name>.enc.yaml`. */
export const machineSealedFile = (name: string): string => join(configDir(), "vps", "servers", `${name}.enc.yaml`)

/** What settings.yaml holds, as read: the file, whether it exists, and its machines (without the synthesized `local`). */
export interface MachinesRead {
    readonly file: string
    readonly exists: boolean
    readonly doc: MachinesFile
}

const parseMachines = (file: string, content: string): MachinesFile => {
    let raw: unknown
    try {
        raw = parse(content)
    } catch {
        throw new Refusal("MACHINES_INVALID", `${file} is not readable YAML`)
    }
    // Accept private files from before the host scheduler was retired.
    if (typeof raw === "object" && raw !== null && "host" in raw && typeof raw.host === "object" && raw.host !== null && "resources" in raw.host) {
        const resources = raw.host.resources
        if (typeof resources === "object" && resources !== null) Reflect.deleteProperty(resources, "maxProjectWorkers")
    }
    const parsed = fileSchema.safeParse(raw)
    if (!parsed.success) {
        const issue = parsed.error.issues[0]
        const at = issue !== undefined && issue.path.length > 0 ? `${issue.path.join(".")}: ` : ""
        throw new Refusal("MACHINES_INVALID", `${file} is invalid for ${settingsSchema} (${at}${issue?.code ?? "schema"})`)
    }
    return parsed.data
}

/** Reads devSync and ciWatch from settings.yaml; an absent file is every default, a damaged one refuses MACHINES_INVALID. */
export const loadDevSettings = (file?: string): DevSettings => {
    const target = file ?? machinesFile()
    if (!regular(target, "file")) return { devSync: devSyncSchema.parse({}), ciWatch: ciWatchSchema.parse({}) }
    const doc = parseMachines(target, readFileSync(target, "utf8"))
    return { devSync: doc.devSync ?? devSyncSchema.parse({}), ciWatch: doc.ciWatch ?? ciWatchSchema.parse({}) }
}

const repoKey = (path: string): string => path.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase()

/**
 * The dev sync settings a landing in `repo` uses: the machine-wide ones with that repository's entry laid over them (its own checkout, env,
 * debounce, processes; `local` stays machine-wide). With entries listed and none for `repo`, afterLand is off: a landing never
 * syncs a checkout that is not its own app's. Pure.
 */
export const devSyncForRepo = (settings: DevSyncSettings, repo: string): DevSyncSettings => {
    const entries = Object.entries(settings.repos)
    if (entries.length === 0) return settings
    const own = entries.find(([key]) => repoKey(key) === repoKey(repo))?.[1]
    if (own === undefined) return { ...settings, afterLand: false, checkout: undefined }
    return { ...settings, afterLand: own.afterLand, landInto: own.landInto ?? settings.landInto, checkout: own.checkout, env: own.env ?? settings.env, debounceSeconds: own.debounceSeconds ?? settings.debounceSeconds, processes: own.processes ?? settings.processes }
}

/** The batch landing settings of this machine, resolved: `devSync.laneBatch` with its defaults, off when the key is missing. Pure. */
export interface LaneBatchSettings {
    readonly enabled: boolean
    readonly maxLanes: number
    readonly maxParallelGates: number
}

export const laneBatchOf = (settings: DevSyncSettings): LaneBatchSettings => {
    const own = settings.laneBatch
    return { enabled: own?.enabled === true, maxLanes: own?.maxLanes ?? 10, maxParallelGates: own?.maxParallelGates ?? 2 }
}

/**
 * The branch the lanes of `repo` (its main checkout) land into: its `devSync.repos` entry's `landInto`, else the machine-wide `devSync.landInto`, else `dev`.
 * Unreadable settings give `dev`, so a damaged file never moves a landing off dev. Never throws.
 */
export const landIntoForRepo = (repo: string, file?: string): string => {
    try {
        return devSyncForRepo(loadDevSettings(file).devSync, repo).landInto
    } catch {
        return "dev"
    }
}

/** Reads settings.yaml. A missing file means an empty machine list. No malformed value is printed. */
export const readMachines = (expected?: string): MachinesRead => {
    const file = machinesFile()
    if (expected !== undefined && file !== expected) throw new Refusal("MACHINES_INVALID", "settings must be read from this installation's settings.yaml")
    if (!regular(file, "file")) return { file, exists: false, doc: { schema: settingsSchema, machines: {} } }
    return { file, exists: true, doc: parseMachines(file, readFileSync(file, "utf8")) }
}

/** Every machine: the file's, with `local` read as `fallback` when the file does not list it. */
export const allMachines = (read: MachinesRead, fallback: Pick<Machine, "roles" | "services">): Record<string, Machine> => ({
    [LOCAL]: read.doc.machines[LOCAL] ?? { roles: [...fallback.roles], services: { ...fallback.services }, settings: {}, adopted: {} },
    ...Object.fromEntries(Object.entries(read.doc.machines).filter(([name]) => name !== LOCAL)),
})

/** Refuse tracked or unignored local settings, including a custom directory nested inside another checkout. */
export const checkPrivate = (file: string, root: string = dirname(dirname(file))): void => {
    const path = relative(root, file)
    if (isAbsolute(path) || path.split(sep)[0] === "..") throw new Refusal("MACHINES_INVALID", `${file} is outside the configuration root`)
    regular(file, "file")
    let existing = dirname(resolve(file))
    while (!existsSync(existing) && existing !== dirname(existing)) existing = dirname(existing)
    const physical = realpathSync(existing)
    const target = join(physical, relative(existing, file))
    if (insideNodeModules(target)) throw new Refusal("MACHINES_INVALID", "configuration files cannot be written inside node_modules")
    let checkout = physical
    while (!existsSync(join(checkout, ".git"))) {
        if (dirname(checkout) === checkout) return
        checkout = dirname(checkout)
    }
    if (captureGitSync(["check-ignore", "--quiet", "--", relative(checkout, target)], checkout).exitCode !== 0) {
        throw new Refusal("MACHINES_INVALID", `${file} must be private and ignored by git before writing`)
    }
}

const storeSettings = (file: string, content: string, create: boolean): void => {
    checkPrivate(file)
    parseMachines(file, content)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const temp = `${file}.${randomUUID()}.tmp`
    writeFileSync(temp, content, { encoding: "utf8", flag: "wx", mode: 0o600 })
    try {
        if (create) linkSync(temp, file)
        else renameSync(temp, file)
    } finally {
        if (existsSync(temp)) unlinkSync(temp)
    }
}

const SETTINGS_HEADER = "# The machines and dev settings of this harness host (contexts/harness/host.md \"Machines\").\n# Never pushed: it holds addresses, users, ports, key paths and devSync/ciWatch settings. No secret is ever written here.\n"

/**
 * The one writer of settings.yaml: sets the value at `path` (or deletes it when `value` is undefined) by a round trip of the file's own YAML document,
 * so every other key, comment and its order stay byte for byte, including keys this build's schema does not know (a newer CLI's `devSync.laneBatch`
 * read by an older one). It never re-serialises the file from a parsed, typed object, which drops what the schema strips and writes every default.
 * An absent file is created with the header; a damaged one refuses MACHINES_INVALID and is never overwritten; the result is validated before the
 * atomic write.
 */
export const editSettings = (file: string, path: readonly string[], value: unknown): void => {
    const exists = regular(file, "file")
    const content = exists ? readFileSync(file, "utf8") : `${SETTINGS_HEADER}schema: ${settingsSchema}\n`
    if (exists) parseMachines(file, content)
    const doc = parseDocument(content)
    if (value === undefined) doc.deleteIn(path)
    else doc.setIn(path, doc.createNode(value))
    storeSettings(file, doc.toString({ lineWidth: 0 }), false)
}

/** Writes one machine of settings.yaml (or forgets it with `undefined`); nothing else of the file changes (editSettings). */
export const writeMachine = (file: string, name: string, machine: Machine | undefined): void => {
    if (file !== machinesFile()) throw new Refusal("MACHINES_INVALID", "machine settings moved during this operation; reload them before writing")
    editSettings(file, ["machines", name], machine)
}

/** Sets `devSync.local` of settings.yaml to exactly `entries`; nothing else of the file changes (editSettings). */
export const writeDevSyncLocal = (file: string, entries: readonly string[]): void => {
    editSettings(file, ["devSync", "local"], [...entries])
}

/** Local steps of config init. The result never includes a setting or a machine name. */
export interface SettingsInit {
    readonly target: string
    readonly steps: string[]
    readonly executed: boolean
}

/** Create only missing paths in the private config tree. An existing settings file must validate. */
export const initSettings = (execute: boolean): SettingsInit => {
    const { file: target, exists } = readMachines()
    const vps = join(dirname(target), "vps")
    const servers = join(vps, "servers")
    const steps: string[] = []
    checkPrivate(target)
    const hasVps = regular(vps, "directory")
    const hasServers = hasVps && regular(servers, "directory")
    if (!exists) steps.push(`create ${target}`)
    if (!hasVps) steps.push(`create ${vps}`)
    if (!hasServers) steps.push(`create ${servers}`)
    if (execute && !exists) storeSettings(target, stringify({ schema: settingsSchema }), true)
    if (execute && !hasVps) mkdirSync(vps, { recursive: true, mode: 0o700 })
    if (execute && !hasServers) mkdirSync(servers, { recursive: true, mode: 0o700 })
    return { target, steps, executed: execute }
}

/** Whether a machine is this host (`local`) or a server. */
export const siteOf = (name: string): "local" | "remote" => (name === LOCAL ? "local" : "remote")

/** One machine by name, refused (HOST_MACHINE_UNKNOWN) naming the known ones and how to add it. */
export const machineNamed = (machines: Readonly<Record<string, Machine>>, name: string): Machine => {
    const found = machines[name]
    if (found === undefined) throw new Refusal("HOST_MACHINE_UNKNOWN", `no machine ${name} in settings.yaml (machines: ${Object.keys(machines).join(", ")}); add it with \`starci vps add ${name} --host <addr> --user <user> --roles <r1,r2>\``)
    return found
}

/** A key path as settings.yaml keeps it: absolute, forward slashes. */
export const keyPath = (path: string): string => resolve(path).replaceAll("\\", "/")

/**
 * The fields a .config/vps/servers/<id>.yaml contributes when `vps add --import` turns it into a machine: its host, login user, ssh port and os,
 * and the link to it (`server`), so its sealed login keeps serving the session. Nothing is read from its sealed file; a user or port the file
 * holds in another shape is refused, never guessed.
 */
export const importedFields = (raw: unknown, file: string): Pick<Machine, "host" | "user" | "port" | "os" | "server"> => {
    const doc = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
    if (doc.schema !== "starci/vps-server" || typeof doc.id !== "string" || typeof doc.host !== "string") throw new Refusal("HOST_IMPORT_INVALID", `${file} is no managed server file (schema starci/vps-server with id and host)`)
    const port = doc.sshPort === undefined ? 22 : Number(doc.sshPort)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Refusal("HOST_IMPORT_INVALID", `${file}: sshPort ${String(doc.sshPort)} is no port`)
    if (doc.user !== undefined && (typeof doc.user !== "string" || !ACCOUNT.test(doc.user))) throw new Refusal("HOST_IMPORT_INVALID", `${file}: user is no POSIX account name`)
    return { host: doc.host, ...(typeof doc.user === "string" ? { user: doc.user } : {}), port, ...(typeof doc.os === "string" ? { os: doc.os } : {}), server: doc.id }
}
