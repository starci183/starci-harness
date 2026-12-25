import { spawnSync } from "node:child_process"
import { CHECK_CACHE_DIR, captureGitSync } from "../../shared/git.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import type { FlagSpec, VerbContext, VerbResult } from "../../shared/verb.js"
import { appRootOf } from "../../shared/heavy/memory-plan.js"
import { levelOfTarget, pushTargetOfArgs } from "./fast-check.js"
import type { CheckLevel } from "./fast-check.js"
import { integrationRefs } from "../../shared/packages/dev-local.js"
import { assertLaneFastForward } from "../../shared/lane/lane-fast-forward.js"

/** The committed cache folder of an app. */
/** The committed check cache folder, without its trailing slash (shared/git.ts CHECK_CACHE_DIR owns the path). */
const CACHE_DIR = CHECK_CACHE_DIR.replace(/[/]$/, "")
/** The check runs a push may take to settle the cache: the run that writes it, the run that proves it (a record can move once the cache commit changes HEAD), one spare. */
const MAX_RUNS = 3

/** The finding the pre-push hook's full gate raises when the commit lacks the cache records its run wrote (hfs cache/freshness.mts). */
export const UNWARMED_CODE = "HFS_CHECK_CACHE_UNWARMED"

/** The check a push of main, a release tag or another branch runs before it pushes: the FULL level, every gate. */
export const FULL_CHECK_ARGS: readonly string[] = ["app", "check", "--env", "prod", "--level", "full", "--json"]

/** A tool run as the verb sees it: exit code and the text it printed (empty when it streamed to the terminal). */
export interface PushRun {
    readonly exitCode: number
    readonly stdout: string
}

/** What the verb touches, so a spec drives it without a repository: git, the check, and the push. */
export interface PushPorts {
    readonly git: (args: readonly string[]) => PushRun
    /** `app check --env prod --level full --json` of the app: exit code and its json report. */
    readonly check: () => PushRun
    /** `git push <args>`: its exit code and what git and its hook printed (also said as it ran). */
    readonly push: (args: readonly string[]) => PushRun
    readonly say: (line: string) => void
}

/** The most of a refused push's output its outcome carries. */
const OUTPUT_TAIL = 65_536

/** What a refused push printed, as its outcome carries it. */
const printed = (run: PushRun): Pick<PushOutcome, "output"> => ({ output: run.stdout.trim().slice(-OUTPUT_TAIL) })

/** What one `app push` did. */
export interface PushOutcome {
    readonly pushed: boolean
    readonly exitCode: number
    /** The cache commits it made, oldest first (each a sha). */
    readonly commits: readonly string[]
    readonly runs: number
    readonly refusal?: string
    /** What git and the hook printed of a push that was refused (its end), for a caller that reads only the envelope: the progress lines are silent there. */
    readonly output?: string
}

interface Finding {
    readonly code?: unknown
    readonly level?: unknown
    readonly report?: unknown
    readonly path?: unknown
    readonly message?: unknown
}

/** The blocking findings of a check's json report (an error outside a report profile), whatever shape the envelope wraps them in. */
const blocking = (stdout: string): Finding[] | null => {
    try {
        const found: Finding[] = []
        const walk = (value: unknown, depth: number): void => {
            if (depth > 6 || typeof value !== "object" || value === null) return
            if (Array.isArray(value)) { for (const item of value) walk(item, depth + 1); return }
            const record = value as Record<string, unknown>
            if (Array.isArray(record.findings)) found.push(...(record.findings as Finding[]))
            else for (const inner of Object.values(record)) walk(inner, depth + 1)
        }
        walk(JSON.parse(stdout) as unknown, 0)
        return found.filter((finding) => finding.level === "error" && finding.report !== true)
    } catch {
        return null
    }
}

/**
 * What git itself said when it rejected a push (a `! [rejected] ... (non-fast-forward)` line, `error: failed to push some refs`, its `hint:` lines), or undefined
 * when the output holds no rejection. A push git rejects is never an unwarmed cache: the verb surfaces git's own words and runs nothing more.
 */
export const gitRejection = (output: string): string | undefined => {
    const lines = output.split(/\r?\n/u).map((line) => line.trim())
    if (!lines.some((line) => /^!\s+\[(?:remote )?rejected\]/u.test(line))) return undefined
    const said = lines.filter((line) => /rejected|failed to push|^hint:/u.test(line)).join(" | ")
    return `git rejected the push, nothing was warmed or pushed: ${said.slice(0, 700)}`
}

/**
 * The path of one porcelain line. The git port trims the whole stdout, so the first line may have lost its leading space (" M path"
 * arrives as "M path"): the status code is read as its non-blank run, never as three fixed columns, which ate the dot of ".starcistacks".
 */
export const porcelainPath = (line: string): string => (/^ ?\S{1,2} +(.*)$/.exec(line.trimEnd())?.[1] ?? "").trim()

/**
 * Whether the push sends the commit checked out: no refspec, or every refspec's source is `HEAD` or the current branch. Only then does a cache commit made on HEAD
 * ride with the push; a push of another commit (the landing's squash, `<sha>:refs/heads/dev`) cannot carry it.
 */
export const pushesHead = (args: readonly string[], current: string | undefined): boolean => {
    const specs = args.filter((arg) => !arg.startsWith("-")).slice(1)
    return specs.every((spec) => {
        const source = (spec.includes(":") ? spec.slice(0, spec.indexOf(":")) : spec).replace(/^\+/u, "")
        return source === "HEAD" || (current !== undefined && (source === current || source === `refs/heads/${current}`))
    })
}

/** The paths git lists as changed or untracked outside the cache folder. */
const dirtyOutsideCache = (ports: PushPorts): string[] =>
    ports.git(["status", "--porcelain", "--untracked-files=all"]).stdout.split("\n").map(porcelainPath).filter((line) => line !== "" && !line.startsWith(`${CACHE_DIR}/`))

/** The cache paths git does not hold as committed. */
const dirtyCache = (ports: PushPorts): string[] =>
    ports.git(["status", "--porcelain", "--untracked-files=all", "--", CACHE_DIR]).stdout.split("\n").map(porcelainPath).filter((line) => line !== "")

/**
 * The warm round itself, with no push: `app check --env prod --level full` on the committed tree, the records it wrote committed as their own commit
 * (pushed into `commits`), repeated until a run writes nothing (MAX_RUNS at most). A red check or a failed commit is the refusal; nothing is pushed.
 */
const warmCache = (ports: PushPorts, commits: string[]): { readonly runs: number; readonly exitCode: number; readonly refusal?: string } => {
    for (let runs = 1; runs <= MAX_RUNS; runs += 1) {
        ports.say(`app push: check run ${String(runs)} (app check --env prod --level full)`)
        const run = ports.check()
        const findings = blocking(run.stdout)
        if (findings === null || findings.length > 0 || run.exitCode !== 0) {
            const listed = (findings ?? []).slice(0, 5).map((finding) => `${String(finding.code)} ${typeof finding.path === "string" ? finding.path : ""}`.trim())
            const refusal = `the check is red (${listed.join("; ") || `exit ${String(run.exitCode)}, no readable report`}): fix them, then push; nothing was committed or pushed`
            ports.say(`app push: ${refusal}`)
            return { exitCode: 1, runs, refusal }
        }
        const changed = dirtyCache(ports)
        if (changed.length === 0) return { exitCode: 0, runs }
        const head = ports.git(["rev-parse", "--short", "HEAD"]).stdout.trim()
        const added = ports.git(["add", "-A", "--", CACHE_DIR])
        const made = added.exitCode === 0 ? ports.git(["commit", "-m", `chore(cache): warm the check cache for ${head}`, "-m", `The records a real run of app check --env prod writes on ${head} (${String(changed.length)} file(s)); pushed with it so CI reuses them.`]) : added
        if (made.exitCode !== 0) {
            const refusal = `the cache commit failed (exit ${String(made.exitCode)}): ${made.stdout.trim().split("\n").slice(-3).join(" ")}`
            ports.say(`app push: ${refusal}`)
            return { exitCode: 1, runs, refusal }
        }
        commits.push(ports.git(["rev-parse", "--short", "HEAD"]).stdout.trim())
        ports.say(`app push: committed ${String(changed.length)} cache file(s) as ${commits.at(-1) ?? ""}`)
    }
    const refusal = `the cache is still not settled after ${String(MAX_RUNS)} runs: run starci app check --env prod --fresh, commit ${CACHE_DIR} and push`
    ports.say(`app push: ${refusal}`)
    return { exitCode: 1, runs: MAX_RUNS, refusal }
}

/**
 * One round for a push that carries a warm cache. The pre-push hook refuses a push whose cache a real run on its tree changes
 * (its run alone makes HFS_CHECK_CACHE_UNWARMED an error), and it cannot add a commit to a push already under way. So the verb does the
 * run first: `app check --env prod` on the committed tree, where the unwarmed cache is info and the run is green on its own findings;
 * the records it wrote are committed as their own commit (never an amend, the commit hook runs), the run is repeated until it writes
 * nothing, and then `git push` runs, whose hook finds a warm cache and passes. A tree with uncommitted work outside the cache is
 * refused: the records would describe files the push does not carry. Any blocking finding stops the verb before the push, as the hook would.
 */
export const warmAndPush = (ports: PushPorts, pushArgs: readonly string[], level: CheckLevel = "full", current?: string): PushOutcome => {
    const commits: string[] = []
    const dirty = dirtyOutsideCache(ports)
    if (dirty.length > 0) {
        const refusal = `HFS_PUSH_DIRTY_TREE: ${String(dirty.length)} path(s) are not committed outside ${CACHE_DIR} (${dirty.slice(0, 3).join(", ")}${dirty.length > 3 ? ", ..." : ""}): commit or stash them first; the cache records describe the tree that is pushed`
        ports.say(refusal)
        return { pushed: false, exitCode: 2, commits, runs: 0, refusal }
    }
    // A lane push git would reject as non-fast-forward never reaches a check: refused up front, with the way to fix it (LANE_PUSH_NOT_FAST_FORWARD).
    assertLaneFastForward(ports.git, pushArgs, current)
    // A landing on dev (every ref dev or a lane branch): the pre-push hook runs the fast level ONCE (app check --level dev), which needs no warm cache, so the verb tries the push with no check of its own.
    // When the hook instead ran its full gate (a pinned hook, a push it judged as main) and refused the commit for lacking the records that run wrote, the push is no landing the fast level can
    // settle: the records are in the tree now, so the verb falls into the same round a full push takes (check, commit the records, push) and the lane's commit carries them. Only a push of HEAD can
    // carry that commit; any other source (the landing's squash) is refused as it was.
    if (level === "dev") {
        ports.say("app push: a landing on dev: the pre-push hook runs app check --level dev once; no warm-up run, the full gate runs at the main cut")
        const first = ports.push(pushArgs)
        if (first.exitCode === 0) return { pushed: true, exitCode: 0, commits, runs: 0 }
        const rejected = gitRejection(first.stdout)
        if (rejected !== undefined) {
            ports.say(`app push: ${rejected}`)
            return { pushed: false, exitCode: first.exitCode, commits, runs: 0, refusal: rejected, ...printed(first) }
        }
        if (!first.stdout.includes(UNWARMED_CODE)) return { pushed: false, exitCode: first.exitCode, commits, runs: 0, ...printed(first) }
        if (!pushesHead(pushArgs, current)) {
            const refusal = `the pre-push hook refused the cache as unwarmed (${UNWARMED_CODE}) and the push does not send the checked-out commit, so a cache commit cannot ride with it: push from the lane (lane gate --push), then land`
            ports.say(`app push: ${refusal}`)
            return { pushed: false, exitCode: first.exitCode, commits, runs: 0, refusal }
        }
        ports.say(`app push: the hook ran its full gate and refused the push (${UNWARMED_CODE}); running the warm round: check, commit the cache records, push`)
    }
    const warm = warmCache(ports, commits)
    if (warm.refusal !== undefined) return { pushed: false, exitCode: warm.exitCode, commits, runs: warm.runs, refusal: warm.refusal }
    ports.say(commits.length === 0 ? "app push: the committed cache is warm; pushing" : `app push: ${String(commits.length)} cache commit(s) made; pushing`)
    const pushed = ports.push(pushArgs)
    if (pushed.exitCode === 0) return { pushed: true, exitCode: 0, commits, runs: warm.runs }
    const rejected = gitRejection(pushed.stdout)
    return { pushed: false, exitCode: pushed.exitCode, commits, runs: warm.runs, ...printed(pushed), ...(rejected === undefined ? {} : { refusal: rejected }) }
}

/** What the release's warm step touches beyond a push: the repository's dev lock, held around the push of the cache commit to dev. */
export interface ReleaseWarmPorts extends PushPorts {
    readonly underDevLock: <T>(work: () => T) => Promise<T>
}

/** What the release's warm step did: the cache commits it landed on dev (oldest first) and the line that says so. */
export interface ReleaseWarm {
    readonly landed: readonly string[]
    readonly line: string
}

/** The ref of dev the release compares HEAD with, read after a fetch. */
const DEV_REF = "refs/remotes/origin/dev"

const devTip = (ports: PushPorts): string => {
    const fetched = ports.git(["fetch", "--quiet", "origin", "dev"])
    if (fetched.exitCode !== 0) throw new Refusal("RELEASE_CACHE_WARM", `git fetch origin dev failed (exit ${String(fetched.exitCode)}): ${fetched.stdout.trim().split("\n").slice(-2).join(" ")}; nothing was committed or pushed`)
    return ports.git(["rev-parse", "--verify", "--quiet", DEV_REF]).stdout.trim()
}

/**
 * The release's warm step, run by an executed `app check --release` before its rows (contexts/release/train/rows.yaml): the cut judges the warm
 * committed cache its commit carries, and the cache records a run writes are committed with the code it judged and land on dev, since main moves only to a
 * commit on dev (contexts/lane/branch/app-branches.yaml). When HEAD is dev's tip, the warm round of `app push` runs (check, commit the records it wrote,
 * again until nothing changes); a cache commit it made is pushed to dev under the dev lock, so the release is cut from that one commit, which is on dev, and its
 * rows write nothing. A warm cache commits and pushes nothing. HEAD off dev's tip is not warmed (a cache commit on it could not land on dev): the check judges the
 * cache as committed. Refuses RELEASE_CACHE_WARM, with nothing pushed, when the tree holds work outside the cache, the check is red, or dev moved while it ran.
 */
export const warmReleaseCut = async (ports: ReleaseWarmPorts): Promise<ReleaseWarm> => {
    const head = ports.git(["rev-parse", "HEAD"]).stdout.trim()
    const tip = devTip(ports)
    if (head !== tip) {
        const line = `release: HEAD ${head.slice(0, 10)} is not dev's tip ${tip.slice(0, 10) || "(none)"}: no cache commit can land on dev for it, so the check judges the cache as committed`
        ports.say(line)
        return { landed: [], line }
    }
    const dirty = dirtyOutsideCache(ports)
    if (dirty.length > 0) throw new Refusal("RELEASE_CACHE_WARM", `${String(dirty.length)} path(s) are not committed outside ${CACHE_DIR} (${dirty.slice(0, 3).join(", ")}${dirty.length > 3 ? ", ..." : ""}): the release judges a clean HEAD; nothing was committed or pushed`)
    const commits: string[] = []
    const warm = warmCache(ports, commits)
    if (warm.refusal !== undefined) throw new Refusal("RELEASE_CACHE_WARM", `${warm.refusal}${commits.length > 0 ? ` (cache commit(s) ${commits.join(", ")} stay in this checkout only)` : ""}`)
    if (commits.length === 0) {
        const line = `release: the committed cache of dev's tip ${head.slice(0, 10)} is warm; nothing to land on dev`
        ports.say(line)
        return { landed: [], line }
    }
    const pushed = await ports.underDevLock(() => {
        const now = devTip(ports)
        if (now !== tip) return { exitCode: 1, stdout: `dev moved from ${tip.slice(0, 10)} to ${now.slice(0, 10)} while the cache warmed` }
        return ports.push(["origin", "HEAD:refs/heads/dev"])
    })
    if (pushed.exitCode !== 0) throw new Refusal("RELEASE_CACHE_WARM", `the cache commit(s) ${commits.join(", ")} did not land on dev (${pushed.stdout.trim().split("\n").slice(-3).join(" ")}); they stay in this checkout only: cut the release again from a checkout at dev's new tip; nothing was pushed`)
    const line = `release: ${String(commits.length)} cache commit(s) ${commits.join(", ")} landed on dev; the release is cut from ${commits.at(-1) ?? ""}`
    ports.say(line)
    return { landed: commits, line }
}

export const realPorts = (cwd: string, say: (line: string) => void): PushPorts => {
    const root = appRootOf(cwd)
    return {
        git: (args) => {
            const run = captureGitSync(args, root)
            return { exitCode: run.exitCode, stdout: run.exitCode === 0 ? run.stdout : `${run.stdout}\n${run.stderr}` }
        },
        check: () => {
            const run = spawnSync(process.execPath, [process.argv[1] ?? "", ...FULL_CHECK_ARGS], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] })
            return { exitCode: run.status ?? 1, stdout: run.stdout }
        },
        push: (args) => {
            const run = captureGitSync(["push", ...args], root)
            for (const text of [run.stdout, run.stderr]) if (text !== "") say(text)
            return { exitCode: run.exitCode, stdout: `${run.stdout}\n${run.stderr}` }
        },
        say,
    }
}

const FLAGS = {
    args: { kind: "rest", summary: "the arguments of git push (a remote, a refspec, -u), as git takes them" },
} as const satisfies Readonly<Record<string, FlagSpec>>

/** `starci app push`: run the push gate's check first, commit the cache records it writes, then `git push` once. */
export const appPushVerb = defineVerb({
    path: ["app", "push"],
    summary: "push once: a landing on dev (every pushed ref dev, a lane branch or the integration branch the repository's lanes land into) runs no check of its own, and its pre-push hook runs the fast level once (app check --level dev); any other push (main, a release tag, another branch) first runs app check --env prod --level full, commits the cache records a real run writes as their own commit, then git push (its pre-push hook finds nothing to refuse); refuses a tree with uncommitted work or a red check",
    effect: "remote",
    roles: EVERYONE,
    schema: "starci/app-push",
    flags: FLAGS,
    run: (context: VerbContext, flags): Promise<VerbResult<PushOutcome>> => {
        const ports = realPorts(context.cwd, context.progress)
        const branch = ports.git(["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim()
        const level = levelOfTarget(pushTargetOfArgs(flags.args, branch === "" || branch === "HEAD" ? undefined : branch), integrationRefs(context.cwd))
        const outcome = warmAndPush(ports, flags.args, level, branch === "" || branch === "HEAD" ? undefined : branch)
        return Promise.resolve({ data: outcome, message: outcome.pushed ? "pushed" : (outcome.refusal ?? "not pushed"), exitCode: outcome.exitCode })
    },
})
