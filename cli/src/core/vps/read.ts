import { fleetOf, sessionFor } from "../../harness/vps/fleet.js"
import type { FleetRow } from "../../harness/vps/fleet.js"
import { loadVpsPolicy, locateFleetOps } from "../../harness/vps/policy.js"
import { recordsOf, zoneId } from "../../harness/vps/cloudflare.js"
import type { ManagedServer, VpsPolicy } from "../../harness/vps/policy.js"
import { doctorScript, judgeDoctor } from "../../harness/vps/probe.js"
import type { EdgeRecords } from "../../harness/vps/probe.js"
import { ownerStore } from "../../harness/vps/sealed.js"
import type { SealedStore } from "../../harness/vps/sealed.js"
import { headline } from "../../shared/exec.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { cloudflareOf, edgeNames } from "./domain.js"
import { machineRows } from "./machines.js"
import { placementIds } from "../../harness/vps/placement-files.js"
import { pinsOf, READERS, scopeOf, SERVER_ID } from "./shared.js"
import type { VpsData } from "./shared.js"

const percent = (value: number | null): string => (value === null ? "-" : `${String(value)}%`)
const days = (seconds: number | null): string => (seconds === null ? "-" : `${(seconds / 86_400).toFixed(1)}d`)

const rowLine = (row: FleetRow): string => {
    const head = `${row.id}  ${row.provider} ${row.os} ${row.ingress} swarm:${row.swarmRole}  ${row.uiUrl}${row.panelUrl === null ? "" : `  panel ${row.panelUrl}`}`
    const health = row.health
    if (health === null) return `${head}\n  not probed (--offline)`
    if (!health.reachable) return `${head}\n  UNREACHABLE: ${health.error ?? "no answer"}`
    const swarm = health.swarm === null ? "-" : `${health.swarm.state}${health.swarm.nodes === null ? "" : ` ${String(health.swarm.nodes)} node(s) ${String(health.swarm.services ?? 0)} service(s)`}`
    const figures = `  up ${days(health.uptimeSeconds)}, ${String(health.cpuCount ?? "-")} cpu load ${String(health.load1 ?? "-")}, mem ${percent(health.memoryPercent)}, disk ${percent(health.diskPercent)}, failed ssh logins ${String(health.failedLogins ?? "-")}, swarm ${swarm}`
    return [head, figures, ...health.alerts.map((alert) => `  ALERT: ${alert}`)].join("\n")
}

/** `starci vps list [--offline]`: the managed fleet with each server's health; changes nothing. */
export const vpsListVerb = defineVerb({
    path: ["vps", "list"],
    summary: "list this host's machines (settings.yaml, never pushed: local and every `vps add`, each with its roles and the services they turn on), then the managed VPS fleet of .config/vps/servers and settings.yaml with each server's health over its sealed login (reachable, uptime, CPU, memory, disk, failed ssh logins, swarm nodes and services) and its UI and panel links; changes nothing",
    effect: "read",
    roles: READERS,
    schema: "starci/vps-list",
    flags: { offline: { kind: "boolean", summary: "only the inventory, no ssh (no owner key needed)" } },
    run: async (_context, flags): Promise<VerbResult<VpsData>> => {
        const opsDir = locateFleetOps()
        const policy = loadVpsPolicy(opsDir)
        const machines = machineRows()
        const rows = await fleetOf(policy, opsDir, !flags.offline, ownerStore)
        const alerts = rows.reduce((sum, row) => sum + (row.health?.alerts.length ?? 0), 0)
        const fleet = rows.length === 0 ? "no managed server yet: `starci vps add <name> --host <addr> --user <user> --roles <r1,r2>` adds one (contexts/harness/host.md \"Machines\")" : rows.map(rowLine).join("\n")
        const declarations = placementIds()
        const message = [`machines (${machines.file}${machines.exists ? "" : ", not written yet"}):`, ...machines.lines.map((line) => `  ${line}`), ...declarations.map((id) => `  .config/vps/${id}.yaml (declaration)`), "fleet:", fleet].join("\n")
        return { data: { machines: machines.views, declarations, servers: rows, alerts }, message }
    },
})

/**
 * The A/AAAA contents of each name Traefik routes under the owner's zone (the doctor's edge list lines), read from Cloudflare; names of
 * other zones are not the harness's records and are skipped. Without a sealed token, the reason instead.
 */
const edgeRecords = async (policy: VpsPolicy, opsDir: string, store: SealedStore, stdout: string): Promise<EdgeRecords> => {
    const domain = policy.ingress.domain
    const names = [...new Set(edgeNames(stdout).map((entry) => entry.hostname.toLowerCase()))].filter((name) => name === domain || name.endsWith(`.${domain}`))
    let cloudflare
    try {
        cloudflare = cloudflareOf(policy, opsDir, store)
    } catch (error: unknown) {
        return error instanceof Refusal ? error.message : String(error)
    }
    const zone = await zoneId(cloudflare.call, domain)
    const records = new Map<string, readonly string[]>()
    for (const name of names) records.set(name, (await recordsOf(cloudflare.call, zone, name)).filter((record) => record.name === name && (record.type === "A" || record.type === "AAAA")).map((record) => record.content))
    return records
}

/** The edge records of an edge server, nothing for a tunnel server. */
const edgeOf = async (policy: VpsPolicy, opsDir: string, server: ManagedServer, store: SealedStore, stdout: string): Promise<EdgeRecords | undefined> =>
    server.ingressMode === "edge" ? edgeRecords(policy, opsDir, store, stdout) : undefined

/** `starci vps doctor <id>`: read-only judgment of one server's settings against ops/vps.yaml. */
export const vpsDoctorVerb = defineVerb({
    path: ["vps", "doctor"],
    summary: "judge one managed server against ops/vps.yaml, read-only: what else runs there (a control panel, another web server; reported, never a failure), sshd settings, public listening ports, firewall, intrusion guard, Docker version and swarm, pending security updates and reboots; on an edge server also whether Traefik binds its edge address (ingress.edgeAddress, else host) and whether every edge name under the owner's domain points at an address Traefik listens on (Cloudflare records)",
    effect: "read",
    roles: READERS,
    schema: "starci/vps-doctor",
    flags: { id: SERVER_ID },
    run: async (_context, flags): Promise<VerbResult<VpsData>> => {
        const scope = scopeOf(flags.id)
        const pins = pinsOf(scope)
        const store = await ownerStore()
        const session = await sessionFor(scope.policy, scope.server, store)
        try {
            const run = await session.run({ script: doctorScript(scope.policy, scope.server), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
            if (run.exitCode !== 0) throw new Refusal("VPS_DOCTOR_FAILED", `the doctor probe failed on ${scope.server.id}: ${headline(run.stderr) || `exit ${String(run.exitCode)}`}`)
            const findings = judgeDoctor(scope.policy, scope.server, pins, run.stdout, await edgeOf(scope.policy, scope.opsDir, scope.server, store, run.stdout))
            const red = findings.filter((finding) => finding.status === "red").length
            const warn = findings.filter((finding) => finding.status === "warn").length
            const lines = [`${scope.server.id}: ${red === 0 ? (warn === 0 ? "green" : "green with warnings") : "red"}`, ...findings.map((finding) => `  ${finding.status.padEnd(4)} ${finding.check}: ${finding.detail}`)]
            if (red > 0) lines.push(`  \`starci vps bootstrap ${scope.server.id}\` (a dry run first) brings it to the policy, beside whatever else the box runs`)
            return { data: { server: scope.server.id, findings, verdict: red === 0 ? "green" : "red" }, message: lines.join("\n"), ...(red > 0 ? { exitCode: 1 } : {}) }
        } finally {
            session.close()
        }
    },
})
