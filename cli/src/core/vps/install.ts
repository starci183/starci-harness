import { sessionFor } from "../infra/fleet.js"
import { loadBuildkit } from "../infra/buildkit.js"
import { readScanFacts, scanScript } from "../infra/install.js"
import type { ScanFacts } from "../infra/install.js"
import { edgeAddressOf } from "../infra/policy.js"
import { readPlacement } from "../infra/placement-files.js"
import { resolveVpsAddons } from "../infra/spec.js"
import { ownerStore } from "../infra/sealed.js"
import { headline } from "../../shared/exec.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { pinsOf, READERS, scopeOf, SERVER_ID } from "./shared.js"
import type { VpsData } from "./shared.js"

/** One verify probe: the URL's answer after redirects, 200 or the reason it is not. */
interface VerifyOutcome {
    readonly url: string
    readonly status: number | null
    readonly ok: boolean
    readonly detail: string
}

const verifyUrl = async (url: string): Promise<VerifyOutcome> => {
    try {
        const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000) })
        await response.body?.cancel()
        return { url, status: response.status, ok: response.status === 200, detail: response.url === new URL(url).href ? "" : `via ${response.url}` }
    } catch (error: unknown) {
        return { url, status: null, ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
}

export const vpsVerifyVerb = defineVerb({
    path: ["vps", "verify"],
    summary: "validate .config/vps/<id>.yaml and probe the declared HTTPS URLs. Use vps plan for offline review",
    effect: "read",
    judges: true,
    roles: READERS,
    schema: "starci/vps-verify",
    flags: { id: SERVER_ID },
    run: async (_context, flags): Promise<VerbResult<VpsData>> => {
        const local = readPlacement(flags.id)
        const { stacks } = resolveVpsAddons(local)
        const verify = await Promise.all(local.verify.map(verifyUrl))
        const red = verify.some((outcome) => !outcome.ok)
        const lines = [
            `vps verify ${flags.id}: .config/vps/${flags.id}.yaml valid, ${String(stacks.length)} enabled addons`,
            ...verify.map((outcome) => `  ${outcome.ok ? "ok" : "FAIL"} ${outcome.url} ${String(outcome.status ?? "no answer")}`),
            verify.length === 0 ? "  no URL probes declared; configuration only" : "  HTTPS probes only; deployment state not checked",
        ]
        return { data: { server: flags.id, stacks, verify }, message: lines.join("\n"), exitCode: red ? 1 : 0 }
    },
})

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

/** `starci vps scan <id>`: the facts of a box, read-only, for the skill /install-vps to read. */
export const vpsScanVerb = defineVerb({
    path: ["vps", "scan"],
    summary: "the facts of a managed server, read-only over its sealed login: OS, control panel, the non-Docker listeners on 80/443, the firewall with its open TCP ports (and CSF's DOCKER), Docker and swarm, k3s, cgroup, the addresses Traefik answers 443 on, the remote BuildKit's keys; with the server file's ssh port, ingress and edge address and the Docker pin; judges nothing (`vps doctor` judges, the skill /install-vps decides)",
    effect: "read",
    roles: READERS,
    schema: "starci/vps-scan",
    flags: { id: SERVER_ID },
    run: async (_context, flags): Promise<VerbResult<VpsData>> => {
        const scope = scopeOf(flags.id)
        const session = await sessionFor(scope.policy, scope.server, await ownerStore())
        let stdout: string
        try {
            const run = await session.run({ script: scanScript(scope.policy, loadBuildkit(scope.infraDir)), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
            if (run.exitCode !== 0) throw new Refusal("VPS_SCAN_FAILED", `the scan failed on ${scope.server.id}: ${headline(run.stderr) || `exit ${String(run.exitCode)}`}`)
            stdout = run.stdout
        } finally {
            session.close()
        }
        const facts = readScanFacts(stdout)
        const inventory = { sshPort: scope.server.sshPort, ingress: scope.server.ingressMode, edgeAddress: edgeAddressOf(scope.server), dockerPin: pinsOf(scope).docker }
        const lines = [
            `vps scan ${scope.server.id}:`,
            ...factLines(facts).map((line) => `  ${line}`),
            `  server file: ssh port ${String(inventory.sshPort)}, ingress ${inventory.ingress}, edge address ${inventory.edgeAddress}; Docker pin ${inventory.dockerPin}`,
        ]
        return { data: { server: scope.server.id, facts, inventory }, message: lines.join("\n") }
    },
})
