import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { stderrTail } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import type { ManagedServer, VpsPolicy } from "./policy.js"
import type { PlanStep, StepSecret, VpsPlan } from "./plan.js"
import { requireKey, SERVER_KEYS } from "./sealed.js"
import type { SealedStore } from "./sealed.js"
import { openSession } from "./ssh.js"
import type { SshSession, SshTarget } from "./ssh.js"
import { machineSettingCall } from "../services/machines.js"

/** The user's own known_hosts (`~/.ssh/known_hosts`), which pins a settings.yaml machine's host keys; refused when absent. */
export const userKnownHosts = (): string => {
    const file = join(homedir(), ".ssh", "known_hosts")
    if (!existsSync(file)) throw new Refusal("VPS_SSH_KNOWN_HOSTS", `${file} does not exist: log in once with ssh to pin the machine's host key (StrictHostKeyChecking stays on)`)
    return readFileSync(file, "utf8")
}

/** The user, key and pinned host keys a session logs in with. */
export type ServerLogin = Pick<SshTarget, "user" | "privateKey" | "knownHosts">

/**
 * The login of a server, by where it is registered (contexts/machine/vps/login.yaml):
 * - a machine of settings.yaml with a key file (`sshKey`) logs in as its user with that file, its host key pinned by the user's known_hosts;
 * - an inventory server (.config/vps/servers/<id>.yaml) logs in with the login sealed beside it (VPS_USER, privateKey, knownHosts);
 * - a machine of settings.yaml with no key file logs in with a login its own sealed file holds, and otherwise is refused VPS_LOGIN_MISSING
 *   naming what is absent and the two ways to give it one, never by the name of a sealed key its file was never meant to hold.
 * `as` logs in as another user with the same key (bootstrap's check).
 */
export const loginOf = (server: ManagedServer, store: SealedStore, as?: string, knownHosts: () => string = userKnownHosts): ServerLogin => {
    if (server.login !== undefined) {
        const { keyFile, user } = server.login
        if (!existsSync(keyFile)) throw new Refusal("VPS_SSH_KEY", `the key file of ${server.id} (settings.yaml sshKey) does not exist: ${keyFile}`)
        return { user: as ?? user, privateKey: readFileSync(keyFile, "utf8"), knownHosts: knownHosts() }
    }
    if (server.loginGap !== undefined) {
        // Its sealed file holds the secrets generated for it (a stack's passwords); a login is there only when one was sealed into it.
        const own = existsSync(server.sealedFile) ? store.open(server.sealedFile) : {}
        const login = [SERVER_KEYS.user, SERVER_KEYS.privateKey, SERVER_KEYS.knownHosts].map((key) => own[key] ?? "")
        if (login.some((value) => value.trim() === ""))
            throw new Refusal(
                "VPS_LOGIN_MISSING",
                `${server.id} has no login this host can use: ${server.loginGap}. Give it one: put those inventory files back into .config/vps/servers/ (or set STARCI_CONFIG_DIR), or name its private key file with \`${machineSettingCall(server.id, "sshKey", "<path>")}\` (settings.yaml keeps the path, never the key; its host key is pinned by your ~/.ssh/known_hosts)`,
            )
    }
    const sealed = store.open(server.sealedFile)
    return { user: as ?? requireKey(sealed, SERVER_KEYS.user, server.sealedFile), privateKey: requireKey(sealed, SERVER_KEYS.privateKey, server.sealedFile), knownHosts: requireKey(sealed, SERVER_KEYS.knownHosts, server.sealedFile) }
}

/** Opens a session to a server with its login (loginOf). */
export const sessionFor = async (policy: VpsPolicy, server: ManagedServer, store: SealedStore, as?: string): Promise<SshSession> =>
    openSession({ host: server.host, port: server.sshPort, ...loginOf(server, store, as), connectTimeoutSeconds: policy.ssh.connectTimeoutSeconds })

/** What one executed step did. */
export interface StepOutcome {
    readonly id: string
    readonly outcome: "changed" | "unchanged" | "failed"
    readonly detail: string
}

export const outcomeOf = (entry: PlanStep, run: ToolRun): StepOutcome => {
    if (run.timedOut) return { id: entry.id, outcome: "failed", detail: "timed out" }
    if (run.exitCode !== 0) {
        const tail = stderrTail(run.stderr)
        return { id: entry.id, outcome: "failed", detail: tail === "" ? `exit ${String(run.exitCode)}` : `exit ${String(run.exitCode)}: ${tail}` }
    }
    // The last line is `changed` or `unchanged`, optionally `: <note>` (what the step adapted to); any other line is an unchanged's note.
    const last = run.stdout.trim().split(/\r?\n/).at(-1) ?? ""
    const marked = /^(changed|unchanged)(?:: (.*))?$/.exec(last)
    if (marked !== null) return { id: entry.id, outcome: marked[1] === "changed" ? "changed" : "unchanged", detail: marked[2] ?? "" }
    return { id: entry.id, outcome: "unchanged", detail: last }
}

/** Runs the steps of a plan in order, each with the secrets it names; stops at the first failure. */
export const runSteps = async (policy: VpsPolicy, session: SshSession, steps: readonly PlanStep[], secrets: Partial<Record<StepSecret, string>>, progress: (line: string) => void): Promise<StepOutcome[]> => {
    const outcomes: StepOutcome[] = []
    for (const entry of steps) {
        const values: Record<string, string> = {}
        for (const name of entry.secrets) {
            const value = secrets[name]
            if (value === undefined) throw new Refusal("VPS_PLAN_SECRET", `${entry.id} needs ${name}, which this run did not resolve`)
            values[name] = value
        }
        const outcome = outcomeOf(entry, await session.run({ script: entry.script, root: entry.root, secrets: values, timeoutMs: policy.ssh.commandTimeoutSeconds * 1000 }))
        progress(`${entry.id}: ${outcome.outcome}${outcome.detail === "" ? "" : ` (${outcome.detail})`}`)
        outcomes.push(outcome)
        if (outcome.outcome === "failed") break
    }
    return outcomes
}

/** Runs a whole plan over one session, closing it after. */
export const runPlan = async (policy: VpsPolicy, server: ManagedServer, store: SealedStore, plan: VpsPlan, secrets: Partial<Record<StepSecret, string>>, progress: (line: string) => void): Promise<StepOutcome[]> => {
    const session = await sessionFor(policy, server, store)
    try {
        return await runSteps(policy, session, plan.steps, secrets, progress)
    } finally {
        session.close()
    }
}
