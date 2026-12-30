import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { recordPlan } from "../../shared/heavy/index.js"
import { Refusal } from "../../shared/errors.js"
import { captureGit, refExists, repositoryRoot } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { assertPosixSh } from "../../shared/posix-sh.js"
import { affectedBy } from "../../shared/release/affected.js"
import { grammarProofNoticesIn } from "../../shared/release/grammar-proof.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { verdictOf } from "../../shared/release/check-cache.js"
import { findingLines, runStep } from "../../shared/release/check-steps.js"
import { CI_WORKFLOW, ciLightGates, ESM_DIST, openGateCache, runHarnessGate } from "../../shared/release/harness-gate.js"
import type { HarnessGate, LightGate } from "../../shared/release/harness-gate.js"
import { githubSource, judgedRecords } from "../../shared/release/judged-run.js"
import { OWN_VERSION_NOTE } from "./pins.js"

/**
 * The light gates as a gate runs them. The run that proves the cache (`--fresh --verdict`, cache-verify.yml) judges records, so there `check pins` writes a CLI that trails
 * this repository's own versions as a note: it would be green or red by what npm serves at that minute. Every other gate keeps it as CI lists it. Pure.
 */
export const verifyLightGates = (light: readonly LightGate[], proving: boolean): LightGate[] =>
    light.map((gate) => (proving && gate.join(" ") === "check pins" ? [...gate, `--${OWN_VERSION_NOTE}`] : gate))

/** Where HEAD forks from origin/dev (the branch it lands on), else from origin/main: what the Grammar notices measure the lane's files from. */
const forkPoint = async (root: string): Promise<string | undefined> => {
    for (const trunk of ["origin/dev", "origin/main"]) {
        if (!(await refExists(root, trunk))) continue
        const fork = await captureGit(["merge-base", "HEAD", trunk], root)
        if (fork.exitCode === 0 && fork.stdout.trim() !== "") return fork.stdout.trim()
    }
    return undefined
}

/** The files the lane changed since it forked; none when no trunk is known. */
const changedSinceFork = async (root: string): Promise<string[]> => {
    const fork = await forkPoint(root)
    if (fork === undefined) return []
    const diff = await captureGit(["diff", "--name-only", "--no-renames", fork, "HEAD"], root)
    return diff.stdout.split("\n").filter((line) => line !== "")
}

/** The records of the green ci run that judged HEAD. That run read the commit, so a work tree that differs from it is refused. */
const recordsOf = async (root: string, head: string, run: string): Promise<ReadonlyMap<string, string>> => {
    const status = await captureGit(["status", "--porcelain=v1"], root)
    if (status.exitCode !== 0 || status.stdout.trim() !== "") throw new Refusal("HARNESS_GATE_NOT_CLEAN", `${root} holds changes no commit has, and run ${run} judged ${head.slice(0, 9)} as committed: run the check in a clean checkout of it`)
    return judgedRecords(githubSource(root), head, run)
}

/** Flags of the two-level check, kept only so that each is refused with what to run instead. */
const GONE = ["base", "level"] as const

/**
 * `starci check [--release]`: the harness's own check (contexts/lane/branch/harness-branches.yaml), one level everywhere: the gate a lane lands
 * with and the gate of the train's dev -> main merge are the same steps. `--release` changes only which committed records are trusted; `--ci-run` brings those of the ci run that
 * judged this commit (judged-run.ts), whose jobs were the light gates too.
 */
export const checkVerb = defineVerb({
    path: ["check"],
    summary: "the harness's own check, one level: CI's light gates, then every package and the CLI with lint and tests, then check esm-dist; a step a committed record proves is reused",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/release-gate",
    flags: {
        release: { kind: "boolean", summary: "the train's dev -> main merge: the committed records are trusted only as the nightly verify allows" },
        "ci-run": { kind: "string", summary: "with --release: the id of the green dispatched ci run of dev that judged this very commit; its light gates are not run again and the records its jobs wrote stand beside the committed ones, so what runs here is what that run left unproven" },
        verdict: { kind: "string", summary: "write the gate's verdict (starci/check-verdict: the sha, the forged records it found, the cached steps that did not verify) to this file; the nightly cache-verify.yml uploads it so the release check can trust the records of every step a red run did verify" },
        fresh: { kind: "boolean", summary: "ignore the harness check cache (.cache/check): run every step, rewrite the records, and report a committed record the run contradicts as HARNESS_CHECK_CACHE_FORGED (the nightly verify runs --release --fresh)" },
        base: { kind: "string", summary: "gone: starci check judges the whole tree" },
        level: { kind: "string", summary: "gone: starci check has one level" },
    },
    demands: (given) => {
        const gone = GONE.find((flag) => given[flag] !== undefined)
        if (given["ci-run"] !== undefined && (given.release !== true || given.fresh === true)) return "--ci-run names the run whose records a release check takes: use it with --release and without --fresh"
        return gone === undefined ? undefined : `--${gone} is gone: starci check has one level and judges the whole tree. Run \`starci check\`, or \`starci check --fresh\` to run every step again.`
    },
    run: async (context, flags) => {
        assertPosixSh("check")
        const root = await repositoryRoot(context.cwd)
        if (!isHarnessCheckout(root)) throw new Refusal("RELEASE_GATE_NOT_HARNESS", `${root} is not the harness checkout (cli/, and hfs.json of kind runtime); an app checks with starci app check [--release]`)
        const plan = await affectedBy(root, "", undefined)
        const all = listPackages(root)
        const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
        const run = flags["ci-run"]
        const given = run === undefined ? undefined : { files: await recordsOf(root, plan.head, run), from: `ci run ${run}` }
        // The jobs of that run were these very gates over this commit.
        const light = given === undefined ? verifyLightGates(ciLightGates(readFileSync(join(root, CI_WORKFLOW), "utf8")), flags.fresh && flags.verdict !== undefined) : []
        const cache = await openGateCache(root, plan, flags.release, flags.fresh, plan.head, scriptsOf, undefined, undefined, given)
        const gate = await runHarnessGate(root, plan, scriptsOf, light, runStep, context.progress, cache, recordPlan, flags.fresh, [ESM_DIST])
        const written = await cache.record()
        const findings = [...gate.findings, ...cache.forged, ...written.contradicted]
        const verdict = findings.length === 0 ? "green" : "red"
        const ran = gate.steps.filter((step) => step.ok === true || step.ok === false).length
        const reusedCount = gate.steps.filter((step) => step.ok === "reused").length
        // A Grammar component changed without its story or its contract and context (contexts/update/grammar/prove-and-review.yaml): a notice for the review, never red.
        const notices = flags.release ? [] : grammarProofNoticesIn(root, await changedSinceFork(root))
        const skipped = gate.steps.filter((step) => step.ok === "skipped").length
        const line = `gate ${verdict}: ${String(ran)} step(s) ran, ${String(reusedCount)} reused, ${String(skipped)} skipped behind a red build or light gate`
        const lines = [
            ...gate.summary,
            `cache: ${cache.line}; ${String(reusedCount)} step(s) reused, ${String(written.files.length)} record file(s) written`,
            line,
            ...findings.flatMap((finding) => findingLines(finding)),
            ...notices.map((notice) => `notice ${notice}`),
        ]
        if (flags.verdict !== undefined) writeFileSync(flags.verdict, `${JSON.stringify(verdictOf(gate.steps, cache.forged.length + written.contradicted.length, plan.head), null, 2)}\n`)
        const data: HarnessGate & { readonly cache: { readonly line: string; readonly written: readonly string[] }; readonly notices: readonly string[]; readonly line: string } = { ...gate, findings, verdict, line, cache: { line: cache.line, written: written.files }, notices }
        return { data, message: lines.join("\n"), exitCode: verdict === "green" ? 0 : 1 }
    },
})
