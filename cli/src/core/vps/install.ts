import { sessionFor } from "../../harness/vps/fleet.js"
import { loadBuildkit } from "../../harness/vps/buildkit.js"
import { loadInstallSpec, machineCommand, readScanFacts, scanScript, wantedMachine } from "../../harness/vps/install.js"
import type { ScanFacts } from "../../harness/vps/install.js"
import { edgeAddressOf } from "../../harness/vps/policy.js"
import { ownerStore } from "../../harness/vps/sealed.js"
import { loadHostRoles } from "../../harness/host-roles.js"
import { readMachines } from "../../harness/machines.js"
import { headline } from "../../shared/exec.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { OWNER, pinsOf, READERS, scopeOf, SERVER_ID } from "./shared.js"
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

/**
 * The primitives the skill /install-vps calls, in their usual order (skills/install-vps/SKILL.md says which one a fact calls for). Each is
 * idempotent and a dry run until --execute, except the config.yaml write, which is local.
 */
const primitives = (id: string): string[] => [
    `starci vps scan ${id}                       the box's facts, read-only`,
    `starci vps doctor ${id}                     the box judged against ops/vps.yaml, read-only`,
    `starci vps bootstrap ${id}                  ops user, sshd, firewall ports, intrusion guard, Docker; adapts to what else is there`,
    `starci vps swarm init ${id}                 a one-manager swarm and the edge network`,
    `starci host up --host ${id}                 every missing service of the roles (Traefik, monitoring, Jenkins, BuildKit, runners), each with its rollback`,
    `starci vps edge address ${id} <ip>          Traefik's secondary address beside another web server`,
    `starci vps build-key add ${id} --repo <r>   a remote BuildKit key and its Actions secrets`,
]

/**
 * `starci vps install <id>`: validates the server's file ops/vps/install/<id>.yaml against its schema and the role catalog, prints the
 * `vps add|set` that writes it into this host's config.yaml (none when equal), the primitives, and the verify URLs' answers now. It reaches
 * no server and decides nothing on one: the skill /install-vps reads the file and `vps scan` and calls the primitives.
 */
export const vpsInstallVerb = defineVerb({
    path: ["vps", "install"],
    summary: "validate a managed server's one declarative file ops/vps/install/<id>.yaml (schema starci/vps-install@1: the stacks of ops/host-roles.yaml with their settings, how to coexist with what is on the box, build keys, verify URLs), print the `vps add|set` that writes it into this host's config.yaml, the primitives the skill /install-vps calls (vps scan, bootstrap, swarm init, host up --host, edge address, build-key add) and the verify URLs' answers now; reaches no server, changes nothing",
    effect: "read",
    roles: OWNER,
    schema: "starci/vps-install@1",
    flags: { id: SERVER_ID },
    run: async (_context, flags): Promise<VerbResult<VpsData>> => {
        const catalog = loadHostRoles()
        const scope = scopeOf(flags.id)
        const spec = loadInstallSpec(catalog, scope.opsDir, flags.id)
        const wanted = wantedMachine(catalog, spec)
        const machine = machineCommand(catalog, flags.id, readMachines().doc.machines[flags.id], wanted)
        const verify = await Promise.all(spec.verify.map(verifyUrl))
        const lines = [
            `vps install ${flags.id}: ops/vps/install/${flags.id}.yaml is valid`,
            `  roles ${wanted.roles.join(", ")}; services ${wanted.services.join(", ")}`,
            `  coexist: ${Object.entries(spec.coexist).map(([key, value]) => `${key} ${value}`).join(", ")}`,
            ...(spec.buildKeys.length === 0 ? [] : [`  build keys: ${spec.buildKeys.join(", ")}`]),
            machine === null ? "  config.yaml: the machine already matches the file" : `  config.yaml: starci ${machine.join(" ")}`,
            "  primitives (skills/install-vps/SKILL.md says which a fact calls for):",
            ...primitives(flags.id).map((line) => `    ${line}`),
            "  verify:",
            ...verify.map((outcome) => `    ${outcome.ok ? "ok  " : "FAIL"} ${outcome.url}: ${outcome.status === null ? "no answer" : String(outcome.status)}${outcome.detail === "" ? "" : ` (${outcome.detail})`}`),
        ]
        return { data: { spec, wanted, machine, verify }, message: lines.join("\n") }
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
    schema: "starci/vps-scan@1",
    flags: { id: SERVER_ID },
    run: async (_context, flags): Promise<VerbResult<VpsData>> => {
        const scope = scopeOf(flags.id)
        const session = await sessionFor(scope.policy, scope.server, await ownerStore())
        let stdout: string
        try {
            const run = await session.run({ script: scanScript(scope.policy, loadBuildkit(scope.opsDir)), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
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
