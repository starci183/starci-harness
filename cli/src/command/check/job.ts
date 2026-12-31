import { Refusal } from "../../shared/errors.js"
import { recordPlan } from "../../shared/heavy/index.js"
import { repositoryRoot } from "../../shared/git.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { assertPosixSh } from "../../shared/posix-sh.js"
import { affectedBy } from "../../shared/release/affected.js"
import type { Affected } from "../../shared/release/affected.js"
import { CACHED_STEPS, LOADS, readRevFiles, writeRecords } from "../../shared/release/check-cache.js"
import type { HarnessRecord } from "../../shared/release/check-cache.js"
import { CLI_DIR, findingLines, runStep } from "../../shared/release/check-steps.js"
import type { GateStep, StepRunner } from "../../shared/release/check-steps.js"
import { ESM_DIST, harnessGateSteps, openGateCache, runGateSteps } from "../../shared/release/harness-gate.js"
import type { GateCache, HarnessGate } from "../../shared/release/harness-gate.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"

/** What one job of CI judges: a package or the CLI, or, for `packages`, that every package loads from its built files. */
export interface CiJob {
    readonly node: string
    /** The steps besides its build and its specs, by the name their records have (`types`, `lint`, ...). */
    readonly steps: readonly string[]
    /** The command of the spec files it takes; `npm test` for all of them, empty for none. */
    readonly test: string
}

const ALL_SPECS = "npm test"

/** The steps of the harness gate one job takes: the build order of its node, then what it was given. Refuses CHECK_JOB_UNKNOWN for a node or a step the gate does not have. Pure. */
export const jobSteps = (plan: Pick<Affected, "packages" | "cliBuild" | "cliWaits">, scriptsOf: (dir: string) => Readonly<Record<string, string>>, job: CiJob): GateStep[] => {
    const loads = job.node === LOADS.dir
    const packages = plan.packages.filter((pkg) => loads || pkg.dir === job.node)
    const order = new Set(job.node === CLI_DIR ? plan.cliBuild : packages.flatMap((pkg) => pkg.build))
    if (order.size === 0) throw new Refusal("CHECK_JOB_UNKNOWN", `${job.node} is no node of this repository: name a folder of packages/, ${CLI_DIR}, or ${LOADS.dir} for ${LOADS.step}`)
    const every = harnessGateSteps({ packages, cliBuild: plan.cliBuild, ...(plan.cliWaits === undefined ? {} : { cliWaits: plan.cliWaits }) }, scriptsOf, [], loads ? [ESM_DIST] : [])
    const wanted = new Set([...job.steps, ...(job.test === "" ? [] : [CACHED_STEPS.test])])
    const own = every.filter((step) => (step.kind === "check" ? wanted.delete(LOADS.step) : step.dir === job.node && step.kind !== "install" && step.kind !== "build" && wanted.delete(CACHED_STEPS[step.kind])))
    if (wanted.size > 0) throw new Refusal("CHECK_JOB_UNKNOWN", `${job.node} has no step ${[...wanted].join(", ")}: a job takes declarations, types, lint, its specs or ${LOADS.step}, and a package has those its scripts name`)
    return [...every.filter((step) => (step.kind === "install" || step.kind === "build") && order.has(step.dir)), ...own]
}

/** The runner of a job that takes a part of the spec files: its test step is the command it was given. */
const runnerOf = (part: string | undefined): StepRunner => (part === undefined ? runStep : (root, step, options) => runStep(root, step, step.kind === "test" ? { ...options, part } : options))

/**
 * What a job hands on of the records it has: those of its own node, and the builds it stood on. A step that read what a build wrote names that build by its record, so it can be
 * believed on another machine only beside it: without it the release would build the package again to look at the files. Pure.
 */
export const jobRecords = (kept: readonly HarnessRecord[], node: string): HarnessRecord[] => kept.filter((record) => record.path === node || record.step === CACHED_STEPS.build)

/** Writes into `folder` the records a job hands on, and answers their files: a job that is not green hands on none, whatever its green steps kept. */
export const writeJobRecords = async (folder: string, verdict: HarnessGate["verdict"], cache: Pick<GateCache, "kept">, node: string): Promise<string[]> =>
    verdict === "green" ? writeRecords(folder, jobRecords(await cache.kept(), node)) : []

/**
 * `starci check job`: the part of the harness gate one job of CI takes (.github/workflows/ci.yml), run as the gate runs it and watched by its recorder, so a green job leaves the records of
 * what it judged, and of the builds it was judged on, which those name. A red one writes none. It believes no record of the commit it judges; `--cache-base` names the trusted commit whose records may stand.
 */
export const checkJobVerb = defineVerb({
    path: ["check", "job"],
    summary: "the part of the harness gate one job of CI takes: the build order of a package or the CLI, the steps named and its spec files or a part of them; a green job writes the records of what it judged, and of the builds it stood on, into a folder of its own",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/check-job",
    flags: {
        node: { kind: "string", positional: true, required: true, summary: "the package folder, cli, or packages for the check of all of them (esm-dist)" },
        steps: { kind: "string", summary: "the steps besides the build and the spec files, by a blank: declarations, types, lint, esm-dist" },
        test: { kind: "string", summary: "the command of the spec files this job takes, run in the package; npm test for all of them, empty for none" },
        "cache-base": { kind: "string", summary: "the trusted commit whose records may prove a step here; without it every step runs" },
        records: { kind: "string", required: true, summary: "the folder those records are written to, laid out as the repository's own" },
    },
    run: async (context, flags) => {
        assertPosixSh("check job")
        const root = await repositoryRoot(context.cwd)
        if (!isHarnessCheckout(root)) throw new Refusal("RELEASE_GATE_NOT_HARNESS", `${root} is not the harness checkout; the CI of an app is its own`)
        const plan = await affectedBy(root, "", undefined)
        const all = listPackages(root)
        const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
        const test = flags.test?.trim() ?? ""
        const job: CiJob = { node: flags.node, steps: (flags.steps ?? "").split(/\s+/u).filter((step) => step !== ""), test }
        const part = test === "" || test === ALL_SPECS ? undefined : test
        const base = flags["cache-base"]?.trim() ?? ""
        const given = base === "" ? undefined : { files: await readRevFiles(root, base), from: base.slice(0, 10) }
        const cache = await openGateCache(root, plan, false, true, plan.head, scriptsOf, undefined, undefined, given, part !== undefined)
        const gate = await runGateSteps(root, plan, jobSteps(plan, scriptsOf, job), scriptsOf, runnerOf(part), context.progress, cache, recordPlan, true)
        const files = await writeJobRecords(flags.records, gate.verdict, cache, job.node)
        const line = `job ${job.node} ${gate.verdict}: ${String(files.length)} record file(s) written`
        return { data: { ...gate, records: files, line }, message: [line, ...gate.findings.flatMap(findingLines)].join("\n"), exitCode: gate.verdict === "green" ? 0 : 1 }
    },
})
