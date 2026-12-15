import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { sessionFor } from "../../harness/vps/fleet.js"
import { loadBuildkit } from "../../harness/vps/buildkit.js"
import { componentCommands, componentOf, loadInstallSpec, machineCommand, readScanFacts, scanScript, wantedMachine } from "../../harness/vps/install.js"
import type { ComponentCommand, ScanFacts } from "../../harness/vps/install.js"
import { edgeAddressOf } from "../../harness/vps/policy.js"
import { localPlacement } from "../../harness/vps/placement-files.js"
import { resolveVpsAddons } from "../../harness/vps/spec-v2.js"
import { ownerStore } from "../../harness/vps/sealed.js"
import { loadHostRoles } from "../../harness/host-roles.js"
import { readMachines } from "../../harness/machines.js"
import { headline } from "../../shared/exec.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { EXECUTE, OWNER, pinsOf, READERS, scopeOf, SERVER_ID } from "./shared.js"
import type { VpsData } from "./shared.js"

/** The CLI entry of this build: a mapped verb runs as its own `starci` process, so it keeps its own refusals, locks and output. */
const MAIN = fileURLToPath(new URL("../../main.js", import.meta.url))

/** Runs one `starci` command to its end, forwarding its lines as progress; resolves its exit code. */
const runStarci = (argv: readonly string[], progress: (line: string) => void): Promise<number> =>
    new Promise((settle) => {
        progress(`$ starci ${argv.join(" ")}`)
        const child = spawn(process.execPath, [MAIN, ...argv], { cwd: process.cwd(), env: process.env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
        const forward = (chunk: Buffer): void => {
            for (const line of chunk.toString("utf8").split(/\r?\n/)) if (line.trim() !== "") progress(`  ${line}`)
        }
        child.stdout.on("data", forward)
        child.stderr.on("data", forward)
        child.on("error", () => { settle(1) })
        child.on("close", (code) => { settle(code ?? 1) })
    })

const commandLine = (command: ComponentCommand, execute: boolean): string => `starci ${command.argv.join(" ")}${command.local || !execute ? "" : " --execute"}`

/**
 * `starci vps install <component> <id> [--execute]`: installs one component on a managed server through the verbs that already deploy it
 * (harness/vps/install.ts componentCommands). The dry run prints the commands and runs the dry run of each remote one that does not wait on
 * a settings.yaml change before it; --execute runs them in order, the settings.yaml write first, and stops at the first that fails.
 */
export const vpsInstallVerb = defineVerb({
    path: ["vps", "install"],
    summary: "`install <component> <id>`: install one component on a managed server through the verbs that already deploy it: docker (vps bootstrap, which adopts an engine already there), k3s (declared, not built: refused), edge [--ip <addr>] (vps edge up, then edge address), monitor (vps monitor up), buildkit [--repo <r>...] (starci.buildkit on in settings.yaml, host up --host, vps build-key add), runners --repo <r>... [--count <n>] [--label <l>...] (ci.gh-runners on with its settings, host up --host); a dry run until --execute, stopping at the first command that fails",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-install@2",
    flags: {
        component: { kind: "string", summary: "docker | k3s | edge | monitor | buildkit | runners", required: true, positional: true },
        id: SERVER_ID,
        ip: { kind: "string", summary: "edge: the address Traefik answers on beside another web server (ingress.edgeAddress)" },
        repo: { kind: "list", summary: "buildkit: a repository that builds through it (a build key each); runners: a repository the runners register to; repeatable" },
        count: { kind: "string", summary: "runners: runners per repository" },
        label: { kind: "list", summary: "runners: a custom label beside self-hosted, linux and x64; repeatable" },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        const component = componentOf(flags.component)
        scopeOf(flags.id)
        const commands = componentCommands(loadHostRoles(), component, flags.id, readMachines().doc.machines[flags.id], { ...(flags.ip === undefined ? {} : { ip: flags.ip }), repos: flags.repo, ...(flags.count === undefined ? {} : { count: flags.count }), labels: flags.label })
        const lines = [`vps install ${component} ${flags.id}: ${flags.execute ? "executing" : "dry run (add --execute to apply)"}`, ...commands.map((command, index) => `  ${String(index + 1)}. ${commandLine(command, flags.execute)}  (${command.why})`)]
        const outcomes: { readonly command: string; readonly exitCode: number }[] = []
        let waits = false
        for (const command of commands) {
            if (!flags.execute && (command.local || waits)) {
                waits ||= command.local
                continue
            }
            const exitCode = await runStarci(flags.execute && !command.local ? [...command.argv, "--execute"] : command.argv, context.progress)
            outcomes.push({ command: commandLine(command, flags.execute), exitCode })
            if (exitCode !== 0) {
                lines.push(`  FAILED: ${commandLine(command, flags.execute)} exited ${String(exitCode)}${flags.execute ? "; the commands after it did not run" : ""}`)
                return { data: { component, commands, outcomes, execute: flags.execute }, message: lines.join("\n"), exitCode: 1 }
            }
        }
        if (!flags.execute && waits) lines.push("  the dry runs after the settings.yaml change print once it is written (--execute)")
        return { data: { component, commands, outcomes, execute: flags.execute }, message: lines.join("\n") }
    },
})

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
 * Verify the shared host and probe its declared URLs. A private v2 declaration takes precedence.
 * Only legacy v1 files project onto role settings. Project grants and runners are never overwritten here.
 */
export const vpsVerifyVerb = defineVerb({
    path: ["vps", "verify"],
    summary: "validate config/vps/<id>.yaml and probe its declared HTTPS URLs (200 after redirects). With no local file, verify the legacy install file and compare machine roles. Use vps plan for offline review",
    effect: "read",
    roles: READERS,
    schema: "starci/vps-verify@1",
    flags: { id: SERVER_ID },
    run: async (_context, flags): Promise<VerbResult<VpsData>> => {
        const local = localPlacement(flags.id)
        if (local !== undefined) {
            const { stacks } = resolveVpsAddons(local)
            const verify = await Promise.all(local.verify.map(verifyUrl))
            const red = verify.some((outcome) => !outcome.ok)
            const lines = [
                `vps verify ${flags.id}: config/vps/${flags.id}.yaml valid, ${String(stacks.length)} enabled addons`,
                ...verify.map((outcome) => `  ${outcome.ok ? "ok" : "FAIL"} ${outcome.url} ${String(outcome.status ?? "no answer")}`),
                verify.length === 0 ? "  no URL probes declared; configuration only" : "  HTTPS probes only; deployment state not checked",
            ]
            return { data: { server: flags.id, stacks, verify }, message: lines.join("\n"), exitCode: red ? 1 : 0 }
        }
        const catalog = loadHostRoles()
        const scope = scopeOf(flags.id)
        const spec = loadInstallSpec(catalog, scope.opsDir, flags.id)
        const wanted = wantedMachine(catalog, spec)
        const machine = machineCommand(catalog, flags.id, readMachines().doc.machines[flags.id], wanted)
        const verify = await Promise.all(spec.verify.map(verifyUrl))
        const red = verify.some((outcome) => !outcome.ok)
        const lines = [
            `vps verify ${flags.id}: ${red ? "red" : "green"}`,
            `  file ops/vps/install/${flags.id}.yaml: valid; roles ${wanted.roles.join(", ")}; services ${wanted.services.join(", ")}`,
            `  coexist: ${Object.entries(spec.coexist).map(([key, value]) => `${key} ${value}`).join(", ")}${spec.buildKeys.length === 0 ? "" : `; build keys ${spec.buildKeys.join(", ")}`}`,
            machine === null ? "  settings.yaml: matches the file" : `  settings.yaml: differs; starci ${machine.join(" ")}`,
            ...verify.map((outcome) => `  ${outcome.ok ? "ok  " : "FAIL"} ${outcome.url}: ${outcome.status === null ? "no answer" : String(outcome.status)}${outcome.detail === "" ? "" : ` (${outcome.detail})`}`),
        ]
        return { data: { spec, wanted, machine, verify }, message: lines.join("\n"), ...(red ? { exitCode: 1 } : {}) }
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
