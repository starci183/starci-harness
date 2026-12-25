import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { configDir } from "../../shared/config/machines.js"
import { ciRunFor } from "../../shared/infra/ci-desired.js"
import { CI_SECRETS } from "../../shared/infra/ci-stack.js"
import type { CiSecret } from "../../shared/infra/ci-stack.js"
import { runPlan, runSteps } from "../../shared/infra/fleet.js"
import { ownerStore } from "../../shared/infra/sealed.js"
import type { SealedStore } from "../../shared/infra/sealed.js"
import { remoteInput } from "../../shared/infra/ssh.js"
import type { SshSession } from "../../shared/infra/ssh.js"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import type { VerbResult } from "../../shared/verb.js"
import { planResult } from "./shared.js"
import type { VpsData } from "./shared.js"

/** The keys of the sealed file (the server's <id>.enc.yaml, or the local one) that hold the generated secrets of the CI stack. */
const SEALED_KEYS: Readonly<Record<CiSecret, string>> = { jenkins: "ciJenkinsAdminPassword" }

/** The sealed file of the local swarm's generated secrets: `.config/vps/ci/local.enc.yaml`, never tracked. */
const localSealedFile = (): string => join(configDir(), "vps", "ci", "local.enc.yaml")

/** The bash of this machine for the local swarm: Git for Windows' on win32 (never WSL's), bash elsewhere. */
export const localBash = (): string => {
    if (process.platform !== "win32") return "bash"
    const git = join(process.env.ProgramFiles ?? "C:/Program Files", "Git", "bin", "bash.exe")
    if (!existsSync(git)) throw new Refusal("VPS_LOCAL_BASH", `the local swarm's steps run in Git for Windows' bash, not found at ${git}`)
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
const generatedSecrets = (store: SealedStore, file: string, kinds: readonly CiSecret[]): Partial<Record<string, string>> => {
    const sealed = existsSync(file) ? store.open(file) : {}
    const out: Record<string, string> = {}
    const made: Record<string, string> = {}
    for (const kind of kinds) {
        const key = SEALED_KEYS[kind]
        const value = sealed[key] ?? ""
        out[CI_SECRETS[kind]] = value === "" ? (made[key] = randomBytes(24).toString("base64url")) : value
    }
    if (Object.keys(made).length > 0) {
        mkdirSync(dirname(file), { recursive: true })
        store.write(file, made)
    }
    return out
}

/**
 * The CI stack of a server that hosts the role `ci` (infra/roles.yaml), or of this machine's swarm (`id` undefined): the components of
 * infra/vps/ci/components.yaml, its files under /opt/starci/ci, the Jenkins admin password made once and sealed. A dry run prints the plan;
 * with `execute` the secrets it reads are opened, then the steps run on the server over its login, or on this machine's swarm.
 */
export const upCi = async (infraDir: string, id: string | undefined, execute: boolean, progress: (line: string) => void): Promise<VerbResult<VpsData>> => {
    const { policy, server, selected, budget, render, plan } = ciRunFor(infraDir, id)
    const data = { budget, components: selected }
    if (!execute) {
        const result = planResult(plan, undefined)
        return { ...result, data: { ...result.data, ...data } }
    }
    const store = await ownerStore()
    const secrets = generatedSecrets(store, server?.sealedFile ?? localSealedFile(), render.secrets)
    const outcomes = server === undefined ? await runSteps(policy, localSession(), plan.steps, secrets, progress) : await runPlan(policy, server, store, plan, secrets, progress)
    const result = planResult(plan, outcomes)
    return { ...result, data: { ...result.data, ...data } }
}
