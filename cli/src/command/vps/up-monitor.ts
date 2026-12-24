import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { configDir } from "../../core/services/machines.js"
import { runPlan, runSteps } from "../../core/infra/fleet.js"
import { MONITOR_SECRETS } from "../../core/infra/monitor.js"
import type { MonitorSecret, StackName } from "../../core/infra/monitor.js"
import { ownerStore } from "../../core/infra/sealed.js"
import type { SealedStore } from "../../core/infra/sealed.js"
import { remoteInput } from "../../core/infra/ssh.js"
import type { SshSession } from "../../core/infra/ssh.js"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import type { VerbResult } from "../../shared/verb.js"
import { planResult } from "../../core/vps/shared.js"
import type { VpsData } from "../../core/vps/shared.js"
import type { MonitorRun } from "../../shared/infra/monitor-desired.js"

/** The keys of the sealed file (the server's <id>.enc.yaml, or the local one) that hold the generated secrets of the monitoring and CI stacks. */
const SEALED_KEYS: Readonly<Record<MonitorSecret, string>> = {
    grafana: "monitorGrafanaAdminPassword",
    glitchtipDb: "monitorGlitchtipDbPassword",
    glitchtipKey: "monitorGlitchtipSecretKey",
    jenkins: "ciJenkinsAdminPassword",
}

/** The sealed file of the local swarm's generated secrets of a stack: `.config/vps/<kind>/local.enc.yaml`, never tracked. */
const localSealedFile = (kind: StackName): string => join(configDir(), "vps", kind, "local.enc.yaml")

/** The bash of this machine for the local swarm: Git for Windows' on win32 (never WSL's), bash elsewhere. */
export const localBash = (): string => {
    if (process.platform !== "win32") return "bash"
    const git = join(process.env.ProgramFiles ?? "C:/Program Files", "Git", "bin", "bash.exe")
    if (!existsSync(git)) throw new Refusal("VPS_MONITOR_LOCAL_BASH", `the local swarm's steps run in Git for Windows' bash, not found at ${git}`)
    return git
}

/** The steps of the local swarm run as a local bash, the same scripts as on a server. */
export const localSession = (): SshSession => {
    const bash = localBash()
    return {
        run: (remote) => captureTool(bash, ["-s"], process.cwd(), { input: remoteInput(remote), timeoutMs: remote.timeoutMs }),
        close: () => undefined,
    }
}

/** Opens the generated secrets of a sealed file, making and sealing each one the stack reads for the first time. */
const generatedSecrets = (store: SealedStore, file: string, kinds: readonly MonitorSecret[]): Partial<Record<string, string>> => {
    const sealed = existsSync(file) ? store.open(file) : {}
    const out: Record<string, string> = {}
    const made: Record<string, string> = {}
    for (const kind of kinds) {
        const key = SEALED_KEYS[kind]
        const value = sealed[key] ?? ""
        out[MONITOR_SECRETS[kind]] = value === "" ? (made[key] = randomBytes(24).toString("base64url")) : value
    }
    if (Object.keys(made).length > 0) {
        mkdirSync(dirname(file), { recursive: true })
        store.write(file, made)
    }
    return out
}

/**
 * Runs a rendered stack's plan: a dry run prints it; with `execute` the secrets it reads are opened (each made and sealed the first time), then
 * the steps run on the server over its login, or on this machine's swarm. The one run of the monitoring and the CI stack.
 */
export const stackUp = async (run: MonitorRun, kind: StackName, execute: boolean, progress: (line: string) => void): Promise<VerbResult<VpsData>> => {
    const { policy, server, selected, budget, alerts, held, render, plan } = run
    const data = { budget, components: selected, alerts: { bots: alerts.bots.map((bot) => `${bot.project}/${bot.env}`), held: alerts.lacking } }
    if (!execute) {
        const result = planResult(plan, undefined, held)
        return { ...result, data: { ...result.data, ...data } }
    }
    const store = await ownerStore()
    const secrets: Partial<Record<string, string>> = generatedSecrets(store, server?.sealedFile ?? localSealedFile(kind), render.secrets)
    const outcomes = server === undefined ? await runSteps(policy, localSession(), plan.steps, secrets, progress) : await runPlan(policy, server, store, plan, secrets, progress)
    const result = planResult(plan, outcomes, held)
    return { ...result, data: { ...result.data, ...data } }
}
