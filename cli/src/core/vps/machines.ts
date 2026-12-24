import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { applyRoles, applySetting, loadHostRoles, machineServices } from "../services/host-roles.js"
import type { HostRoles } from "../services/host-roles.js"
import { BACKUP_SERVICE } from "../services/backup-pull.js"
import { backupSummary } from "../../shared/services/backup-plan.js"
import { allMachines, importedFields, keyPath, LOCAL, MACHINE_NAME, machineSealedFile, machineSettingCall, readMachines, siteOf, writeMachine } from "../services/machines.js"
import type { Machine, MachinesRead } from "../services/machines.js"
import { inventoryDir, loadVpsPolicy, locateFleetInfra } from "../infra/policy.js"
import { Refusal, UsageError } from "../../shared/errors.js"

/**
 * The machines of this harness host (settings.yaml, core/services/machines.ts): `vps add <name> --host --user [--port] [--ssh-key] --roles r1,r2` registers
 * one with no question asked, `host config set` changes a value of one (setMachineValue), `host doctor --host` judges one with the services
 * its roles turn on, and deleting its entry in the file forgets it. settings.yaml alone is written: no server is reached, and no secret is read or written.
 */

/** One machine as the verbs print it: its entry, its site and the services its roles turn on. */
export type MachineView = Readonly<{
    name: string
    site: "local" | "remote"
    host: string | null
    user: string | null
    port: number | null
    sshKey: string | null
    server: string | null
    roles: readonly string[]
    toggles: Readonly<Record<string, boolean>>
    services: readonly string[]
    settings: Machine["settings"]
    adopted: Machine["adopted"]
    sealedFile: string | null
    /** Per app the date of its last good copy, on this host while it holds the role backup; null elsewhere. */
    backups: readonly string[] | null
}>

/** The view of one machine of settings.yaml. */
export const machineView = (catalog: HostRoles, name: string, machine: Machine): MachineView => ({
    name,
    site: siteOf(name),
    host: machine.host ?? (name === LOCAL ? "this host" : null),
    user: machine.user ?? null,
    port: machine.port ?? (machine.host === undefined ? null : 22),
    sshKey: machine.sshKey ?? null,
    server: machine.server ?? null,
    roles: machine.roles,
    toggles: machine.services,
    services: machineServices(catalog, machine),
    settings: machine.settings,
    adopted: machine.adopted,
    sealedFile: machine.server === undefined && name !== LOCAL ? machineSealedFile(name) : null,
    backups: name === LOCAL && machineServices(catalog, machine).includes(BACKUP_SERVICE) ? backupSummary({ catalog, machine }).lines : null,
})

const viewLines = (view: MachineView): string[] => {
    const login = view.host === null || view.site === "local" ? "" : ` ${view.user ?? "?"}@${view.host}${view.port === null ? "" : `:${String(view.port)}`}`
    const toggles = Object.entries(view.toggles).map(([id, on]) => `${on ? "+" : "-"}${id}`)
    const adopted = Object.entries(view.adopted).map(([id, entry]) => `${id} as ${entry.as}`)
    return [
        `${view.name} (${view.site})${login}${view.server === null ? "" : `, the managed server ${view.server}`}`,
        `  roles ${view.roles.join(", ")}${toggles.length === 0 ? "" : ` (${toggles.join(", ")})`}`,
        `  services ${view.services.join(", ") || "none"}`,
        ...Object.entries(view.settings).map(([id, values]) => `  settings ${id}: ${Object.entries(values).map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(",") : String(value)}`).join(" ")}`),
        ...(view.backups ?? []).map((line) => `  backup ${line}`),
        ...(adopted.length === 0 ? [] : [`  adopted ${adopted.join(", ")}`]),
    ]
}

/** The login fields a flag set gives a machine. */
interface LoginFlags {
    readonly host?: string | undefined
    readonly user?: string | undefined
    readonly port?: string | undefined
    readonly "ssh-key"?: string | undefined
}

const loginOf = (flags: LoginFlags): Partial<Machine> => {
    const port = flags.port === undefined ? undefined : Number(flags.port)
    if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new UsageError(`port ${String(flags.port)} is no port`)
    if (flags["ssh-key"] !== undefined && !existsSync(flags["ssh-key"])) throw new Refusal("HOST_SSH_KEY_MISSING", `the ssh key ${flags["ssh-key"]} does not exist (settings.yaml keeps the path, never the key)`)
    return {
        ...(flags.host === undefined ? {} : { host: flags.host }),
        ...(flags.user === undefined ? {} : { user: flags.user }),
        ...(port === undefined ? {} : { port }),
        ...(flags["ssh-key"] === undefined ? {} : { sshKey: keyPath(flags["ssh-key"]) }),
    }
}

/** Writes one machine of settings.yaml, the file's other machines kept; the entry is validated by reading the file back. */
const putMachine = (read: MachinesRead, name: string, machine: Machine): void => {
    writeMachine(read.file, name, machine)
}

/** What `vps add` with --roles (or --import) registers. */
export interface RegisterInput extends LoginFlags {
    readonly name: string
    readonly roles?: string | undefined
    readonly import?: string | undefined
    readonly os?: string | undefined
}

/** Refuses a remote machine without an address or a login user: settings.yaml never keeps one. */
const assertRemoteLogin = (name: string, login: Partial<Machine>, importFile: string | undefined): void => {
    if (login.host === undefined) throw new UsageError(`starci vps add ${name} takes --host <addr> (or --import <.config/vps/servers/<id>.yaml>)`)
    const where = importFile === undefined ? "" : ` or set user: in ${importFile}`
    if (login.user === undefined) throw new Refusal("HOST_MACHINE_USER", `starci vps add ${name} cannot tell the login user: give --user <user>${where}; settings.yaml never keeps a remote machine without one`)
}

/**
 * Registers a machine in settings.yaml: its login from the flags, or from a .config/vps/servers/<id>.yaml it imports (`--import <file>`, or the
 * inventory file of the same name when it exists and no --host is given), and its roles. A name settings.yaml holds is refused (`host config set`
 * changes it); `local` is this host, registered already.
 */
export const registerMachine = (input: RegisterInput, infraDir: string = locateFleetInfra()): { readonly data: Readonly<Record<string, unknown>>; readonly lines: string[] } => {
    if (!MACHINE_NAME.test(input.name)) throw new UsageError(`${input.name} is no machine name (lower-case letters, digits and dashes, 2 to 32 long)`)
    const catalog = loadHostRoles(infraDir)
    const read = readMachines()
    if (input.name === LOCAL && read.doc.machines[LOCAL] === undefined && input.host !== undefined) throw new Refusal("HOST_MACHINE_LOCAL", "local is this harness host; it needs no address (`starci host config set settings.machines.local.roles <roles>` changes its roles)")
    if (read.doc.machines[input.name] !== undefined) throw new Refusal("HOST_MACHINE_EXISTS", `${input.name} is in settings.yaml already; \`${machineSettingCall(input.name, "roles", "<roles>")}\` changes its roles; to forget it, delete the entry \`machines.${input.name}\` from ${read.file}`)
    const policy = loadVpsPolicy(infraDir)
    const inventoryFile = join(inventoryDir(policy), `${input.name}.yaml`)
    const importFile = input.import ?? (input.host === undefined && existsSync(inventoryFile) ? inventoryFile : undefined)
    const imported = importFile === undefined ? {} : importedFields(parse(readFileSync(importFile, "utf8")), importFile)
    const login = { ...imported, ...loginOf(input), ...(input.os === undefined ? {} : { os: input.os }) }
    if (input.name !== LOCAL) assertRemoteLogin(input.name, login, importFile)
    if (input.roles === undefined) throw new UsageError(`starci vps add ${input.name} takes --roles <r1,r2> (roles: ${Object.keys(catalog.roles).join(", ")})`)
    const choice = applyRoles(catalog, input.name === LOCAL ? catalog.local : undefined, input.roles)
    const machine: Machine = { ...login, roles: [...choice.roles], services: { ...choice.services }, settings: {}, adopted: {} }
    putMachine(read, input.name, machine)
    const view = machineView(catalog, input.name, machine)
    const next = input.name === LOCAL ? `starci vps up local --execute` : `starci host doctor --host ${input.name}, then starci vps up ${input.name} --execute`
    return { data: { machine: view, file: read.file, imported: importFile ?? null }, lines: [`registered ${input.name} in ${read.file} (never pushed)${importFile === undefined ? "" : `, imported from ${importFile}`}`, ...viewLines(view), `  next: ${next}`] }
}

/** The next step when a change of roles turns the job of the database copies on or off. */
const copyJobLines = (had: boolean, has: boolean): string[] => {
    if (had && !has) return ["  next: starci vps up local --execute removes the copy job; the copies stay"]
    if (!had && has) return ["  next: starci host backup login --app <name> --execute, then starci vps up local --execute installs the copy job"]
    return []
}

/** The key of a machine's value: `settings.machines.<name>.<roles | host | user | port | sshKey | settings.<role>.<service>.<key>>`. */
const MACHINE_KEY = /^settings\.machines\.([a-z][a-z0-9-]*)\.(?:(roles|host|user|port|sshKey)|settings\.([a-z][a-z0-9-]*\.[a-z][a-z0-9-]*\.[a-zA-Z0-9]+))$/

/** Whether a key of `host config set` is one of settings.yaml, which holds the machines. */
export const isMachineKey = (key: string): boolean => key === "settings" || key.startsWith("settings.")

/**
 * Changes one value of a machine of settings.yaml for `host config set`. `roles` takes what `vps add --roles` takes: a plain list replaces the roles, `+role` and
 * `-role` add and remove one, `+role.service` and `-role.service` turn one service on or off. A setting of a service takes its value, or `null` for the default of
 * infra/roles.yaml. A machine is registered by `vps add`; its entry is deleted in the file to forget it.
 */
export const setMachineValue = (key: string, value: string): { readonly data: Readonly<Record<string, unknown>>; readonly message: string } => {
    const match = MACHINE_KEY.exec(key)
    if (match === null) throw new Refusal("CONFIG_KEY_UNKNOWN", `${key} is no key of settings.yaml this command sets; it sets settings.machines.<name>.roles, .host, .user, .port, .sshKey and .settings.<role>.<service>.<key>`)
    const [, name = "", field, setting] = match
    const catalog = loadHostRoles()
    const read = readMachines()
    const current = allMachines(read, catalog.local)[name]
    if (current === undefined) throw new Refusal("HOST_MACHINE_UNKNOWN", `no machine ${name} in ${read.file}; \`starci vps add ${name} --host <addr> --user <user> --roles <r1,r2>\` registers it`)
    if (name === LOCAL && field === "host") throw new Refusal("HOST_MACHINE_LOCAL", "local is this harness host; it needs no address")
    const choice = field === "roles" ? applyRoles(catalog, current, value) : current
    const settings = setting === undefined ? current.settings : applySetting(catalog, current.settings, value === "null" ? setting : `${setting}=${value}`)
    const login = field === undefined || field === "roles" ? {} : loginOf({ [field === "sshKey" ? "ssh-key" : field]: value })
    const machine: Machine = { ...current, ...login, roles: [...choice.roles], services: { ...choice.services }, settings }
    putMachine(read, name, machine)
    const view = machineView(catalog, name, machine)
    // The job of the database copies follows the role at the next `vps up`, which this command never runs.
    const had = name === LOCAL && machineServices(catalog, current).includes(BACKUP_SERVICE)
    return { data: { machine: view, file: read.file }, message: [`changed ${name} in ${read.file}`, ...viewLines(view), ...copyJobLines(had, view.backups !== null)].join("\n") }
}
