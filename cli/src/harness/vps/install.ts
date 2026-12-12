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
import { cleanScript, edgeBindScript, traefikServes } from "./plan.js"
import { probeValues } from "./probe.js"
import { edgeAddressOf } from "./policy.js"
import type { ManagedServer, VpsPins, VpsPolicy } from "./policy.js"

/**
 * `starci vps install <id>`: one declarative file per server (ops/vps/install/<id>.yaml, tracked, names only) says which harness stacks the box
 * runs and how the harness lives beside what else is there. The verb is deterministic end to end (contexts/harness/managed-vps.md "Install from
 * one file"): a read-only probe prints `key=value` facts, the decision table below turns each fact into adopt, coexist, own or stop, and the
 * projection turns the decisions into the existing verbs (`vps add|set`, `vps bootstrap`, `vps swarm init`, `host up --host`, `vps build-key add`)
 * followed by the verify probes. A fact the table does not know stops the run and names it; nothing on a live box is improvised. A new case is
 * a lane: one row here and its test in install.test.ts.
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
        // What the decision table names when the edge cannot answer: tunnel (a Cloudflare Tunnel door) or none.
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

/** The machine an install file asks for: its roles, service toggles and settings, as config.yaml would hold them. */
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
    if (spec.login.inventory !== spec.id) throw new Refusal("VPS_INSTALL_INVALID", `${file}: login.inventory ${spec.login.inventory} is not its id ${spec.id}; the machine of config.yaml, its inventory entry and its install file share one name`)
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
    if (!existsSync(file)) throw new Refusal("VPS_INSTALL_MISSING", `no install file ${file}: write it (contexts/harness/managed-vps.md "Install from one file", the schema starci/vps-install@1) as a lane`)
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
 * The `--roles` expression and the `--setting` expressions that bring a config.yaml machine (or none) to the wanted one; null when it already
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

/** The read-only probe of `vps install`: what is on the box, one `key=value` per fact; it changes nothing and prints no secret. */
export const installProbeScript = (policy: VpsPolicy, buildkit: BuildkitService): string =>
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

/** The facts of a probe run. A value the probe did not print is "unknown"; the table knows no row for it, so it stops. */
export interface InstallFacts {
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

/** Reads the probe's output. */
export const readInstallFacts = (stdout: string): InstallFacts => {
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

/** What the harness does about one concern of the box. */
export type InstallDecision = "adopt" | "coexist" | "own" | "skip" | "stop"

/** What a row of the decision table needs to judge. */
export interface InstallContext {
    readonly spec: InstallSpec
    readonly facts: InstallFacts
    readonly server: Pick<ManagedServer, "id" | "host" | "os" | "sshPort" | "ingressMode" | "ingress">
    readonly policy: Pick<VpsPolicy, "osFamilies">
    readonly pins: Pick<VpsPins, "docker">
    readonly wanted: WantedMachine
}

/** One row: a concern, the case it names, when it matches, its decision and why (the line the plan prints). */
export interface InstallRow {
    readonly concern: string
    readonly case: string
    readonly when: (context: InstallContext) => boolean
    readonly decision: InstallDecision
    readonly why: (context: InstallContext) => string
}

/** One judged concern of a run. */
export interface InstallFinding {
    readonly concern: string
    readonly case: string
    readonly decision: InstallDecision
    readonly detail: string
}

const clean = (context: InstallContext): boolean => context.facts.panels.length === 0 && context.facts.webListeners.length === 0
const hasDocker = (context: InstallContext): boolean => context.facts.docker !== "none" && context.facts.docker !== "unknown"
const knownFirewall = (context: InstallContext): boolean => ["csf", "ufw", "firewalld"].includes(context.facts.firewall) && context.facts.firewallActive === "yes"
const noFirewall = (context: InstallContext): boolean => context.facts.firewall === "none" || (["csf", "ufw", "firewalld"].includes(context.facts.firewall) && context.facts.firewallActive === "no")
const wantsEdge = (context: InstallContext): boolean => context.wanted.services.includes("edge.traefik")
const edgeAddress = (context: InstallContext): string => edgeAddressOf(context.server)
const WILDCARDS = new Set(["0.0.0.0", "*", "[::]", "::"])
const listenerHost = (listener: string): string => listener.slice(0, listener.lastIndexOf(":"))
/** The web listeners that hold the edge address: bound to it or to every address. */
const holdingEdge = (context: InstallContext): string[] => context.facts.webListeners.filter((listener) => WILDCARDS.has(listenerHost(listener)) || listenerHost(listener) === edgeAddress(context))

/** The TCP ports the wanted stacks need open from outside: ssh always, 80 and 443 with the edge. */
export const neededPorts = (context: Pick<InstallContext, "server" | "wanted">): string[] => [String(context.server.sshPort), ...(context.wanted.services.includes("edge.traefik") ? ["80", "443"] : [])]

const portOpen = (open: readonly string[], port: string): boolean =>
    open.some((entry) => {
        const range = /^(\d+)[:-](\d+)$/.exec(entry)
        if (range === null) return entry === port
        return Number(port) >= Number(range[1]) && Number(port) <= Number(range[2])
    })
const missingPorts = (context: InstallContext): string[] => neededPorts(context).filter((port) => !portOpen(context.facts.firewallPorts, port))
/**
 * Whether the box needs `vps bootstrap`, which adapts to what else runs there (contexts/harness/managed-vps.md "Only the stacks it installs"):
 * Docker absent, the box's firewall missing a port the stacks need, a box with nothing else and no firewall, or the file owning sshd, the
 * firewall or Docker.
 */
const needsBootstrap = (context: InstallContext): boolean =>
    context.spec.coexist.sshd === "harden" ||
    context.spec.coexist.firewall === "own" ||
    context.spec.coexist.docker === "own" ||
    !hasDocker(context) ||
    (knownFirewall(context) && missingPorts(context).length > 0) ||
    (noFirewall(context) && clean(context))
const bootstrapReason = (context: InstallContext): string =>
    !hasDocker(context) ? "no Docker" : knownFirewall(context) && missingPorts(context).length > 0 ? `${context.facts.firewall} lacks ${missingPorts(context).join(", ")}` : noFirewall(context) ? "no firewall" : "the file owns sshd, the firewall or Docker"
const missingKeys = (context: InstallContext): string[] => context.spec.buildKeys.filter((repo) => !context.facts.buildKeys.includes(repo))

/**
 * The decision table: per concern, the first row whose `when` holds decides. A concern with no matching row stops the run (VPS_INSTALL_UNKNOWN):
 * the fact is new to the harness, and only a lane adds its row and test.
 */
export const INSTALL_TABLE: readonly InstallRow[] = [
    // The OS the probe reads must be one of ops/vps.yaml osFamilies and the one the inventory says.
    { concern: "os", case: "os-known", when: (c) => c.policy.osFamilies[c.facts.os] !== undefined && c.facts.os === c.server.os, decision: "adopt", why: (c) => `${c.facts.os}, family ${String(c.policy.osFamilies[c.facts.os])}` },
    { concern: "os", case: "os-mismatch", when: (c) => c.policy.osFamilies[c.facts.os] !== undefined, decision: "stop", why: (c) => `the box runs ${c.facts.os}, the inventory says ${c.server.os}: fix ops/vps/servers/${c.server.id}.yaml` },
    // A hosting control panel is never a refusal: the harness lives beside it.
    { concern: "panel", case: "panel-none", when: (c) => c.facts.panels.length === 0, decision: "own", why: () => "no control panel" },
    { concern: "panel", case: "panel-kept", when: (c) => c.facts.panels.length > 0, decision: "coexist", why: (c) => `${c.facts.panels.join(", ")} kept as it is; the harness touches only its own stacks` },
    // vps bootstrap adapts to what else runs on the box: beside other software it keeps the panel's sshd logins, adds ports to the box's
    // firewall without a reload or restart, and adopts its Docker; on a box with nothing else it writes the whole policy.
    { concern: "bootstrap", case: "bootstrap-none", when: (c) => !needsBootstrap(c), decision: "skip", why: () => "sshd, firewall and Docker stay as the box has them" },
    { concern: "bootstrap", case: "bootstrap-sshd-conflict", when: (c) => clean(c) && c.spec.coexist.sshd === "keep", decision: "stop", why: (c) => `the box needs vps bootstrap (${bootstrapReason(c)}), which on a box with nothing else writes the whole sshd drop-in (password login off); the file says sshd: keep: set sshd: harden, or add this case by a lane` },
    { concern: "bootstrap", case: "bootstrap-clean", when: (c) => clean(c), decision: "own", why: (c) => `a box with nothing else: vps bootstrap brings it to ops/vps.yaml (${bootstrapReason(c)})` },
    { concern: "bootstrap", case: "bootstrap-coexist", when: (c) => !clean(c), decision: "own", why: (c) => `vps bootstrap beside ${c.facts.panels.join(", ") || c.facts.webListeners.join(", ")} (${bootstrapReason(c)}): it keeps the panel's sshd logins, adds ports to the box's firewall without a reload and adopts its Docker` },
    // sshd: kept, or hardened by bootstrap.
    { concern: "sshd", case: "sshd-keep", when: (c) => c.spec.coexist.sshd === "keep", decision: "coexist", why: (c) => (needsBootstrap(c) ? "the login keys stay the box's (bootstrap's coexist.sshdKeep beside other software)" : "sshd kept as the box has it") },
    { concern: "sshd", case: "sshd-harden", when: (c) => c.spec.coexist.sshd === "harden", decision: "own", why: () => "vps bootstrap hardens sshd" },
    // CSF beside Docker needs DOCKER="0" in csf.conf, or csf dies on the chain Docker made; a csf restart under Docker flushes its chains, so this is not fixed live.
    { concern: "firewall", case: "csf-docker-chain", when: (c) => c.facts.firewall === "csf" && hasDocker(c) && c.facts.csfDocker !== "0", decision: "stop", why: (c) => `CSF runs beside Docker with DOCKER="${c.facts.csfDocker}" in /etc/csf/csf.conf; it must be "0" (ops/vps.yaml bootstrap.firewall), and a csf restart under Docker flushes its chains: fix it in a maintenance window` },
    { concern: "firewall", case: "firewall-open", when: (c) => knownFirewall(c) && missingPorts(c).length === 0, decision: "coexist", why: (c) => `${c.facts.firewall} kept; it already opens ${neededPorts(c).join(", ")}` },
    { concern: "firewall", case: "firewall-add-ports", when: (c) => knownFirewall(c), decision: "own", why: (c) => `vps bootstrap adds ${missingPorts(c).join(", ")} to ${c.facts.firewall} (no reload, no restart)` },
    { concern: "firewall", case: "firewall-none-coexist", when: (c) => noFirewall(c) && !clean(c) && c.spec.coexist.firewall === "append", decision: "coexist", why: () => "no firewall; none is imposed beside other software" },
    { concern: "firewall", case: "firewall-bootstrap", when: (c) => noFirewall(c), decision: "own", why: () => "vps bootstrap writes the firewall" },
    // Docker: an engine already there is adopted (bootstrap never reinstalls it); none is installed by bootstrap.
    { concern: "docker", case: "docker-adopt-pinned", when: (c) => hasDocker(c) && c.facts.docker === c.pins.docker, decision: "adopt", why: (c) => `Docker ${c.facts.docker}, its pin` },
    { concern: "docker", case: "docker-adopt-other", when: (c) => hasDocker(c), decision: "adopt", why: (c) => `Docker ${c.facts.docker} adopted as it is (the pin is ${c.pins.docker}; never upgraded in place)` },
    { concern: "docker", case: "docker-bootstrap", when: (c) => c.facts.docker === "none", decision: "own", why: (c) => `vps bootstrap installs Docker ${c.pins.docker}` },
    // The swarm the stacks run on.
    { concern: "swarm", case: "swarm-active", when: (c) => c.facts.swarm === "active", decision: "adopt", why: () => "the swarm is active" },
    { concern: "swarm", case: "swarm-init", when: (c) => c.facts.swarm === "inactive" || (c.facts.swarm === "none" && c.facts.docker === "none"), decision: "own", why: () => "vps swarm init makes a one-manager swarm" },
    // A k3s already on the box is left alone; the app stacks run on the swarm (ops/host-roles.yaml app-host engine).
    { concern: "k3s", case: "k3s-absent", when: (c) => c.facts.k3s === "absent", decision: "skip", why: () => "no k3s" },
    { concern: "k3s", case: "k3s-coexist", when: (c) => c.facts.k3s === "present", decision: "coexist", why: () => "k3s kept as it is; the harness stacks run on the swarm beside it" },
    // The edge: Traefik on 80/443, beside another web server on a second address when the file says so.
    { concern: "edge", case: "edge-off", when: (c) => !wantsEdge(c), decision: "skip", why: () => "no edge declared" },
    { concern: "edge", case: "edge-inventory-tunnel", when: (c) => c.server.ingressMode !== "edge", decision: "stop", why: (c) => `the file declares edge.traefik but ops/vps/servers/${c.server.id}.yaml ingress.mode is ${c.server.ingressMode}` },
    { concern: "edge", case: "edge-adopt", when: (c) => traefikServes(c.facts.edgeBinds, edgeAddress(c)), decision: "adopt", why: (c) => `Traefik answers 443 on ${c.facts.edgeBinds.join(", ")}, the edge address ${edgeAddress(c)}` },
    { concern: "edge", case: "edge-no-secondary", when: (c) => c.spec.coexist.web === "secondary-ip" && edgeAddress(c) === c.server.host, decision: "stop", why: (c) => `web: secondary-ip but ops/vps/servers/${c.server.id}.yaml names no ingress.edgeAddress other than the host` },
    { concern: "edge", case: "edge-own", when: (c) => c.facts.webListeners.length === 0, decision: "own", why: () => "nothing else on 80/443: host up deploys Traefik (vps edge up) on every address" },
    { concern: "edge", case: "edge-held-fallback", when: (c) => holdingEdge(c).length > 0 || c.facts.webListeners.length > 0, decision: "stop", why: (c) => `another server holds the web ports (${c.facts.webListeners.join(", ")}) and no Traefik answers on ${edgeAddress(c)}; vps edge up binds every address, so it cannot go beside it yet: ${c.spec.coexist.fallback === "tunnel" ? "the fallback is a Cloudflare Tunnel door (`vps domain add` for a name under the owner's zone)" : "the file names no fallback"}; add this case by a lane` },
    // The GitHub runners need cgroup v2 for their rootless Docker and capped slice (ops/vps.yaml runner).
    { concern: "runners", case: "runners-off", when: (c) => !c.wanted.services.includes("ci.gh-runners"), decision: "skip", why: () => "no runners declared" },
    { concern: "runners", case: "runners-cgroup-v2", when: (c) => c.facts.cgroup === "v2", decision: "own", why: () => "cgroup v2: host up deploys the runners that are missing (rootless Docker, capped slice, own disk image)" },
    { concern: "runners", case: "runners-cgroup-v1", when: (c) => c.facts.cgroup === "v1", decision: "stop", why: () => "the box runs cgroup v1; the runners' rootless Docker and capped slice need cgroup v2 (boot with systemd.unified_cgroup_hierarchy=1)" },
    // The build keys of the remote BuildKit, one per repository.
    { concern: "build-keys", case: "build-keys-none", when: (c) => c.spec.buildKeys.length === 0, decision: "skip", why: () => "no build keys declared" },
    { concern: "build-keys", case: "build-keys-present", when: (c) => missingKeys(c).length === 0, decision: "adopt", why: (c) => `build keys present for ${c.spec.buildKeys.join(", ")}` },
    { concern: "build-keys", case: "build-keys-add", when: (c) => missingKeys(c).length > 0, decision: "own", why: (c) => `vps build-key add for ${missingKeys(c).join(", ")}` },
]

/** The concerns of the table, in order. */
export const INSTALL_CONCERNS: readonly string[] = [...new Set(INSTALL_TABLE.map((row) => row.concern))]

/** Runs the table: one finding per concern, a stop for a concern no row matches. */
export const decideInstall = (context: InstallContext, table: readonly InstallRow[] = INSTALL_TABLE): InstallFinding[] =>
    [...new Set(table.map((row) => row.concern))].map((concern) => {
        const row = table.find((candidate) => candidate.concern === concern && candidate.when(context))
        if (row === undefined) return { concern, case: "unknown", decision: "stop", detail: `no row of the decision table knows this box (${factLine(concern, context.facts)}); stop: add the case by a lane (a row in cli/src/harness/vps/install.ts and its test)` }
        return { concern, case: row.case, decision: row.decision, detail: row.why(context) }
    })

const factLine = (concern: string, facts: InstallFacts): string => {
    switch (concern) {
        case "os":
            return `os=${facts.os}`
        case "firewall":
        case "bootstrap":
            return `firewall=${facts.firewall} active=${facts.firewallActive} docker=${facts.docker} panels=${facts.panels.join(",") || "none"}`
        case "docker":
            return `docker=${facts.docker}`
        case "swarm":
            return `swarm=${facts.swarm}`
        case "k3s":
            return `k3s=${facts.k3s}`
        case "runners":
            return `cgroup=${facts.cgroup}`
        default:
            return JSON.stringify(facts)
    }
}

/** One command of an install plan: a `starci` argv (without `--execute`) and why it runs. */
export interface InstallCommand {
    readonly argv: readonly string[]
    /** Whether the verb takes `--execute` (a remote verb's dry-run flag); local config writes do not. */
    readonly execute: boolean
    readonly why: string
}

/** The plan of a run: the findings, whether any stops, and the commands in order. */
export interface InstallPlan {
    readonly server: string
    readonly findings: readonly InstallFinding[]
    readonly stopped: boolean
    readonly commands: readonly InstallCommand[]
    readonly verify: readonly string[]
}

const decided = (findings: readonly InstallFinding[], concern: string): InstallFinding | undefined => findings.find((finding) => finding.concern === concern)

/**
 * Projects the findings onto the existing verbs: the config.yaml entry (`vps add|set`), `vps bootstrap`, `vps swarm init`, `host up --host`
 * (every missing service of the roles, adopted ones kept), then each missing build key. A plan with a stop has no commands.
 */
export const installPlan = (context: InstallContext, findings: readonly InstallFinding[], machine: string[] | null): InstallPlan => {
    const id = context.server.id
    const stopped = findings.some((finding) => finding.decision === "stop")
    const commands: InstallCommand[] = []
    if (!stopped) {
        if (machine !== null) commands.push({ argv: machine, execute: false, why: "the machine's roles, services and settings in this host's config.yaml" })
        if (decided(findings, "bootstrap")?.decision === "own") commands.push({ argv: ["vps", "bootstrap", id], execute: true, why: "a clean box: the ops user, sshd, firewall, intrusion guard and Docker at its pin" })
        if (decided(findings, "swarm")?.decision === "own") commands.push({ argv: ["vps", "swarm", "init", id], execute: true, why: "a one-manager swarm and the edge network" })
        commands.push({ argv: ["host", "up", "--host", id], execute: true, why: "deploys every missing service of the roles (adopted ones are recorded, never redeployed), each with its rollback" })
        for (const repo of decided(findings, "build-keys")?.decision === "own" ? missingKeys(context) : []) commands.push({ argv: ["vps", "build-key", "add", id, "--repo", repo], execute: true, why: `the remote BuildKit key of ${repo} and its Actions secrets` })
    }
    return { server: id, findings, stopped, commands, verify: context.spec.verify }
}

/** The plan's print: the findings, then the commands, then the verify probes. */
export const describeInstall = (plan: InstallPlan, execute: boolean): string[] => [
    `vps install ${plan.server}: ${plan.stopped ? "STOPPED: a fact needs a decision the table does not hold" : execute ? "executing" : "dry run (add --execute to apply)"}`,
    ...plan.findings.map((finding) => `  ${finding.decision.padEnd(7)} ${finding.concern} [${finding.case}]: ${finding.detail}`),
    ...(plan.stopped ? [] : ["  commands:", ...plan.commands.map((command, index) => `    ${String(index + 1)}. starci ${command.argv.join(" ")}${command.execute ? " --execute" : ""}  (${command.why})`)]),
    `  verify: ${plan.verify.join(", ")} answer 200`,
]
