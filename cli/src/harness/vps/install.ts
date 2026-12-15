import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { applyRoles, machineServices, roleService, serviceIds, serviceSettings, validateChoice } from "../host-roles.js"
import type { HostRoles, RoleChoice, SettingValue } from "../host-roles.js"
import type { Machine } from "../machines.js"
import { buildKeyListScript } from "./buildkit.js"
import type { BuildkitService } from "./buildkit.js"
import { cleanScript, edgeBindScript } from "./plan.js"
import { probeValues } from "./probe.js"
import type { VpsPolicy } from "./policy.js"

/**
 * The per-server install file and the scan of a box (contexts/harness/managed-vps.md "Install from one file"). The file
 * (ops/vps/install/<id>.yaml, legacy local v1) says which harness stacks a box runs and how the harness lives beside what else is
 * there; `starci vps verify <id>` validates it and projects it onto the machine's settings.yaml entry, and `starci vps scan <id>` prints
 * the box's facts, read-only. Neither decides anything: the skill /install-vps (skills/install-vps) reads the file and the facts and
 * calls the primitives (`vps bootstrap`, `vps swarm init`, `host up --host`, `vps build-key add`, ...), each idempotent and a dry run
 * until --execute.
 */

/** The folder of the install files, relative to ops/. */
export const INSTALL_DIR = join("vps", "install")

const ID = /^[a-z][a-z0-9-]{0,30}[a-z0-9]$/
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const NAME = /^[a-z][a-z0-9-]*$/

const settingValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])

const specSchema = z.strictObject({
    schema: z.literal("starci/vps-install@1"),
    id: z.string().regex(ID),
    // The login is the server's inventory entry (ops/vps/servers/<id>.yaml with its sealed <id>.enc.yaml, both gitignored): this tracked file
    // names it and never holds an address, port, user or key (the harness repository is public).
    login: z.strictObject({ inventory: z.string().regex(ID) }),
    coexist: z.strictObject({
        // keep: sshd's login keys stay the box's (bootstrap keeps them beside other software); harden: `vps bootstrap` writes its whole drop-in.
        sshd: z.enum(["keep", "harden"]),
        // append: the box's firewall stays; a port the stacks need is added by `vps bootstrap` (no reload); none is imposed beside other
        // software. own: `vps bootstrap` runs even when nothing is missing (it still adopts an active firewall).
        firewall: z.enum(["append", "own"]),
        // adopt: a Docker already there is used as it is, never upgraded in place; own: `vps bootstrap` runs (it installs Docker at its pin
        // where none is, and adopts one that is).
        docker: z.enum(["adopt", "own"]),
        // own: Traefik takes 80/443 on every address (nothing else listens there); secondary-ip: another web server keeps the host's 80/443
        // and Traefik answers on the inventory's ingress.edgeAddress, a second address of the box.
        web: z.enum(["own", "secondary-ip"]),
        // What the skill falls back to when the edge cannot answer on the box: tunnel (a Cloudflare Tunnel door) or none.
        fallback: z.enum(["tunnel", "none"]),
    }),
    // The harness stacks: <role>.<service> of ops/host-roles.yaml, true or false, or an object of that service's settings (the service on).
    // A service a listed role does not name takes its catalog default; a role not listed is not on the machine.
    stacks: z.record(z.string().regex(NAME), z.record(z.string().regex(NAME), z.union([z.boolean(), z.record(z.string().regex(/^[a-z][a-zA-Z0-9]*$/), settingValue)]))),
    // The repositories whose CI builds through the remote BuildKit (`vps build-key add <id> --repo <r>` for each one missing).
    buildKeys: z.array(z.string().regex(REPO)).default([]),
    // The probes that end every run: each https URL must answer 200 (redirects followed).
    verify: z.array(z.url().startsWith("https://")).min(1),
})

/** One install file, validated. */
export type InstallSpec = z.infer<typeof specSchema>

/** The machine an install file asks for: its roles, service toggles and settings, as settings.yaml would hold them. */
export interface WantedMachine {
    readonly roles: readonly string[]
    readonly services: readonly string[]
    readonly settings: Readonly<Record<string, Readonly<Record<string, SettingValue>>>>
}

/** Validates an install file's content against the schema and the role catalog; `file` names it in a refusal. */
export const parseInstallSpec = (catalog: HostRoles, raw: unknown, file: string): InstallSpec => {
    const parsed = specSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("VPS_INSTALL_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    const spec = parsed.data
    if (spec.login.inventory !== spec.id) throw new Refusal("VPS_INSTALL_INVALID", `${file}: login.inventory ${spec.login.inventory} is not its id ${spec.id}; the machine of settings.yaml, its inventory entry and its install file share one name`)
    if (!file.replaceAll("\\", "/").endsWith(`/${spec.id}.yaml`)) throw new Refusal("VPS_INSTALL_INVALID", `${file} declares id ${spec.id}; an install file is named <id>.yaml`)
    for (const [role, services] of Object.entries(spec.stacks)) {
        const entry = catalog.roles[role]
        if (entry === undefined) throw new Refusal("VPS_INSTALL_INVALID", `${file}: ${role} is no role of ops/host-roles.yaml (${Object.keys(catalog.roles).join(", ")})`)
        for (const [service, value] of Object.entries(services)) {
            const id = `${role}.${service}`
            if (entry.services[service] === undefined) throw new Refusal("VPS_INSTALL_INVALID", `${file}: ${id} is no service of ops/host-roles.yaml (${serviceIds(catalog).join(", ")})`)
            if (entry.services[service].on.remote === undefined) throw new Refusal("VPS_INSTALL_INVALID", `${file}: ${id} has no placement on a managed server`)
            // serviceSettings refuses an unknown key or a value of another type than the catalog default.
            if (typeof value === "object") serviceSettings(catalog, { settings: { [id]: value } }, id)
        }
    }
    const wanted = wantedMachine(catalog, spec)
    if (spec.buildKeys.length > 0 && !wanted.services.includes("starci.buildkit")) throw new Refusal("VPS_INSTALL_INVALID", `${file}: buildKeys need the remote BuildKit (stacks.starci.buildkit: true)`)
    const runners = wanted.services.includes("ci.gh-runners") ? serviceSettings(catalog, { settings: wanted.settings }, "ci.gh-runners") : undefined
    if (runners !== undefined && Array.isArray(runners.repos) && runners.repos.length === 0) throw new Refusal("VPS_INSTALL_INVALID", `${file}: ci.gh-runners is on with no repos; name them (stacks.ci.gh-runners.repos) or turn it off`)
    return spec
}

/** Reads ops/vps/install/<id>.yaml. */
export const loadInstallSpec = (catalog: HostRoles, opsDir: string, id: string): InstallSpec => {
    const file = join(opsDir, INSTALL_DIR, `${id}.yaml`)
    if (!existsSync(file)) throw new Refusal("VPS_INSTALL_MISSING", `no private config/vps/${id}.yaml or legacy install file ${file}. See contexts/harness/managed-vps.md "Install from one file"`)
    let raw: unknown
    try {
        raw = parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("VPS_INSTALL_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    return parseInstallSpec(catalog, raw, file)
}

/** The ids of the install files of an ops folder. */
export const installIds = (opsDir: string): string[] => {
    const dir = join(opsDir, INSTALL_DIR)
    return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".yaml")).map((name) => name.slice(0, -".yaml".length)).sort((a, b) => a.localeCompare(b)) : []
}

/** The roles, services and settings an install file asks for. */
export const wantedMachine = (catalog: HostRoles, spec: InstallSpec): WantedMachine => {
    const roles = Object.keys(spec.stacks)
    const toggles: Record<string, boolean> = {}
    const settings: Record<string, Record<string, SettingValue>> = {}
    for (const [role, services] of Object.entries(spec.stacks))
        for (const [service, value] of Object.entries(services)) {
            const id = `${role}.${service}`
            toggles[id] = value !== false
            if (typeof value === "object") settings[id] = { ...value }
        }
    const choice: RoleChoice = { roles, services: toggles }
    validateChoice(catalog, choice)
    return { roles, services: machineServices(catalog, choice), settings }
}

/**
 * The `--roles` expression and the `--setting` expressions that bring a settings.yaml machine (or none) to the wanted one; null when it already
 * is. The expression is a plain role list (it replaces the roles) plus the toggles the replaced list still needs, checked by applying it.
 */
export const machineCommand = (catalog: HostRoles, id: string, current: Machine | undefined, wanted: WantedMachine): string[] | null => {
    const base = applyRoles(catalog, current, wanted.roles.join(","))
    const effective = new Set(machineServices(catalog, base))
    const want = new Set(wanted.services)
    const toggles = serviceIds(catalog).flatMap((sid) => (want.has(sid) === effective.has(sid) ? [] : [`${want.has(sid) ? "+" : "-"}${sid}`]))
    const expression = [...wanted.roles, ...toggles].join(",")
    const after = applyRoles(catalog, current, expression)
    if (machineServices(catalog, after).join(",") !== [...want].sort((a, b) => serviceIds(catalog).indexOf(a) - serviceIds(catalog).indexOf(b)).join(","))
        throw new Refusal("VPS_INSTALL_INVALID", `the stacks of ${id} cannot be written as one --roles expression (${expression})`)
    const settingArgs = [...want].flatMap((sid) => {
        const defaults = roleService(catalog, sid).settings ?? {}
        const now = current === undefined ? defaults : serviceSettings(catalog, current, sid)
        const target = { ...defaults, ...(wanted.settings[sid] ?? {}) }
        return Object.keys(defaults).flatMap((key) => {
            const value = target[key]
            if (JSON.stringify(now[key]) === JSON.stringify(value)) return []
            if (JSON.stringify(defaults[key]) === JSON.stringify(value)) return [`--setting`, `${sid}.${key}`]
            return [`--setting`, `${sid}.${key}=${Array.isArray(value) ? value.join(",") : String(value)}`]
        })
    })
    const sameRoles = current !== undefined && [...current.roles].sort((a, b) => a.localeCompare(b)).join(",") === [...wanted.roles].sort((a, b) => a.localeCompare(b)).join(",")
    const sameServices = current !== undefined && machineServices(catalog, current).join(",") === machineServices(catalog, after).join(",")
    if (current !== undefined && sameRoles && sameServices && settingArgs.length === 0) return null
    if (current === undefined) return ["vps", "add", id, "--roles", expression, ...settingArgs]
    return ["vps", "set", id, ...(sameRoles && sameServices ? [] : ["--roles", expression]), ...settingArgs]
}

/** The read-only scan of `vps scan`: what is on the box, one `key=value` per fact; it changes nothing and prints no secret. */
export const scanScript = (policy: VpsPolicy, buildkit: BuildkitService): string =>
    `
${cleanScript(policy)}
. /etc/os-release; echo "os=$ID"
if command -v csf >/dev/null 2>&1; then
  echo firewall=csf; csf -l >/dev/null 2>&1 && echo firewall.active=yes || echo firewall.active=no
  echo "firewall.ports=$(sed -n 's/^TCP_IN *= *"\\(.*\\)"/\\1/p' /etc/csf/csf.conf 2>/dev/null | tr -d ' ')"
  echo "csf.docker=$(sed -n 's/^DOCKER *= *"\\(.*\\)"/\\1/p' /etc/csf/csf.conf 2>/dev/null)"
elif command -v ufw >/dev/null 2>&1; then
  echo firewall=ufw; ufw status 2>/dev/null | grep -q '^Status: active' && echo firewall.active=yes || echo firewall.active=no
  echo "firewall.ports=$(ufw status 2>/dev/null | awk '$2 == "ALLOW" {print $1}' | sed -E 's#/(tcp|udp)$##' | grep -E '^[0-9:]+$' | sort -u | paste -sd, -)"
elif command -v firewall-cmd >/dev/null 2>&1; then
  echo firewall=firewalld; [ "$(firewall-cmd --state 2>/dev/null)" = running ] && echo firewall.active=yes || echo firewall.active=no
  echo "firewall.ports=$( (firewall-cmd --list-ports 2>/dev/null | tr ' ' '\\n' | sed -E 's#/tcp$##'; for S in $(firewall-cmd --list-services 2>/dev/null); do case $S in http) echo 80;; https) echo 443;; ssh) echo 22;; esac; done) | grep -E '^[0-9-]+$' | sort -u | paste -sd, -)"
else echo firewall=none; echo firewall.active=no; echo firewall.ports=; fi
echo "docker.version=$(docker version --format '{{.Server.Version}}' 2>/dev/null || echo none)"
echo "swarm.state=$(docker info --format '{{.Swarm.LocalNodeState}}' 2>/dev/null || echo none)"
if command -v k3s >/dev/null 2>&1 || [ -d /etc/rancher/k3s ]; then echo k3s=present; else echo k3s=absent; fi
[ "$(stat -fc %T /sys/fs/cgroup 2>/dev/null)" = cgroup2fs ] && echo cgroup=v2 || echo cgroup=v1
${edgeBindScript()}
echo "build.keys=$( (${buildKeyListScript(buildkit).replaceAll("\n", "; ")}) | paste -sd, -)"`.trim()

/** The facts of a scan. A value the scan did not print is "unknown". */
export interface ScanFacts {
    readonly os: string
    readonly panels: readonly string[]
    /** The non-Docker listeners on the web ports (80, 443), `address:port`. */
    readonly webListeners: readonly string[]
    readonly firewall: string
    readonly firewallActive: string
    /** The TCP ports the firewall opens (a range `a:b` or `a-b` kept as written). */
    readonly firewallPorts: readonly string[]
    readonly csfDocker: string
    readonly docker: string
    readonly swarm: string
    readonly k3s: string
    readonly cgroup: string
    readonly edgeBinds: readonly string[]
    readonly buildKeys: readonly string[]
}

const list = (raw: string | undefined): string[] => (raw ?? "").split(",").map((item) => item.trim()).filter((item) => item !== "")

/** Reads the scan's output. */
export const readScanFacts = (stdout: string): ScanFacts => {
    const values = probeValues(stdout)
    const value = (key: string): string => {
        const raw = values.get(key)
        return raw === undefined || raw === "" ? "unknown" : raw
    }
    return {
        os: value("os"),
        panels: list(values.get("clean.panels")),
        webListeners: list(values.get("clean.listeners")),
        firewall: value("firewall"),
        firewallActive: value("firewall.active"),
        firewallPorts: list(values.get("firewall.ports")),
        csfDocker: values.get("csf.docker") ?? "none",
        docker: value("docker.version"),
        swarm: value("swarm.state"),
        k3s: value("k3s"),
        cgroup: value("cgroup"),
        edgeBinds: list(values.get("edge.binds")),
        buildKeys: list(values.get("build.keys")),
    }
}

/** The components `vps install <component> <id>` installs, each a thin mapping onto the verbs that already deploy it. */
export const COMPONENTS = ["docker", "k3s", "edge", "monitor", "buildkit", "runners"] as const

/** One component of `vps install`. */
export type Component = (typeof COMPONENTS)[number]

/** One command of a component install: a `starci` argv, whether it is a local settings.yaml write (no `--execute`), and why it runs. */
export interface ComponentCommand {
    readonly argv: readonly string[]
    readonly local: boolean
    readonly why: string
}

/** The options of `vps install <component> <id>`. */
export interface ComponentOptions {
    readonly ip?: string
    readonly repos: readonly string[]
    readonly count?: string
    readonly labels: readonly string[]
}

const IP = /^(?:\d{1,3}\.){3}\d{1,3}$|^[0-9a-fA-F:]+$/

/** Reads a component name, refusing one `vps install` does not know. */
export const componentOf = (name: string): Component => {
    const found = COMPONENTS.find((component) => component === name)
    if (found === undefined) throw new Refusal("VPS_COMPONENT_UNKNOWN", `vps install takes ${COMPONENTS.join(" | ")}; ${name} is none (the per-server file is checked by \`starci vps verify <id>\`)`)
    return found
}

/**
 * The commands that install one component on a server, in order: the existing verbs, mapped thinly. A service of the role catalog is turned
 * on in this host's settings.yaml first (`vps set`, local) and then deployed by `host up --host <id>`, which deploys every missing service of the
 * machine's roles with its rollback and adopts one found running. `current` is the machine's settings.yaml entry; none refuses a service
 * component (the machine is registered first, `vps verify <id>` prints its `vps add`).
 */
export const componentCommands = (catalog: HostRoles, component: Component, id: string, current: Machine | undefined, options: ComponentOptions): ComponentCommand[] => {
    const hostUp: ComponentCommand = { argv: ["host", "up", "--host", id], local: false, why: "deploys every missing service of the machine's roles, each with its rollback; running ones are adopted" }
    const turnOn = (service: string, settings: readonly string[]): ComponentCommand[] => {
        if (current === undefined) throw new Refusal("HOST_MACHINE_UNKNOWN", `${id} is no machine of this host's settings.yaml; \`starci vps verify ${id}\` prints the \`vps add\` that registers it from its install file`)
        const on = machineServices(catalog, current).includes(service)
        const now = serviceSettings(catalog, current, service)
        // A setting already at its value is left out; a list compares as its comma form, the way --setting writes it.
        const needed = settings.filter((setting) => {
            const at = setting.indexOf("=")
            const value = now[setting.slice(service.length + 1, at)]
            return (Array.isArray(value) ? value.join(",") : String(value)) !== setting.slice(at + 1)
        })
        if (on && needed.length === 0) return []
        return [{ argv: ["vps", "set", id, ...(on ? [] : ["--roles", `+${service}`]), ...needed.flatMap((setting) => ["--setting", setting])], local: true, why: `${service} on in this host's settings.yaml${needed.length === 0 ? "" : ", with its settings"}` }]
    }
    switch (component) {
        case "docker":
            return [{ argv: ["vps", "bootstrap", id], local: false, why: "Docker comes with bootstrap (it needs the ops user and its docker group); bootstrap adopts an engine already there and adapts to what else runs on the box" }]
        case "k3s":
            throw new Refusal("VPS_COMPONENT_NOT_BUILT", "k3s is declared, not built (ops/host-roles.yaml app-host engines: k3s declared): the app stacks run on the swarm; installing k3s is a lane of its own")
        case "edge": {
            if (options.ip !== undefined && !IP.test(options.ip)) throw new Refusal("VPS_COMPONENT_INVALID", `--ip ${options.ip} is no IP address`)
            return [
                { argv: ["vps", "edge", "up", id], local: false, why: "Traefik as the starci-edge stack on 80/443, certificates by ACME DNS-01 through Cloudflare" },
                ...(options.ip === undefined ? [] : [{ argv: ["vps", "edge", "address", id, options.ip], local: false, why: "the address every edge name points at (ingress.edgeAddress), refused unless Traefik answers there" }]),
            ]
        }
        case "monitor":
            return [{ argv: ["vps", "monitor", "up", id], local: false, why: "the monitoring stack of ops/vps/monitor/components.yaml and the server file" }]
        case "buildkit": {
            for (const repo of options.repos) if (!REPO.test(repo)) throw new Refusal("VPS_COMPONENT_INVALID", `--repo ${repo} is no <owner>/<name>`)
            return [...turnOn("starci.buildkit", []), hostUp, ...options.repos.map((repo) => ({ argv: ["vps", "build-key", "add", id, "--repo", repo], local: false, why: `the remote BuildKit key of ${repo} and its Actions secrets` }))]
        }
        case "runners": {
            if (options.repos.length === 0) throw new Refusal("VPS_COMPONENT_INVALID", "vps install runners needs --repo <owner>/<name> (repeatable)")
            for (const repo of options.repos) if (!REPO.test(repo)) throw new Refusal("VPS_COMPONENT_INVALID", `--repo ${repo} is no <owner>/<name>`)
            if (options.count !== undefined && !/^\d+$/.test(options.count)) throw new Refusal("VPS_COMPONENT_INVALID", `--count ${options.count} is no whole number`)
            const settings = [`ci.gh-runners.repos=${options.repos.join(",")}`, ...(options.count === undefined ? [] : [`ci.gh-runners.count=${options.count}`]), ...(options.labels.length === 0 ? [] : [`ci.gh-runners.labels=${options.labels.join(",")}`])]
            return [...turnOn("ci.gh-runners", settings), hostUp]
        }
    }
}
