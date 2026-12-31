import { Refusal, UsageError } from "../../shared/errors.js"
import type { VerbResult } from "../../shared/verb.js"
import { prePushTarget } from "../../shared/packages/dev-local.js"
import type { PushTarget } from "../../shared/packages/dev-local.js"

/**
 * THE ONE LEVEL of `app check`: a lane's gate, a push of dev or main, the release and CI run the same whole check, which judges the whole tree and reuses
 * every record that still stands. The CLI checks dependencies and the standing hotfix pass before handing control to HFS.
 */
export const PUSH_REFS_FLAG = "push-refs"

/** Selectors that request a part of the check or a separate operation. */
const LOCAL_INPUTS = ["files", "build-tree", "compute-diff", "save-baseline", "cache-status"] as const
const SELECTORS = ["gate", ...LOCAL_INPUTS, "side", "fix", "coverage-from", "shard", "out", "fresh", "fresh-gate", "staged", "ratchet", "profile", "verdict"] as const

const isFlag = (token: string, name: string): boolean => token === `--${name}` || token.startsWith(`--${name}=`)

/** Whether the forwarded argv runs the whole check. */
export const isWholeRun = (args: readonly string[]): boolean => !args.some((token) => SELECTORS.some((name) => isFlag(token, name)))

/** Local operations whose command steps only need the registry when the check actually calls one. */
export const localInputOf = (args: readonly string[]): string | undefined => LOCAL_INPUTS.find(name => args.some(token => isFlag(token, name)))

/** Refuse partial diagnostics before the CLI handles a push, release or production check itself. */
export const refuseFiles = (args: readonly string[], operation: string): void => {
    const selector = localInputOf(args)
    if (selector) throw new UsageError(`--${selector} cannot be used with ${operation}. Remove --${selector} or run \`starci app check --gate <gate> --files <path>\` locally.`)
}

/** `--level` named two levels of the check; there is one, so the flag is refused, never ignored. */
export const refuseLevel = (args: readonly string[]): void => {
    if (args.some((token) => isFlag(token, "level"))) throw new Refusal("CLI_USAGE", "--level is gone: app check has one level. Run `starci app check` for the whole check, or `starci app check --gate <gate>` for one part.")
}

/**
 * The remote refs `git push <args>` updates, as git would read them from the command line: each `src:dst` names dst, a bare `src` itself
 * (`HEAD` the current branch), none at all the current branch. Flags are skipped; the first operand is the remote.
 */
export const pushTargetOfArgs = (args: readonly string[], current: string | undefined): PushTarget => {
    const operands = args.filter((arg) => !arg.startsWith("-"))
    const specs = operands.slice(1)
    const named = (spec: string): string | undefined => {
        const destination = (spec.includes(":") ? spec.slice(spec.indexOf(":") + 1) : spec).replace(/^\+/, "")
        const branch = destination === "HEAD" || destination === "" ? current : destination
        if (branch === undefined) return undefined
        return branch.startsWith("refs/") ? branch : `refs/heads/${branch}`
    }
    const refs = (specs.length === 0 ? [current === undefined ? undefined : `refs/heads/${current}`] : specs.map(named)).filter((ref): ref is string => ref !== undefined)
    return { refs }
}

/** What a check needs of the world, so a spec drives it without a repository. */
export interface CheckPorts {
    /** Whether the app declares the deps gate off (`gates` of .starcistacks/application-stacks.yaml). */
    readonly depsOff: () => boolean | Promise<boolean>
    /** The deps gate (shared/packages/push-gate.ts `judgePush`) for the target: its note lines; a refusal throws. */
    readonly deps: (target: PushTarget) => Promise<readonly string[]>
    /** @starci/hfs's `check` with the forwarded args. */
    readonly hfs: (args: readonly string[]) => Promise<VerbResult<unknown>>
    readonly say: (line: string) => void
    /**
     * The line naming the standing hotfix pass that covers this push (shared/lane/hotfix-pass.ts: `starci lane hotfix` writes it for its one commit to dev, alive only
     * with that process), else undefined. A covered push is the one push of the sanctioned hotfix path and is not judged (contexts/work/lane.md).
     */
    readonly hotfix?: (pushRefs: string | undefined) => string | undefined
    /** Refuses LAND_CHECK_OWED when `sha`, pushed to `ref`, holds a landing whose full check is owed (shared/lane/owed-check.ts). */
    readonly owed?: (sha: string, ref: string) => Promise<void>
}

/** The commits a push (git's pre-push stdin) sends to main or a tag; a deleted ref sends none. */
const releaseRefs = (pushRefs: string | undefined): { readonly sha: string; readonly ref: string }[] =>
    (pushRefs ?? "").split(/\r?\n/u).flatMap((line) => {
        const [, sha = "", ref = ""] = line.trim().split(/\s+/u)
        return /^refs\/(?:heads\/main$|tags\/)/u.test(ref) && !/^0*$/u.test(sha) ? [{ sha, ref }] : []
    })

/** The forwarded argv without `--push-refs` and its value: a flag the CLI resolves and @starci/hfs never sees. */
const withoutPushRefs = (args: readonly string[]): string[] => {
    const out: string[] = []
    for (let at = 0; at < args.length; at += 1) {
        const token = args[at] ?? ""
        if (token === `--${PUSH_REFS_FLAG}`) at += 1
        else if (!token.startsWith(`--${PUSH_REFS_FLAG}=`)) out.push(token)
    }
    return out
}

/** The value of `--push-refs` in a forwarded argv. */
export const pushRefsOf = (args: readonly string[]): string | undefined => {
    for (let at = args.length - 1; at >= 0; at -= 1) {
        const token = args[at] ?? ""
        if (token === `--${PUSH_REFS_FLAG}`) return args[at + 1]
        if (token.startsWith(`--${PUSH_REFS_FLAG}=`)) return token.slice(PUSH_REFS_FLAG.length + 3)
    }
    return undefined
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const DEPS_OFF = "deps: off by declaration (gates of .starcistacks/application-stacks.yaml), not run"

/** The deps gate for a push of `target`: its note lines, or the red result a refusal becomes, a DEPS_* finding on package.json. */
const judgeDeps = async (target: PushTarget, ports: Pick<CheckPorts, "deps" | "say">): Promise<{ readonly notes: readonly string[]; readonly refused?: VerbResult<unknown> }> => {
    let notes: readonly string[]
    try {
        notes = await ports.deps(target)
    } catch (error) {
        if (!(error instanceof Refusal)) throw error
        const finding = { code: error.code, level: "error", engine: "deps", path: "package.json", message: error.message }
        ports.say(`[ERROR] ${error.code} ${error.message}`)
        return { notes: [], refused: { data: { findings: [finding], ok: false }, message: `check: the deps gate refused (${error.code})`, exitCode: 1 } }
    }
    for (const note of notes) ports.say(note)
    return { notes }
}

/** What the run is for: a push judged as main (`asMain`), and the checked-out branch a run that names no push judges the pins for. */
export interface CheckRunFor {
    readonly asMain: boolean
    readonly current: string | undefined
}

/**
 * One run of `app check`. A push and a whole run judge the pins first (a pin npm cannot install is refused before the long check; an app may declare the
 * gate off, except for a push judged as main). HFS owns the proof for each result on every invocation.
 */
export const runAppCheck = async (args: readonly string[], ports: CheckPorts, target: CheckRunFor): Promise<VerbResult<unknown>> => {
    if (args.some((token) => isFlag(token, PUSH_REFS_FLAG))) refuseFiles(args, `--${PUSH_REFS_FLAG}`)
    const pushRefs = pushRefsOf(args)
    const forwarded = withoutPushRefs(args)
    const hotfix = ports.hotfix?.(pushRefs)
    if (hotfix !== undefined) {
        ports.say(hotfix)
        return { data: { hotfix: true, findings: [], ok: true }, message: hotfix, exitCode: 0 }
    }
    for (const { sha, ref } of releaseRefs(pushRefs)) await ports.owed?.(sha, ref)
    const whole = isWholeRun(forwarded)
    let notes: readonly string[] = []
    if (pushRefs !== undefined || whole) {
        if (!target.asMain && await ports.depsOff()) ports.say(DEPS_OFF)
        else {
            const judged = await judgeDeps(pushRefs === undefined ? pushTargetOfArgs([], target.current ?? "dev") : prePushTarget(pushRefs), ports)
            if (judged.refused !== undefined) return judged.refused
            notes = judged.notes
        }
    }
    // An ignored generated source can disappear while the committed tree and the installation stay identical.
    const run = await ports.hfs(forwarded)
    return notes.length === 0 || !isRecord(run.data) ? run : { ...run, data: { ...run.data, deps: { notes } } }
}
