import { tmpdir } from "node:os"
import { serviceSettings } from "../services/host-roles.js"
import type { HostRoles } from "../services/host-roles.js"
import type { Machine } from "../services/machines.js"
import { runSteps } from "../infra/fleet.js"
import type { StepOutcome } from "../infra/fleet.js"
import type { ManagedServer, VpsPolicy } from "../infra/policy.js"
import {
    absentOnGitHub,
    allOnline,
    deployCaps,
    GH_RUNNER_JQ,
    hostRefusals,
    judgeOnline,
    leftoverRunners,
    readGhRunners,
    readRunnerObservation,
    readRunnerProbe,
    repoOfUrl,
    retiredFolders,
    runnerBaseSteps,
    runnerFinalSteps,
    runnerObserveScript,
    runnerProbeScript,
    runnerRepoSteps,
    runnerRetireStep,
    runnerSlots,
} from "../infra/runner.js"
import type { GhRunner } from "../infra/runner.js"
import type { SshSession } from "../infra/ssh.js"
import { Refusal } from "../../shared/errors.js"
import { captureTool, headline } from "../../shared/exec.js"
import { RUNNER_SERVICE, runnerSettings } from "../infra/app-placement.js"
import type { RunnerSettings } from "../infra/app-placement.js"
import { machineSettingCall } from "../services/machines.js"

/**
 * The deployer of `ci.gh-runners` that `vps up <name>` hands the service to, its rollback and its doctor call (the pure half is
 * core/infra/runner.ts; contexts/machine/runners/what.yaml). GitHub is read and written through this host's `gh`: the
 * runner list, a registration or remove token per repository (captured, handed to the step on stdin, never printed, logged or stored), and the
 * deletion of a runner whose folder was retired.
 */

/** What the deployer needs of a reached server. */
export interface RunnerReach {
    readonly policy: VpsPolicy
    readonly server: ManagedServer
    readonly session: SshSession
}

/** The machine's runner settings: the catalog's defaults overridden by its settings.yaml entry. */
export const settingsOf = (policy: VpsPolicy, catalog: HostRoles, machine: Machine): RunnerSettings => runnerSettings(policy.runner, serviceSettings(catalog, machine, RUNNER_SERVICE))

const gh = async (args: readonly string[]): Promise<{ readonly ok: boolean; readonly stdout: string; readonly why: string }> => {
    const run = await captureTool("gh", args, tmpdir(), { timeoutMs: 60_000 })
    return { ok: run.exitCode === 0, stdout: run.stdout, why: headline(run.stderr) || `exit ${String(run.exitCode)}` }
}

/** GitHub's runner list of one repository. */
export const ghRunners = async (repo: string): Promise<GhRunner[]> => {
    const answer = await gh(["api", "--paginate", `repos/${repo}/actions/runners`, "--jq", GH_RUNNER_JQ])
    if (!answer.ok) throw new Refusal("VPS_RUNNER_GH", `the runners of ${repo} could not be read with gh (${answer.why}): gh must be signed in on this host with admin on the repository`)
    return readGhRunners(answer.stdout)
}

/** A registration or remove token of one repository, read at this moment; it is returned to the caller alone and never printed. */
const ghToken = async (repo: string, kind: "registration" | "remove"): Promise<string> => {
    const answer = await gh(["api", "-X", "POST", `repos/${repo}/actions/runners/${kind}-token`, "--jq", ".token"])
    const token = answer.stdout.trim()
    // The refusal names gh's stderr only: the token is on stdout and never reaches a message.
    if (!answer.ok || !/^[A-Za-z0-9_-]{16,}$/.test(token)) throw new Refusal("VPS_RUNNER_GH", `no ${kind} token for ${repo} (${answer.ok ? "gh answered no token" : answer.why}): gh must be signed in on this host with admin on the repository`)
    return token
}

const failed = (outcomes: readonly StepOutcome[]): boolean => outcomes.some((outcome) => outcome.outcome === "failed")

const run = async (reach: RunnerReach, script: string): Promise<string> => {
    const answer = await reach.session.run({ script, root: true, timeoutMs: reach.policy.ssh.commandTimeoutSeconds * 1000 })
    if (answer.exitCode !== 0) throw new Refusal("VPS_RUNNER_PROBE_UNREAD", `the read-only runner probe of ${reach.server.id} failed: ${headline(answer.stderr) || `exit ${String(answer.exitCode)}`}`)
    return answer.stdout
}

/**
 * Deploys, tops up, repairs and retires the machine's runners: the read-only probe and its refusals first (nothing changes on a refusal), then
 * the base steps, the retirement of folders the settings no longer ask for (each with its repository's remove token), each repository's runners
 * (each with its registration token), GitHub's leftovers deleted, and the prune timer.
 */
export const deployRunners = async (reach: RunnerReach, catalog: HostRoles, machine: Machine, dockerVersion: string, progress: (line: string) => void): Promise<{ readonly ok: boolean; readonly detail: string }> => {
    const { policy, server } = reach
    const settings = settingsOf(policy, catalog, machine)
    if (settings.repos.length === 0) return { ok: false, detail: `no repository is set: \`${machineSettingCall(server.id, `settings.${RUNNER_SERVICE}.repos`, "<owner>/<name>")}\`` }
    const probe = readRunnerProbe(await run(reach, runnerProbeScript(policy)))
    const reasons = hostRefusals(policy, server, probe, machine.roles, settings)
    if (reasons.length > 0) return { ok: false, detail: `refused, nothing was changed: ${reasons.join("; ")}` }
    const caps = deployCaps(policy.runner, settings, probe, machine.roles)
    // With no runner asked for (count 0) the deploy only retires what remains; the user, its image and its Docker stay.
    const wanted = settings.repos.length * settings.count > 0
    const outcomes: StepOutcome[] = wanted ? [...(await runSteps(policy, reach.session, runnerBaseSteps(policy, server, caps, dockerVersion), {}, progress))] : []
    if (failed(outcomes)) return summary(outcomes)
    const slots = runnerSlots(policy.runner, server.id, settings)
    const observation = readRunnerObservation(await run(reach, runnerObserveScript(policy)))
    for (const [url, folders] of retiredFolders(slots, observation)) {
        const repo = repoOfUrl(url)
        if (repo === undefined) {
            outcomes.push({ id: "runner-retire", outcome: "failed", detail: `${folders.join(", ")} name no repository; remove them by hand` })
            return summary(outcomes)
        }
        outcomes.push(...(await runSteps(policy, reach.session, [runnerRetireStep(policy.runner, url, folders)], { RUNNER_TOKEN: await ghToken(repo, "remove") }, progress)))
        if (failed(outcomes)) return summary(outcomes)
        await deleteLeftovers(repo, server.id, settings.repos.includes(repo) ? settings.count : 0, outcomes)
    }
    for (const repo of settings.repos) {
        if (settings.count === 0) break
        const rows = await ghRunners(repo)
        const names = slots.filter((slot) => slot.repo === repo).map((slot) => slot.name)
        outcomes.push(...(await runSteps(policy, reach.session, runnerRepoSteps(policy.runner, server.id, settings, repo, absentOnGitHub(rows, names)), { RUNNER_TOKEN: await ghToken(repo, "registration") }, progress)))
        if (failed(outcomes)) return summary(outcomes)
        await deleteLeftovers(repo, server.id, settings.count, outcomes)
    }
    if (wanted) outcomes.push(...(await runSteps(policy, reach.session, runnerFinalSteps(policy.runner), {}, progress)))
    return summary(outcomes)
}

/** Deletes the runners GitHub still lists past the count whose folders are gone (offline), each by its id. */
const deleteLeftovers = async (repo: string, id: string, count: number, outcomes: StepOutcome[]): Promise<void> => {
    for (const row of leftoverRunners(await ghRunners(repo), id, count)) {
        const answer = await gh(["api", "-X", "DELETE", `repos/${repo}/actions/runners/${String(row.id)}`])
        outcomes.push({ id: `github-delete ${row.name}`, outcome: answer.ok ? "changed" : "failed", detail: answer.ok ? "" : answer.why })
    }
}

const summary = (outcomes: readonly StepOutcome[]): { readonly ok: boolean; readonly detail: string } => ({
    ok: !failed(outcomes),
    detail: outcomes.filter((outcome) => outcome.outcome !== "unchanged").map((outcome) => `${outcome.id} ${outcome.outcome}${outcome.detail === "" ? "" : ` (${outcome.detail})`}`).join(", ") || "every step unchanged",
})

/** The doctor's real call: GitHub lists every runner of the settings online with its labels. */
export const doctorRunners = async (policy: VpsPolicy, catalog: HostRoles, machine: Machine, id: string): Promise<{ readonly ok: boolean; readonly evidence: string }> => {
    const settings = settingsOf(policy, catalog, machine)
    const slots = runnerSlots(policy.runner, id, settings)
    const lines: string[] = []
    let ok = true
    for (const repo of settings.repos) {
        const judged = judgeOnline(await ghRunners(repo), slots.filter((slot) => slot.repo === repo).map((slot) => slot.name), settings.labels)
        ok &&= allOnline(judged)
        const busy = judged.online.length
        lines.push(`${repo}: ${String(busy)}/${String(settings.count)} online${judged.offline.length === 0 ? "" : `, offline ${judged.offline.join(", ")}`}${judged.missing.length === 0 ? "" : `, missing ${judged.missing.join(", ")}`}${judged.mislabelled.length === 0 ? "" : `, without a label ${judged.mislabelled.join(", ")}`}`)
    }
    return { ok, evidence: lines.join("; ") || "no repository is set" }
}
