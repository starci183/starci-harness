import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { gitOutcome, repositoryRoot } from "../../shared/git.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbContext } from "../../shared/verb.js"
import { backMergeSettled } from "./back-merge.js"
import type { BackMerge, BackMergeGit } from "./back-merge.js"
import { findingLines } from "../../shared/release/check-steps.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { pushJudged } from "./push.js"
import { owedAt, settledTrailer } from "../../shared/lane/owed-check.js"

/**
 * The harness's release train (contexts/harness/publish/workflows.yaml): `.github/workflows/promote.yml` runs it when a dispatched `ci`
 * run of dev succeeds, in a checkout of that run's commit. The train is the one the coordinator ran by hand, every gate kept: the dev tip CI found
 * green, `starci check --release --ci-run` on it (that run's records stand, so nothing it judged runs again), the check cache records committed as the release record, then the push gate's judgements (clean,
 * fast-forward, no secret, the publish plan CI judges: RELEASE_VERSION_NOT_BUMPED, RELEASE_DEPENDENCY_SKEW, RELEASE_PIN_UNPUBLISHED, the anchors) and the push
 * of main, never forced. The push of main starts main's ci, whose green run publish.yml publishes; publish.yml's back-merge job then brings main back into dev.
 */

/** What a person runs to prepare main: the one full check of dev, whose green run starts the train (promote.yml). */
export const PREPARE_MAIN = "gh workflow run ci.yml --ref dev -R starci183/starci-harness"

/** Where a train stopped: dev moved past the green commit, main held commits dev lacked (brought back first), nothing to release, or main pushed. */
export type PromoteState = "moved" | "back-merged" | "even" | "would-promote" | "promoted"

/** What one train found and did. */
export interface Promote {
    readonly state: PromoteState
    readonly dev: string
    readonly main: string
    /** The commit pushed to main: the dev tip, or the release record on it. */
    readonly pushed?: string
    readonly lines: readonly string[]
}

/** The seams of a train, real by default; a spec hands in its own. */
export interface PromoteDeps {
    readonly git: BackMergeGit
    /** `starci check --release` on the checkout, with the ci run that judged its commit when there is one: green or red, and its report. */
    readonly check: (root: string, run: string | undefined) => Promise<{ readonly green: boolean; readonly message: string }>
    readonly backMerge: (root: string, remote: string) => Promise<BackMerge>
    /** The push gate's judgements and the push of HEAD to `<remote>/main`. */
    readonly push: (root: string, remote: string) => Promise<{ readonly message: string }>
}

/** Paths that are no release of their own: a dev ahead of main only by the check cache records (a back-merge of a release record) has nothing to release. */
const RECORDS = ".cache"

/** The message of the release record commit. Pure. */
export const releaseRecordMessage = (sha: string): string => `check: release record for ${sha.slice(0, 9)}`

/**
 * Runs one train in the checkout at `root`. Refuses RELEASE_PROMOTE_NOT_AT_DEV when HEAD is not origin/dev's tip (the check judges HEAD) and
 * RELEASE_PROMOTE_RED when the release check is red: nothing is committed or pushed then. `sha` is the commit dev's green ci run tested: a dev that moved
 * past it releases nothing: main is prepared again. `run` is that run, whose records the check takes.
 */
export const promote = async (given: { readonly root: string; readonly remote?: string | undefined; readonly sha?: string | undefined; readonly run?: string | undefined; readonly execute: boolean; readonly say?: (line: string) => void }, deps: PromoteDeps): Promise<Promote> => {
    const { root, execute } = given
    const remote = given.remote ?? "origin"
    const say = given.say ?? (() => undefined)
    const fetched = await deps.git(root, ["fetch", "--quiet", remote, "main", "dev"])
    if (!fetched.ok) throw new Refusal("RELEASE_PROMOTE_FETCH", `git fetch ${remote} main dev: ${fetched.err}`)
    const dev = (await deps.git(root, ["rev-parse", `${remote}/dev`])).out
    const main = (await deps.git(root, ["rev-parse", `${remote}/main`])).out
    if (dev === "" || main === "") throw new Refusal("RELEASE_PROMOTE_NO_BRANCH", `${remote} needs both main and dev (main ${main || "missing"}, dev ${dev || "missing"})`)
    if (given.sha !== undefined && given.sha !== dev) return { state: "moved", dev, main, lines: [`dev moved past ${given.sha.slice(0, 9)} (now ${dev.slice(0, 9)}): prepare main again for the newer tip (${PREPARE_MAIN})`] }
    const head = (await deps.git(root, ["rev-parse", "HEAD"])).out
    if (head !== dev) throw new Refusal("RELEASE_PROMOTE_NOT_AT_DEV", `HEAD ${head.slice(0, 9)} is not ${remote}/dev ${dev.slice(0, 9)}: check out dev's tip, detached, in a clean checkout of its own (the release check judges HEAD)`)
    if (!(await deps.git(root, ["merge-base", "--is-ancestor", main, dev])).ok) {
        if (!execute) return { state: "back-merged", dev, main, lines: [`main ${main.slice(0, 9)} holds commits dev lacks: it would be brought back into dev first (dry run; add --execute)`] }
        const merged = await deps.backMerge(root, remote)
        return { state: "back-merged", dev, main, lines: [`main ${main.slice(0, 9)} held commits dev lacked: brought back into dev (${merged.kind}${merged.pushed === undefined ? "" : ` ${merged.pushed.slice(0, 9)}`}); prepare main again for that dev (${PREPARE_MAIN})`] }
    }
    if ((await deps.git(root, ["diff", "--quiet", main, dev, "--", ".", `:(exclude)${RECORDS}`])).ok) return { state: "even", dev, main, lines: [`dev ${dev.slice(0, 9)} holds nothing main ${main.slice(0, 9)} lacks beyond check records: nothing to release`] }
    const commits = (await deps.git(root, ["rev-list", "--count", `${main}..${dev}`])).out
    if (!execute) return { state: "would-promote", dev, main, lines: [`would release ${commits} commit(s) of dev ${dev.slice(0, 9)}: starci check --release, its release record, then the push of main (dry run; add --execute)`] }
    say(`releasing ${commits} commit(s) of dev ${dev.slice(0, 9)} over main ${main.slice(0, 9)}: starci check --release`)
    const checked = await deps.check(root, given.run)
    if (!checked.green) throw new Refusal("RELEASE_PROMOTE_RED", `starci check --release is red on dev ${dev.slice(0, 9)}: nothing was pushed; fix it in a lane on dev, then prepare main again (${PREPARE_MAIN})\n${checked.message}`)
    const added = await deps.git(root, ["add", "--all", "--", RECORDS])
    if (!added.ok) throw new Refusal("RELEASE_PROMOTE_RECORD", `git add ${RECORDS}: ${added.err}`)
    const staged = !(await deps.git(root, ["diff", "--cached", "--quiet"])).ok
    // The release check judged the whole of this tree: green, it is the full check a landing may still owe, and the commit main moves to says so.
    const owed = await owedAt(root, dev, deps.git)
    const tree = owed.length === 0 ? "" : (await deps.git(root, ["write-tree"])).out
    if (staged || owed.length > 0) {
        const message = [releaseRecordMessage(dev), ...(owed.length === 0 ? [] : ["", settledTrailer(tree)])].join("\n")
        const committed = await deps.git(root, ["-c", "commit.gpgsign=false", "commit", "--quiet", ...(staged ? [] : ["--allow-empty"]), "-m", message])
        if (!committed.ok) throw new Refusal("RELEASE_PROMOTE_RECORD", `git commit (the release record): ${committed.err}`)
    }
    const pushed = await deps.push(root, remote)
    const tip = (await deps.git(root, ["rev-parse", "HEAD"])).out
    return { state: "promoted", dev, main, pushed: tip, lines: [checked.message.split("\n").filter((line) => line.includes(" gate ")).join("\n"), staged || owed.length > 0 ? `release record ${tip.slice(0, 9)} committed on dev ${dev.slice(0, 9)}` : "no record to commit", pushed.message].filter((line) => line !== "") }
}

/** What the train reads of the answer of `starci check --release`: its last word and what was red. */
const checkAnswer = z.object({ line: z.string(), findings: z.array(z.object({ code: z.string(), path: z.string(), message: z.string() })) })

/** The real seams: git, `starci check --release` as a step, the back-merge verb's core and the push gate. */
export const realPromoteDeps = (context: VerbContext): PromoteDeps => ({
    git: gitOutcome,
    check: async (root, given) => {
        const run = await context.call({ id: "check", command: "check", args: ["--release", ...(given === undefined ? [] : ["--ci-run", given])], cwd: root })()
        const answer = checkAnswer.safeParse(run.output)
        const message = answer.success ? [answer.data.line, ...answer.data.findings.flatMap(findingLines)].join("\n") : `starci check --release ${run.state}: ${run.reason ?? "it gave no report"}`
        return { green: run.state === "passed" && answer.success, message }
    },
    backMerge: (root, remote) => backMergeSettled({ root, remote, execute: true, say: context.progress }),
    push: (root, remote) => pushJudged(root, remote, "main", false),
})

/**
 * `starci release promote`: the release train of the harness, run by `.github/workflows/promote.yml` after a green dispatched ci run of dev
 * (contexts/harness/publish/workflows.yaml). Dry until --execute.
 */
export const releasePromoteVerb = defineVerb({
    path: ["release", "promote"],
    summary: "the harness release train (promote.yml runs it after a green dispatched ci of dev): dev's green tip checked with starci check --release over the records of that run, the records committed as the release record and main fast-forwarded to it by the push gate's judgements; a main dev lacks is brought back into dev first; dry until --execute",
    effect: "remote",
    roles: ["owner", "release", "coordinator", "lead", "debug"],
    schema: "starci/release-promote",
    flags: {
        remote: { kind: "string", summary: "the remote holding main and dev (default origin)" },
        sha: { kind: "string", summary: "the dev commit the green ci run tested; a dev that moved past it releases nothing (its newer run does)" },
        "ci-run": { kind: "string", summary: "the id of the green dispatched ci run of dev that tested this commit: its records are taken and what it judged is not judged again (without it everything no committed record proves runs here)" },
        execute: { kind: "boolean", summary: "check, commit the release record and push main (default: say what the train would do)" },
    },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        if (!isHarnessCheckout(root)) throw new Refusal("RELEASE_PROMOTE_NOT_HARNESS", `${root} is not the harness checkout; an app releases with starci app release push`)
        const data = await promote({ root, remote: flags.remote, sha: flags.sha, run: flags["ci-run"], execute: flags.execute, say: context.progress }, realPromoteDeps(context))
        return { data, message: data.lines.join("\n") }
    },
})
