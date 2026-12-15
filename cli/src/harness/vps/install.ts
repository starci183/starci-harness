import { Refusal } from "../../shared/errors.js"
import { machineServices, serviceSettings } from "../host-roles.js"
import type { HostRoles } from "../host-roles.js"
import type { Machine } from "../machines.js"
import { buildKeyListScript } from "./buildkit.js"
import type { BuildkitService } from "./buildkit.js"
import { cleanScript, edgeBindScript } from "./plan.js"
import { probeValues } from "./probe.js"
import type { VpsPolicy } from "./policy.js"

const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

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
        if (current === undefined) throw new Refusal("HOST_MACHINE_UNKNOWN", `${id} is no machine of this host's settings.yaml; \`starci vps add ${id}\` registers it`)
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
