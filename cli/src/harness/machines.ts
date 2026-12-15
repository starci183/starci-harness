import { randomUUID } from "node:crypto"
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { parse, stringify } from "yaml"
import { z } from "zod"
import { Refusal } from "../shared/errors.js"
import { captureGitSync } from "../shared/git.js"
import { LOCAL_ROOT_ENV, mainCheckoutOf, runtimeRoot } from "./ledger.js"
import { harnessHomeOf } from "./secret-env.js"

/**
 * The machines of this installation live in config/settings.yaml, written by `starci vps add|set|remove` and never pushed.
 * Addresses, users, ports and key paths are private to this installation.
 * A secret never does: the keys stay in the sealed stores (a managed server's <id>.enc.yaml, or <state>/machines/<name>.enc.yaml), named only.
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
    // The managed server of ops/vps/servers/<server>.yaml this machine is (its sealed login and choices), when it was imported from one.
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
 * its lane worktrees, a CLI installed in an app's node_modules) reads them from, fresh at each use (harness/host-settings.ts).
 */
const hostSettingsSchema = z.strictObject({
    // The free space a heavy command's drive keeps, in MB; over ops/liveness.yaml heavy.diskFloorMb, which is only the default of a host that sets none.
    diskFloorMb: z.number().int().nonnegative().optional(),
    // The free space under which `lane gate` warns early and lists the landed worktrees that can be removed (harness/disk-warning.ts); over heavy.diskWarnMb of ops/liveness.yaml.
    diskWarnMb: z.number().int().nonnegative().optional(),
})

const fileSchema = z.strictObject({
    schema: z.literal("starci/machines@1"),
    host: hostSettingsSchema.optional(),
    machines: z.record(z.string().regex(MACHINE_NAME), machineSchema).default({}),
})

/** The `host` block of settings.yaml. */
export type HostSettingsBlock = z.infer<typeof hostSettingsSchema>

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
    const dir = customConfigDir() ?? join(process.env[LOCAL_ROOT_ENV] ? machinesBase() : dirname(machinesBase()), "config")
    if (regular(dir, "directory")) regular(join(dir, "vps"), "directory")
    return dir
}

const settingsPaths = (): { target: string; source?: string } => {
    const target = join(configDir(), "settings.yaml")
    regular(target, "file")
    if (customConfigDir() !== undefined) return { target }
    const source = join(machinesBase(), "config.yaml")
    return regular(source, "file") ? { target, source } : { target }
}

/** Read and write one file throughout the transition. Never silently choose between two independently edited files. */
export const machinesFile = (): string => {
    const { target, source } = settingsPaths()
    if (!source) return target
    if (existsSync(target)) throw new Refusal("MACHINES_INVALID", `both ${target} and ${source} exist; run starci config migrate to check the conflict`)
    return source
}

/** The sealed file a machine's generated keys are sealed in when it is no managed server of ops/vps/servers: `<machinesBase>/machines/<name>.enc.yaml`. */
export const machineSealedFile = (name: string): string => join(machinesBase(), "machines", `${name}.enc.yaml`)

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
    const parsed = fileSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("MACHINES_INVALID", `${file} is invalid for starci/machines@1 (${parsed.error.issues[0]?.code ?? "schema"})`)
    return parsed.data
}

/** Reads settings.yaml. A missing file means an empty machine list. No malformed value is printed. */
export const readMachines = (file: string = machinesFile()): MachinesRead => {
    if (!regular(file, "file")) return { file, exists: false, doc: { schema: "starci/machines@1", machines: {} } }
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

/** Writes settings.yaml atomically with a header. */
export const writeMachines = (file: string, doc: MachinesFile): void => {
    if (file !== machinesFile()) throw new Refusal("MACHINES_INVALID", "machine settings moved during this operation; reload them before writing")
    const header = "# The machines of this harness host, written by `starci vps add|set|remove` (contexts/harness/host.md \"Machines\").\n# Never pushed: it holds addresses, users, ports and key paths. No secret is ever written here.\n"
    storeSettings(file, header + stringify(doc), false)
}

/** The local-only steps of config migrate. The result never includes a setting or a machine name. */
export interface SettingsMigration {
    readonly target: string
    readonly source?: string
    readonly backup?: string
    readonly steps: string[]
    readonly executed: boolean
}

/** Initialize the private config tree or migrate its validated settings byte for byte, retaining a recovery copy. */
export const migrateSettings = (execute: boolean): SettingsMigration => {
    const paths = settingsPaths()
    const { target, source } = paths
    const vps = join(dirname(target), "vps")
    const steps: string[] = []
    checkPrivate(target)
    const hasTarget = regular(target, "file")
    const content = source ? readFileSync(source, "utf8") : "schema: starci/machines@1\n"
    if (source) parseMachines(source, content)
    if (hasTarget) {
        readMachines(target)
        if (source && readFileSync(target, "utf8") !== content) throw new Refusal("MACHINES_INVALID", `${target} and ${source} differ; reconcile them before migrating`)
    } else {
        steps.push(source ? `copy ${source} to ${target}` : `create ${target}`)
    }
    if (!regular(vps, "directory")) steps.push(`create ${vps}`)
    const backup = source ? `${source}.bak` : undefined
    if (source && backup) {
        if (regular(backup, "file")) throw new Refusal("MACHINES_INVALID", `${backup} already exists; preserve it elsewhere before migrating`)
        steps.push(`archive ${source} as ${backup}`)
    }
    if (execute && steps.length > 0) {
        mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
        mkdirSync(vps, { recursive: true, mode: 0o700 })
        if (!hasTarget) storeSettings(target, content, true)
        if (source && backup) {
            // Do not clobber a competing backup. An interrupted copy leaves both originals for conflict resolution.
            if (readFileSync(target, "utf8") !== content || readFileSync(source, "utf8") !== content) {
                throw new Refusal("MACHINES_INVALID", "machine settings changed during migration; reconcile the files before retrying")
            }
            linkSync(source, backup)
            if (readFileSync(backup, "utf8") !== content || readFileSync(source, "utf8") !== content) {
                throw new Refusal("MACHINES_INVALID", "the original changed during backup; both files have been preserved")
            }
            unlinkSync(source)
        }
    }
    return { ...paths, ...(backup ? { backup } : {}), steps, executed: execute }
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
 * The fields an ops/vps/servers/<id>.yaml contributes when `vps add --import` turns it into a machine: its host, login user, ssh port and os,
 * and the link to it (`server`), so its sealed login keeps serving the session. Nothing is read from its sealed file; a user or port the file
 * holds in another shape is refused, never guessed.
 */
export const importedFields = (raw: unknown, file: string): Pick<Machine, "host" | "user" | "port" | "os" | "server"> => {
    const doc = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
    if (doc.schema !== "starci/vps-server@1" || typeof doc.id !== "string" || typeof doc.host !== "string") throw new Refusal("HOST_IMPORT_INVALID", `${file} is no managed server file (schema starci/vps-server@1 with id and host)`)
    const port = doc.sshPort === undefined ? 22 : Number(doc.sshPort)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Refusal("HOST_IMPORT_INVALID", `${file}: sshPort ${String(doc.sshPort)} is no port`)
    if (doc.user !== undefined && (typeof doc.user !== "string" || !ACCOUNT.test(doc.user))) throw new Refusal("HOST_IMPORT_INVALID", `${file}: user is no POSIX account name`)
    return { host: doc.host, ...(typeof doc.user === "string" ? { user: doc.user } : {}), port, ...(typeof doc.os === "string" ? { os: doc.os } : {}), server: doc.id }
}
