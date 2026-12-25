import { edgeAddressOf } from "../../shared/infra/policy.js"
import type { ManagedServer, VpsPins, VpsPolicy } from "../../shared/infra/policy.js"
import { cleanScript, edgeBindScript, edgeListScript, openPorts, traefikServes } from "../../shared/infra/plan.js"

/**
 * The read-only probes of `vps doctor`: one script each that prints `key=value` lines, and the
 * pure readers that judge them. A probe changes nothing on the server and prints no secret.
 */

/** The `key=value` lines of a probe's output, the last value of a key kept. */
export const probeValues = (stdout: string): ReadonlyMap<string, string> => {
    const values = new Map<string, string>()
    for (const line of stdout.split(/\r?\n/)) {
        const at = line.indexOf("=")
        if (at > 0) values.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
    }
    return values
}

/** Counts the failed SSH logins of the last `hours`, from the journal or, without one, from the auth log. */
const failedLogins = (hours: number): string => `
if command -v journalctl >/dev/null 2>&1; then
  N=$(journalctl -q --no-pager --since "-${String(hours)} hours" -t sshd -t sshd-session 2>/dev/null | grep -cE 'Failed (password|publickey)|Invalid user|authentication failure' || true)
else
  N=$(cat /var/log/auth.log /var/log/secure 2>/dev/null | grep -cE 'Failed (password|publickey)|Invalid user' || true)
fi
echo "ssh.failed=\${N:-0}"`.trim()

/** The probe of every server: what else runs there, sshd, failed logins, ports, firewall, intrusion guard, Docker, swarm, updates. */
const doctorBaseScript = (policy: VpsPolicy): string =>
    `
${cleanScript(policy)}
. /etc/os-release; echo "os=$ID"
sshd -T 2>/dev/null | awk '$1 ~ /^(passwordauthentication|permitrootlogin|kbdinteractiveauthentication|pubkeyauthentication|permitemptypasswords)$/ {print "sshd." $1 "=" $2}'
${failedLogins(policy.health.failedLoginsHours)}
echo "listen=$(ss -Htln 2>/dev/null | awk '{print $4}' | grep -vE '^(127\\.|\\[::1\\]|::1)' | sed -E 's/.*:([0-9]+)$/\\1/' | sort -un | paste -sd, -)"
if command -v csf >/dev/null 2>&1; then echo firewall=csf; csf -l >/dev/null 2>&1 && echo firewall.active=yes || echo firewall.active=no
elif command -v ufw >/dev/null 2>&1; then echo firewall=ufw; ufw status 2>/dev/null | grep -q '^Status: active' && echo firewall.active=yes || echo firewall.active=no
elif command -v firewall-cmd >/dev/null 2>&1; then echo firewall=firewalld; [ "$(firewall-cmd --state 2>/dev/null)" = running ] && echo firewall.active=yes || echo firewall.active=no
else echo firewall=none; echo firewall.active=no; fi
systemctl is-active --quiet fail2ban && echo intrusion.fail2ban=active || echo intrusion.fail2ban=inactive
systemctl is-active --quiet lfd && echo intrusion.lfd=active || echo intrusion.lfd=inactive
echo "docker.version=$(docker version --format '{{.Server.Version}}' 2>/dev/null || echo none)"
echo "swarm.state=$(docker info --format '{{.Swarm.LocalNodeState}}' 2>/dev/null || echo none)"
if command -v apt-get >/dev/null 2>&1; then N=$(apt-get -s -o Debug::NoLocking=1 upgrade 2>/dev/null | grep -cE '^Inst .*-security' || true)
elif command -v dnf >/dev/null 2>&1; then N=$(dnf -q updateinfo list --security 2>/dev/null | wc -l)
else N=unknown; fi
echo "updates.security=\${N:-0}"
[ -f /var/run/reboot-required ] && echo reboot.required=yes || echo reboot.required=no`.trim()

/**
 * The doctor probe: what else runs on the box (a control panel, a listener on 80/443 that is not Docker), sshd's effective settings, failed SSH logins, public listening ports,
 * firewall, intrusion guard, Docker, swarm, pending security updates; on an edge server also the addresses Traefik binds and the names it routes.
 */
export const doctorScript = (policy: VpsPolicy, server?: Pick<ManagedServer, "ingressMode">): string =>
    `${doctorBaseScript(policy)}${server?.ingressMode === "edge" ? `\n${edgeBindScript()}\n${edgeListScript()}` : ""}`

/** One judged fact of a doctor run. */
export interface DoctorFinding {
    readonly check: string
    readonly status: "ok" | "warn" | "red"
    readonly detail: string
}

const ROOT_LOGINS = new Set(["prohibit-password", "without-password", "no"])

/**
 * The A/AAAA contents of each edge name under the owner's zone, read from Cloudflare by the doctor verb; a string is why they were not
 * read (no token sealed). A name with no A/AAAA record maps to an empty list.
 */
export type EdgeRecords = ReadonlyMap<string, readonly string[]> | string

/**
 * The edge findings: the edge address (ingress.edgeAddress, else host) is one Traefik binds, and every edge name's record points at an
 * address Traefik binds. A name pointing elsewhere answers through whatever else holds 80/443 there (another web server), never Traefik.
 */
export const judgeEdge = (server: Pick<ManagedServer, "id" | "host" | "ingress">, binds: readonly string[], records: EdgeRecords): DoctorFinding[] => {
    const address = edgeAddressOf(server)
    const fix = `\`starci vps up ${server.id} --service edge.traefik --ip <address Traefik binds> --execute\``
    const served = traefikServes(binds, address)
    const addressFinding: DoctorFinding =
        binds.length === 0
            ? { check: "edge.address", status: "red", detail: `no running Traefik container publishes 443; the edge names point at ${address}` }
            : { check: "edge.address", status: served ? "ok" : "red", detail: served ? `Traefik answers 443 on ${binds.join(", ")}; the edge names point at ${address}` : `Traefik answers 443 on ${binds.join(", ")}, not on the edge address ${address} (${server.ingress?.edgeAddress === undefined ? "the host; no ingress.edgeAddress" : "ingress.edgeAddress"}): ${fix}` }
    if (typeof records === "string") return [addressFinding, { check: "edge.names", status: "warn", detail: `the edge names' records were not read: ${records}` }]
    const wrong = [...records].flatMap(([name, contents]) => contents.filter((content) => !traefikServes(binds, content)).map((content) => `${name} -> ${content}`))
    const missing = [...records].filter(([, contents]) => contents.length === 0).map(([name]) => name)
    const findings: DoctorFinding[] = [addressFinding]
    findings.push(
        wrong.length === 0
            ? { check: "edge.names", status: "ok", detail: `${String(records.size)} edge name(s) point at an address Traefik answers on` }
            : { check: "edge.names", status: "red", detail: `edge name(s) point at an address Traefik does not listen on: ${wrong.join(", ")}; \`starci vps domain add ${server.id} <sub> --to <service>:<port> --execute\` re-points one at the edge address` },
    )
    if (missing.length > 0) findings.push({ check: "edge.records", status: "warn", detail: `Traefik routes ${missing.join(", ")} but the zone holds no A/AAAA record for it` })
    return findings
}

/** Judges the doctor probe's output against the policy and the server's own file; `edge` adds the edge findings of an edge server. */
export const judgeDoctor = (policy: VpsPolicy, server: ManagedServer, pins: VpsPins, stdout: string, edge?: EdgeRecords): DoctorFinding[] => {
    const values = probeValues(stdout)
    const value = (key: string): string => values.get(key) ?? "unknown"
    const finding = (check: string, ok: boolean, detail: string, otherwise: "warn" | "red" = "red"): DoctorFinding => ({ check, status: ok ? "ok" : otherwise, detail })
    const allowed = new Set(openPorts(policy, server).filter((port) => port.endsWith("/tcp")).map((port) => port.slice(0, -"/tcp".length)))
    const listening = value("listen").split(",").filter((port) => port !== "" && port !== "unknown")
    const swarmPorts = new Set(["2377", "7946"])
    const extra = listening.filter((port) => !allowed.has(port) && !swarmPorts.has(port))
    const security = value("updates.security")
    const failed = /^\d+$/.test(value("ssh.failed")) ? Number(value("ssh.failed")) : undefined
    const window = `in the last ${String(policy.health.failedLoginsHours)}h (the policy warns from ${String(policy.health.failedLoginsAlert)})`
    const firewallKind = value("firewall")
    const lfd = firewallKind === "csf" || server.firewallKind === "csf"
    const guard = lfd ? value("intrusion.lfd") : value("intrusion.fail2ban")
    const wantedSwarm = server.swarm.role === "none" ? "inactive" : "active"
    // What else runs on the box is a fact, never a failure: bootstrap works around it (infra/vps/policy.yaml bootstrap.coexist).
    const panels = values.get("clean.panels") ?? ""
    const listeners = values.get("clean.listeners") ?? ""
    const alone = panels === "" && listeners === ""
    const kept = new Set(panels === "" ? [] : policy.bootstrap.coexist.sshdKeep)
    // A key bootstrap leaves to the box beside a panel is reported as it is, not judged.
    const sshdFinding = (check: string, key: string, ok: boolean): DoctorFinding => {
        const shown = `${key} ${value(`sshd.${key.toLowerCase()}`)}`
        return kept.has(key) ? { check, status: "ok", detail: `${shown} (left to the box beside panel ${panels}, for its users' logins)` } : finding(check, ok, shown)
    }
    const firewallOn = value("firewall.active") === "yes"
    return [
        {
            check: "coexist",
            status: "ok",
            detail: alone ? "nothing else runs on the box: no control panel, nothing but Docker on the web ports" : `beside panel ${panels || "none"}; the web ports held by ${listeners || "nothing else"}; bootstrap works around them`,
        },
        finding("os", value("os") === server.os, `runs ${value("os")}, its file says ${server.os}`),
        sshdFinding("sshd.password", "PasswordAuthentication", value("sshd.passwordauthentication") === "no"),
        sshdFinding("sshd.keyboard", "KbdInteractiveAuthentication", value("sshd.kbdinteractiveauthentication") === "no"),
        sshdFinding("sshd.root", "PermitRootLogin", ROOT_LOGINS.has(value("sshd.permitrootlogin"))),
        finding("sshd.empty", value("sshd.permitemptypasswords") === "no", `PermitEmptyPasswords ${value("sshd.permitemptypasswords")}`),
        finding("sshd.failed", failed !== undefined && failed < policy.health.failedLoginsAlert, failed === undefined ? "the failed SSH logins could not be counted" : `${String(failed)} failed SSH login(s) ${window}`, "warn"),
        finding("firewall", firewallOn && (firewallKind === server.firewallKind || !alone), `${firewallKind} ${firewallOn ? "active" : "not active"}, the file says ${server.firewallKind}${firewallOn && firewallKind !== server.firewallKind && !alone ? " (the box's own, adopted)" : ""}`, alone ? "red" : "warn"),
        alone
            ? finding("ports", extra.length === 0, extra.length === 0 ? `listening publicly on ${listening.join(", ") || "nothing"}` : `listening publicly beyond the policy on ${extra.join(", ")} (the firewall must close them)`, "warn")
            : { check: "ports", status: "ok", detail: `listening publicly on ${listening.join(", ") || "nothing"}${extra.length === 0 ? "" : ` (${extra.join(", ")}: the other software's, left to it)`}` },
        finding("intrusion", guard === "active", `${lfd ? "lfd" : "fail2ban"} ${guard}`),
        finding("docker", value("docker.version") === pins.docker, `Docker ${value("docker.version")}, the pin is ${pins.docker}`, value("docker.version") === "none" ? "red" : "warn"),
        finding("swarm", value("swarm.state") === wantedSwarm, `swarm ${value("swarm.state")}, the file says ${server.swarm.role}`, "warn"),
        finding("updates", security === "0", `${security} security update(s) pending`, "warn"),
        finding("reboot", value("reboot.required") !== "yes", value("reboot.required") === "yes" ? "a reboot is pending" : "no reboot pending", "warn"),
        ...(server.ingressMode === "edge" && edge !== undefined ? judgeEdge(server, (values.get("edge.binds") ?? "").split(",").filter((bind) => bind !== ""), edge) : []),
    ]
}
