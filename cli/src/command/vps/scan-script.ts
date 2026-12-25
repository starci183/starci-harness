import { buildKeyListScript } from "../../shared/infra/buildkit.js"
import type { BuildkitService } from "../../shared/infra/buildkit.js"
import { cleanScript, edgeBindScript } from "../../shared/infra/plan.js"
import { probeValues } from "./probe.js"
import type { VpsPolicy } from "../../shared/infra/policy.js"


/** The facts `vps doctor` prints: what is on the box, one `key=value` per fact; it changes nothing and prints no secret. */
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
