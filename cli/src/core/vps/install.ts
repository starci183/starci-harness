import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { sessionFor } from "../../harness/vps/fleet.js"
import { loadBuildkit } from "../../harness/vps/buildkit.js"
import { decideInstall, describeInstall, installPlan, installProbeScript, loadInstallSpec, machineCommand, readInstallFacts, wantedMachine } from "../../harness/vps/install.js"
import type { InstallCommand, InstallContext } from "../../harness/vps/install.js"
import { ownerStore } from "../../harness/vps/sealed.js"
import { loadHostRoles } from "../../harness/host-roles.js"
import { readMachines } from "../../harness/machines.js"
import { headline } from "../../shared/exec.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { EXECUTE, OWNER, pinsOf, scopeOf, SERVER_ID } from "./shared.js"
import type { VpsData } from "./shared.js"

/** The CLI entry of this build: a projected command runs as its own `starci` process, so each verb keeps its own refusals and output. */
const MAIN = fileURLToPath(new URL("../../main.js", import.meta.url))

/** Runs one projected command to its end, forwarding its lines as progress; resolves its exit code. */
const runCommand = (command: InstallCommand, progress: (line: string) => void): Promise<number> =>
    new Promise((settle) => {
        const argv = [...command.argv, ...(command.execute ? ["--execute"] : [])]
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
 * `starci vps install <id> [--execute]`: installs or repairs a server from its one file ops/vps/install/<id>.yaml. It probes the box over the
 * sealed login (read-only), runs the decision table (adopt, coexist, own or stop per concern), prints the projected commands and the verify
 * probes; with --execute, and only when nothing stops, it runs those commands in order (stopping at the first that fails) and then the probes.
 */
export const vpsInstallVerb = defineVerb({
    path: ["vps", "install"],
    summary: "install or repair a managed server from its one declarative file ops/vps/install/<id>.yaml (schema starci/vps-install@1: the stacks of ops/host-roles.yaml, how to live beside a panel, firewall, Docker or web server already there, build keys, verify URLs): a read-only probe, a decision table in code (adopt, coexist, own or stop; a fact it does not know stops), the projected verbs (vps add|set, vps bootstrap, vps swarm init, host up --host, vps build-key add) and the verify probes (200 each); a dry run until --execute",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-install@1",
    flags: { id: SERVER_ID, execute: EXECUTE },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        const catalog = loadHostRoles()
        const scope = scopeOf(flags.id)
        const spec = loadInstallSpec(catalog, scope.opsDir, flags.id)
        const wanted = wantedMachine(catalog, spec)
        const store = await ownerStore()
        const session = await sessionFor(scope.policy, scope.server, store)
        let stdout: string
        try {
            const run = await session.run({ script: installProbeScript(scope.policy, loadBuildkit(scope.opsDir)), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
            if (run.exitCode !== 0) throw new Refusal("VPS_INSTALL_PROBE_FAILED", `the install probe failed on ${scope.server.id}: ${headline(run.stderr) || `exit ${String(run.exitCode)}`}`)
            stdout = run.stdout
        } finally {
            session.close()
        }
        const facts = readInstallFacts(stdout)
        const install: InstallContext = { spec, facts, server: scope.server, policy: scope.policy, pins: pinsOf(scope), wanted }
        const findings = decideInstall(install)
        const plan = installPlan(install, findings, machineCommand(catalog, flags.id, readMachines().doc.machines[flags.id], wanted))
        const lines = describeInstall(plan, flags.execute)
        if (plan.stopped) return { data: { plan, facts, outcomes: null, verify: null }, message: lines.join("\n"), exitCode: 1 }
        const outcomes: { readonly command: string; readonly exitCode: number }[] = []
        if (flags.execute)
            for (const command of plan.commands) {
                const exitCode = await runCommand(command, context.progress)
                outcomes.push({ command: `starci ${command.argv.join(" ")}`, exitCode })
                if (exitCode !== 0) {
                    lines.push(`  FAILED: starci ${command.argv.join(" ")} exited ${String(exitCode)}; the commands after it did not run`)
                    return { data: { plan, facts, outcomes, verify: null }, message: lines.join("\n"), exitCode: 1 }
                }
            }
        const verify = await Promise.all(plan.verify.map(verifyUrl))
        lines.push(...verify.map((outcome) => `  ${outcome.ok ? "ok  " : "FAIL"} ${outcome.url}: ${outcome.status === null ? "no answer" : String(outcome.status)}${outcome.detail === "" ? "" : ` (${outcome.detail})`}`))
        const red = flags.execute && verify.some((outcome) => !outcome.ok)
        return { data: { plan, facts, outcomes: flags.execute ? outcomes : null, verify }, message: lines.join("\n"), ...(red ? { exitCode: 1 } : {}) }
    },
})
