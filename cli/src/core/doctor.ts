import { existsSync } from "node:fs"
import { join } from "node:path"
import { LOCAL_ROOT_ENV, ledgerCount, corePath, runtimeRoot, stateBase } from "../shared/state/ledger.js"
import { loadPolicy, resolveProfile } from "./config/policy.js"
import { asRefusal, Refusal } from "../shared/errors.js"
import { probeTool, runNpm } from "../shared/exec.js"
import { captureGit } from "../shared/git.js"
import { formatTable } from "../shared/output.js"
import { EVERYONE, defineVerb } from "../shared/verb.js"
import { WORK_DIR } from "./state/work.js"

interface Probe {
    readonly name: string
    readonly required: boolean
    readonly found: string | undefined
}

/** Where the harness keeps its state on this host, and how many project ledgers its registry lists. */
interface HarnessState {
    readonly runtimeRoot: string
    readonly stateBase: string
    readonly stateBaseFrom: "STARCI_LOCAL_ROOT" | "runtime root"
    readonly machine: string
    readonly ledgers: number | null
}

/** The policy profile of the working directory and why, or why it could not be read. */
type PolicyView = { readonly profile: string; readonly source: string } | { readonly error: string }

/** The Work of the working directory's repository, in its `.starcistacks`: product content, committed. */
interface WorkView {
    readonly repository: string
    readonly exists: boolean
    readonly trackedFiles: number
    readonly untrackedFiles: number
    readonly ignored: boolean
}

interface DoctorData {
    readonly tree: string
    readonly treeRoot: string | null
    readonly probes: readonly Probe[]
    readonly harness: HarnessState
    readonly policy: PolicyView
    readonly work: WorkView | null
    readonly warnings: readonly string[]
}

const NODE_MAJOR = 24

const firstLine = (text: string | undefined): string | undefined => text?.split("\n")[0]?.trim()

const lineCount = (text: string): number => text.split("\n").filter((line) => line.trim() !== "").length

const policyOf = (repository: string | undefined, treeRoot: string | undefined): PolicyView => {
    try {
        const choice = resolveProfile(loadPolicy(repository), treeRoot)
        return { profile: choice.name, source: choice.source }
    } catch (error: unknown) {
        const refusal = asRefusal(error)
        return { error: `${refusal.code}: ${refusal.message}` }
    }
}

const git = async (cwd: string, args: readonly string[]): Promise<{ readonly exitCode: number; readonly stdout: string }> =>
    captureGit(args, cwd, { timeoutMs: 15_000 }).catch(() => ({ exitCode: -1, stdout: "" }))

/** The Work folder of the repository holding `cwd`; null outside git. */
const workOf = async (cwd: string): Promise<WorkView | null> => {
    const top = await git(cwd, ["rev-parse", "--show-toplevel"])
    const repository = top.exitCode === 0 ? top.stdout.trim() : ""
    if (repository === "") return null
    const dir = join(repository, WORK_DIR)
    const work = ["concepts", "master-plan.yaml", "brand", "writing"].map((entry) => `${WORK_DIR}/${entry}`)
    const tracked = await git(repository, ["ls-files", "--", ...work])
    const untracked = await git(repository, ["ls-files", "--others", "--exclude-standard", "--", ...work])
    const ignored = await git(repository, ["check-ignore", "-q", WORK_DIR])
    return {
        repository,
        exists: existsSync(dir),
        trackedFiles: lineCount(tracked.stdout),
        untrackedFiles: lineCount(untracked.stdout),
        ignored: ignored.exitCode === 0,
    }
}

const warningsOf = (work: WorkView | null): string[] => {
    const warnings: string[] = []
    if (work?.ignored === true) warnings.push(`${work.repository}/.starcistacks is git-ignored, but it is product content (the stacks, concepts, Master Plan, brand) and is committed`)
    return warnings
}

const workLine = (work: WorkView | null): string => {
    if (work === null) return "work: not in a git repository"
    if (!work.exists) return `work: ${work.repository} has no .starcistacks`
    return `work: ${work.repository}/.starcistacks, ${String(work.trackedFiles)} tracked Work file(s), ${String(work.untrackedFiles)} untracked${work.ignored ? ", git-ignored" : ""}`
}

/**
 * `starci doctor`: the host tools a verb may need, the StarCi tree of the folder and its
 * policy profile, where the harness keeps its state (runtime root, state base, how many ledgers the host store lists), and
 * whether the repository's `.starcistacks` is committed Work, warning about an old-layout runtime.sqlite left inside it.
 */
export const doctorVerb = defineVerb({
    path: ["doctor"],
    summary: "check Node, git, npm, and gh on this host; report the tree, its policy profile, the harness state base and ledgers, and the repository's .starcistacks Work",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/doctor",
    flags: {},
    run: async (context) => {
        const nodeMajor = Number(process.versions.node.split(".")[0])
        const probes: Probe[] = [
            { name: "node", required: true, found: nodeMajor >= NODE_MAJOR ? process.versions.node : undefined },
            { name: "git", required: true, found: firstLine(await probeTool("git", ["--version"], context.cwd)) },
            { name: "npm", required: true, found: firstLine(await runNpm(["--version"], context.cwd).then((output) => output.stdout, () => undefined)) },
            { name: "gh", required: false, found: firstLine(await probeTool("gh", ["--version"], context.cwd)) },
        ]
        const missing = probes.filter((probe) => probe.required && probe.found === undefined)
        if (missing.length > 0) {
            const names = missing.map((probe) => (probe.name === "node" ? `node (>= ${String(NODE_MAJOR)}, found ${process.versions.node})` : probe.name))
            throw new Refusal("DOCTOR_TOOL_MISSING", `missing or too old: ${names.join(", ")}`)
        }
        const local = process.env[LOCAL_ROOT_ENV]
        const harness: HarnessState = {
            runtimeRoot: runtimeRoot(),
            stateBase: stateBase(),
            stateBaseFrom: local === undefined || local === "" ? "runtime root" : "STARCI_LOCAL_ROOT",
            machine: corePath(),
            ledgers: ledgerCount() ?? null,
        }
        const work = await workOf(context.cwd)
        const policy = policyOf(work?.repository, context.treeRoot)
        const warnings = warningsOf(work)
        const data: DoctorData = { tree: context.tree, treeRoot: context.treeRoot ?? null, probes, harness, policy, work, warnings }
        const table = formatTable(probes.map((probe) => [probe.name, probe.found ?? (probe.required ? "MISSING" : "absent"), probe.required ? "required" : "optional"]))
        const treeNote = context.treeRoot === undefined ? "" : ` (${context.treeRoot})`
        const ledgerNote = harness.ledgers === null ? `none yet (no ${harness.machine})` : `${String(harness.ledgers)} in ${harness.machine}`
        const lines = [
            `tree: ${context.tree}${treeNote}`,
            "error" in policy ? `policy: unreadable (${policy.error})` : `policy: profile ${policy.profile} (${policy.source})`,
            table,
            `runtime root: ${harness.runtimeRoot}`,
            `state base: ${harness.stateBase} (from ${harness.stateBaseFrom})`,
            `ledgers: ${ledgerNote}`,
            workLine(work),
            ...warnings.map((warning) => `warning: ${warning}`),
        ]
        return { data, message: lines.join("\n") }
    },
})
