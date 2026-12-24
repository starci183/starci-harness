import { sessionFor } from "../infra/fleet.js"
import { recordsOf, zoneId } from "../infra/cloudflare.js"
import type { ManagedServer, VpsPolicy } from "../infra/policy.js"
import { doctorScript, judgeDoctor } from "../infra/probe.js"
import type { EdgeRecords } from "../infra/probe.js"
import { ownerStore } from "../infra/sealed.js"
import type { SealedStore } from "../infra/sealed.js"
import { serviceNames } from "../infra/services.js"
import { serviceScope, serviceStatusLines } from "../../command/vps/up-services.js"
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

/** `starci vps doctor <id>`: read-only judgment of one server's settings against infra/vps/policy.yaml. */
export const vpsDoctorVerb = defineVerb({
    path: ["vps", "doctor"],
    summary: "judge one managed server against infra/vps/policy.yaml, read-only: what else runs there (a control panel, another web server; reported, never a failure), sshd settings, failed SSH logins, public listening ports, firewall, intrusion guard, Docker version and swarm, pending security updates and reboots; on an edge server also whether Traefik binds its edge address (ingress.edgeAddress, else host) and whether every edge name under the owner's domain points at an address Traefik listens on (Cloudflare records); then each shared service of infra/vps/services: its stack, tasks, model line and network",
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
            const run = await session.run({ script: doctorScript(scope.policy, scope.server), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
            if (run.exitCode !== 0) throw new Refusal("VPS_DOCTOR_FAILED", `the doctor probe failed on ${scope.server.id}: ${headline(run.stderr) || `exit ${String(run.exitCode)}`}`)
            const findings = judgeDoctor(scope.policy, scope.server, pins, run.stdout, await edgeOf(scope.policy, scope.infraDir, scope.server, store, run.stdout))
            const red = findings.filter((finding) => finding.status === "red").length
            const warn = findings.filter((finding) => finding.status === "warn").length
            const lines = [`${scope.server.id}: ${red === 0 ? (warn === 0 ? "green" : "green with warnings") : "red"}`, ...findings.map((finding) => `  ${finding.status.padEnd(4)} ${finding.check}: ${finding.detail}`)]
            if (red > 0) lines.push(`  \`starci vps bootstrap ${scope.server.id}\` (a dry run first) brings it to the policy, beside whatever else the box runs`)
            // What the shared services of the catalog run on this server; reported, never judged.
            const shared: { readonly service: string; readonly lines: readonly string[] }[] = []
            for (const name of serviceNames(scope.policy, scope.infraDir)) shared.push({ service: name, lines: await serviceStatusLines(serviceScope(scope.server.id, name), session) })
            lines.push(...shared.flatMap((entry) => [`  service ${entry.service}:`, ...entry.lines.map((line) => `    ${line}`)]))
            return { data: { server: scope.server.id, findings, shared, verdict: red === 0 ? "green" : "red" }, message: lines.join("\n"), ...(red > 0 ? { exitCode: 1 } : {}) }
        } finally {
            session.close()
        }
    },
})
