import { sessionFor } from "../../shared/infra/fleet.js"
import { loadBuildkit } from "../../shared/infra/buildkit.js"
import { recordsOf, zoneId } from "./cloudflare.js"
import { readScanFacts, scanScript } from "./scan-script.js"
import type { ScanFacts } from "./scan-script.js"
import { edgeAddressOf } from "../../shared/infra/policy.js"
import type { ManagedServer, VpsPolicy } from "../../shared/infra/policy.js"
import { doctorScript, judgeDoctor } from "./probe.js"
import type { EdgeRecords } from "./probe.js"
import { ownerStore } from "../../shared/infra/sealed.js"
import type { SealedStore } from "../../shared/infra/sealed.js"
import { serviceNames } from "../../shared/infra/services.js"
import { serviceScope, serviceStatusLines } from "./up-services.js"
import { headline } from "../../shared/exec.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { cloudflareOf, edgeNames } from "./domain.js"
import { pinsOf, READERS, scopeOf, SERVER_ID } from "./shared.js"
import type { VpsData } from "./shared.js"

/**
 * The A/AAAA contents of each name Traefik routes under the owner's zone (the doctor's edge list lines), read from Cloudflare; names of
 * other zones are not the harness's records and are skipped. Without a sealed token, the reason instead.
 */
const edgeRecords = async (policy: VpsPolicy, infraDir: string, store: SealedStore, stdout: string): Promise<EdgeRecords> => {
    const domain = policy.ingress.domain
    const names = [...new Set(edgeNames(stdout).map((entry) => entry.hostname.toLowerCase()))].filter((name) => name === domain || name.endsWith(`.${domain}`))
    let cloudflare
    try {
        cloudflare = cloudflareOf(policy, infraDir, store)
    } catch (error: unknown) {
        return error instanceof Refusal ? error.message : String(error)
    }
    const zone = await zoneId(cloudflare.call, domain)
    const records = new Map<string, readonly string[]>()
    for (const name of names) records.set(name, (await recordsOf(cloudflare.call, zone, name)).filter((record) => record.name === name && (record.type === "A" || record.type === "AAAA")).map((record) => record.content))
    return records
}

/** The edge records of an edge server, nothing for a tunnel server. */
const edgeOf = async (policy: VpsPolicy, infraDir: string, server: ManagedServer, store: SealedStore, stdout: string): Promise<EdgeRecords | undefined> =>
    server.ingressMode === "edge" ? edgeRecords(policy, infraDir, store, stdout) : undefined

const factLines = (facts: ScanFacts): string[] => [
    `os ${facts.os}`,
    `panel ${facts.panels.join(", ") || "none"}`,
    `web listeners (not Docker) ${facts.webListeners.join(", ") || "none"}`,
    `firewall ${facts.firewall} ${facts.firewallActive === "yes" ? "active" : facts.firewallActive === "no" ? "not active" : facts.firewallActive}, tcp in ${facts.firewallPorts.join(",") || "-"}${facts.firewall === "csf" ? `, DOCKER="${facts.csfDocker}"` : ""}`,
    `docker ${facts.docker}`,
    `swarm ${facts.swarm}`,
    `k3s ${facts.k3s}`,
    `cgroup ${facts.cgroup}`,
    `traefik answers 443 on ${facts.edgeBinds.join(", ") || "nothing"}`,
    `build keys ${facts.buildKeys.join(", ") || "none"}`,
]

/** `starci vps doctor <id>`: the facts of one server, then the judgment of its settings against infra/vps/policy.yaml; read-only. */
export const vpsDoctorVerb = defineVerb({
    path: ["vps", "doctor"],
    summary: "the facts of one managed server (OS, control panel, web listeners, firewall, Docker, swarm, k3s, the addresses Traefik answers on, build keys), then its judgment against infra/vps/policy.yaml, read-only: what else runs there (a control panel, another web server; reported, never a failure), sshd settings, failed SSH logins, public listening ports, firewall, intrusion guard, Docker version and swarm, pending security updates and reboots; on an edge server also whether Traefik binds its edge address (ingress.edgeAddress, else host) and whether every edge name under the owner's domain points at an address Traefik listens on (Cloudflare records); then each shared service of infra/vps/services: its stack, tasks, model line and network",
    effect: "read",
    judges: true,
    roles: READERS,
    schema: "starci/vps-doctor",
    flags: { id: SERVER_ID },
    run: async (_context, flags): Promise<VerbResult<VpsData>> => {
        const scope = scopeOf(flags.id)
        const pins = pinsOf(scope)
        const store = await ownerStore()
        const session = await sessionFor(scope.policy, scope.server, store)
        try {
            const scan = await session.run({ script: scanScript(scope.policy, loadBuildkit(scope.infraDir)), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
            if (scan.exitCode !== 0) throw new Refusal("VPS_DOCTOR_FAILED", `the facts could not be read on ${scope.server.id}: ${headline(scan.stderr) || `exit ${String(scan.exitCode)}`}`)
            const facts = readScanFacts(scan.stdout)
            const inventory = { sshPort: scope.server.sshPort, ingress: scope.server.ingressMode, edgeAddress: edgeAddressOf(scope.server), dockerPin: pins.docker }
            const run = await session.run({ script: doctorScript(scope.policy, scope.server), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
            if (run.exitCode !== 0) throw new Refusal("VPS_DOCTOR_FAILED", `the doctor probe failed on ${scope.server.id}: ${headline(run.stderr) || `exit ${String(run.exitCode)}`}`)
            const findings = judgeDoctor(scope.policy, scope.server, pins, run.stdout, await edgeOf(scope.policy, scope.infraDir, scope.server, store, run.stdout))
            const red = findings.filter((finding) => finding.status === "red").length
            const warn = findings.filter((finding) => finding.status === "warn").length
            const lines = [`${scope.server.id}: ${red === 0 ? (warn === 0 ? "green" : "green with warnings") : "red"}`,
                "  facts:", ...factLines(facts).map((line) => `    ${line}`),
                `    server file: ssh port ${String(inventory.sshPort)}, ingress ${inventory.ingress}, edge address ${inventory.edgeAddress}; Docker pin ${inventory.dockerPin}`,
                ...findings.map((finding) => `  ${finding.status.padEnd(4)} ${finding.check}: ${finding.detail}`)]
            if (red > 0) lines.push(`  \`starci vps bootstrap ${scope.server.id}\` (a dry run first) brings it to the policy, beside whatever else the box runs`)
            // What the shared services of the catalog run on this server; reported, never judged.
            const shared: { readonly service: string; readonly lines: readonly string[] }[] = []
            for (const name of serviceNames(scope.policy, scope.infraDir)) shared.push({ service: name, lines: await serviceStatusLines(serviceScope(scope.server.id, name), session) })
            lines.push(...shared.flatMap((entry) => [`  service ${entry.service}:`, ...entry.lines.map((line) => `    ${line}`)]))
            return { data: { server: scope.server.id, facts, inventory, findings, shared, verdict: red === 0 ? "green" : "red" }, message: lines.join("\n"), ...(red > 0 ? { exitCode: 1 } : {}) }
        } finally {
            session.close()
        }
    },
})
