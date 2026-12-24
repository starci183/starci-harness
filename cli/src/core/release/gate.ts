import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { asToolRun, recordPlan, run as runHeavy } from "../../shared/heavy/index.js"
import type { PlannedStep } from "../../shared/heavy/index.js"
import { inOrder } from "../../shared/sequential.js"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import { captureGit, refExists, repositoryRoot } from "../../shared/git.js"
import { defineVerb, WRITERS } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { assertPosixSh } from "../../shared/posix-sh.js"
import { installPackage, tail } from "../deps/packages.js"
import { affectedBy } from "./affected.js"
import type { Affected } from "./affected.js"
import { grammarProofNoticesIn } from "./grammar-proof.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { bookOf, CACHED_STEPS, FORGED, hasGreen, isCachedKind, listVerifyRuns, loadPrimitives, readRunVerdict, readTreeFiles, treeKeys, trustOf, verdictOf, writeRecords } from "./check-cache.js"
import type { KeyParts, Trust, VerifyRun } from "./check-cache.js"

/**
 * The harness's own two-level gate, the harness counterpart of `app check --level dev|full`. The FAST level (`dev`) is what landing on the harness's `dev` runs once per lane, before the
 * landed packages go to the local registry: the install, build and typecheck of the packages the diff since `--base` changed and of every package
 * that needs one of them (`release affected`, CI's plan), the CLI when it is affected, the cheap checks a publish
 * needs (built declarations name `.js` only; a package's bundled copies match the build they copy, `bundles:check`), and each of those packages'
 * own `npm test`: the same packages and the same command as CI's `package (...)` jobs on the push to dev, so a package spec the lane breaks is red
 * here, before the landing, and never first in dev's CI. CI's light gates (anatomy, loosening, secrets, shape, pins, publish shape, heavy sites, anchors,
 * search index) run first, once the tree's CLI is built, and a red one stops the FAST gate there. The CLI's own suite and lint are not run at this level.
 * The FULL level runs once at the train's dev -> main merge, before npm: every package and the CLI, with their lint and their tests, then CI's light gates.
 */
export type HarnessLevel = "dev" | "full"

/** One step of the gate: where it runs and what it runs. */
export interface GateStep {
    readonly dir: string
    readonly kind: "install" | "build" | "typecheck" | "declarations" | "bundles" | "lint" | "test" | "check"
    /** A `check` step: the CLI verb CI's gates job runs (`check shape`, `contexts anchor`, ...). */
    readonly args?: readonly string[]
}

/** One blocking finding of the gate, in the shape `lane gate` reads (`level: error`, a path under the folder that failed). */
export interface GateFinding {
    readonly level: "error"
    readonly code: string
    readonly path: string
    readonly message: string
}

/** A light gate: the arguments of a verb of the tree's own built CLI. */
export type LightGate = readonly string[]

/** The workflow whose `gates` job is the one list of light gates: CI runs it on dev, and both levels of this gate read it. */
const CI_WORKFLOW = ".github/workflows/ci.yml"

const gatesJobSchema = z.looseObject({
    jobs: z.looseObject({ gates: z.looseObject({ strategy: z.looseObject({ matrix: z.looseObject({ include: z.array(z.looseObject({ run: z.string().trim().min(1) })).min(1) }) }) }) }),
})

/** The light gates CI runs, read from the `gates` job of ci.yml's text in its order; HARNESS_GATE_CI_LIST when it holds none, never an empty list that would pass. Pure. */
export const ciLightGates = (workflow: string): LightGate[] => {
    const parsed = gatesJobSchema.safeParse(parse(workflow))
    if (!parsed.success) throw new Refusal("HARNESS_GATE_CI_LIST", `${CI_WORKFLOW} has no jobs.gates.strategy.matrix.include with a run each, the list of the light gates: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`)
    return parsed.data.jobs.gates.strategy.matrix.include.map((gate) => gate.run.split(/\s+/u))
}

/** The gate CI's list does not hold, run at the full level only: it loads every back-end package from its built dist, so it needs all of them built. */
export const ESM_DIST: LightGate = ["check", "esm-dist"]

const CLI_DIR = "cli"

/**
 * The steps of one gate over a plan, in order and each once: every folder of a package's build order is installed and built before the package's own
 * typecheck and publish checks (its built declarations when it builds, its `bundles:check` when it has one), then, at full only, its lint, and at
 * both levels its `npm test` when it declares one (CI's `package (...)` job of the same plan runs exactly that);
 * the CLI is installed, built and typechecked when the plan names it (linted and tested at full only).
 * CI's light gates (`light`) run with the tree's built CLI: at dev first of all, the CLI built for them whatever the lane changed; at full last, with
 * `check esm-dist`. `scriptsOf` reads a folder's npm scripts: a step whose
 * script a folder lacks is left out. Pure.
 */
export const harnessGateSteps = (
    plan: Pick<Affected, "packages" | "harness">,
    level: HarnessLevel,
    scriptsOf: (dir: string) => Readonly<Record<string, string>>,
    light: readonly LightGate[],
): GateStep[] => {
    const steps: GateStep[] = []
    const prepared = new Set<string>()
    const prepare = (dir: string): void => {
        if (prepared.has(dir)) return
        prepared.add(dir)
        steps.push({ dir, kind: "install" })
        if (scriptsOf(dir).build !== undefined) steps.push({ dir, kind: "build" })
    }
    const own = (dir: string): void => {
        const scripts = scriptsOf(dir)
        const tested = dir === CLI_DIR ? level === "full" : scripts.test !== undefined
        // A step the package's own `npm test` already runs (`npm run typecheck && npm run lint && ...`) runs once, inside that test.
        const inTest = (script: string): boolean => tested && new RegExp(String.raw`\bnpm run ${script}\b`).test(scripts.test ?? "")
        if (scripts.typecheck !== undefined && !inTest("typecheck")) steps.push({ dir, kind: "typecheck" })
        if (dir !== CLI_DIR && scripts.build !== undefined) steps.push({ dir, kind: "declarations" })
        if (scripts["bundles:check"] !== undefined) steps.push({ dir, kind: "bundles" })
        if (level === "full" && scripts.lint !== undefined && !inTest("lint")) steps.push({ dir, kind: "lint" })
        if (tested) steps.push({ dir, kind: "test" })
    }
    const check = (args: LightGate): void => {
        steps.push({ dir: ".", kind: "check", args })
    }
    if (level === "dev" && light.length > 0) {
        prepare(CLI_DIR)
        light.forEach(check)
    }
    for (const pkg of plan.packages) {
        for (const dir of pkg.build) prepare(dir)
        own(pkg.dir)
    }
    const cli = plan.harness || level === "full"
    if (cli) {
        prepare(CLI_DIR)
        own(CLI_DIR)
    }
    if (level === "full") [...light, ESM_DIST].forEach(check)
    return steps
}

/** How one step ran: green, or red with the output that says why. */
export interface StepRun {
    readonly ok: boolean
    readonly output: string
}

/** The seam a spec replaces: runs one step in the repository `root`. */
export type StepRunner = (root: string, step: GateStep) => Promise<StepRun>

const npmLabel = (script: string, dir: string): string => `release gate: npm run ${script} ${dir}`
const CLI_TESTS = "release gate: the CLI's tests"

const npmStep = async (root: string, dir: string, kind: "tsc" | "eslint" | "test" | "build", script: string): Promise<StepRun> => {
    const folder = join(root, dir)
    const run = asToolRun(await runHeavy({ kind, label: npmLabel(script, dir), cwd: folder, argv: ["npm", "run", script] }))
    // A test run hands back its whole output: the names of its failed tests sit anywhere in it, and failureMessage keeps the names and the last lines.
    return { ok: run.exitCode === 0, output: kind === "test" ? [run.stdout, run.stderr].join("\n") : tail(run.stdout, run.stderr) }
}

/** A built declaration that imports a `.ts` specifier, which a consumer's tsc cannot read (ci.yml "Declarations name .js", packages/README.md). */
const TS_SPECIFIER = /(from |import\()["']\.\.?\/[^"']+\.ts["']/

/** The built declarations under `folder`/dist that import a `.ts` specifier, as `dist/<file>:<line>`; none when it has no dist. */
export const tsSpecifierDeclarations = (folder: string): string[] => {
    const dist = join(folder, "dist")
    if (!existsSync(dist)) return []
    const hits: string[] = []
    for (const file of readdirSync(dist, { recursive: true, encoding: "utf8" })) {
        if (!file.endsWith(".d.ts")) continue
        readFileSync(join(dist, file), "utf8")
            .split("\n")
            .forEach((line, index) => {
                if (TS_SPECIFIER.test(line)) hits.push(`dist/${file.replaceAll("\\", "/")}:${String(index + 1)}`)
            })
    }
    return hits
}

/** The real steps: npm in the folder under the heavy-command governor; the CLI's tests over its build, as CI's harness job runs them. */
export const runStep: StepRunner = async (root, step) => {
    const folder = join(root, step.dir)
    try {
        if (step.kind === "install") {
            await installPackage({ name: step.dir, folder })
            return { ok: true, output: "" }
        }
        if (step.kind === "build") return await npmStep(root, step.dir, "build", "build")
        if (step.kind === "typecheck") return await npmStep(root, step.dir, "tsc", "typecheck")
        if (step.kind === "declarations") {
            const hits = tsSpecifierDeclarations(folder)
            return { ok: hits.length === 0, output: hits.length === 0 ? "" : `a built declaration imports a .ts specifier: ${hits.slice(0, 10).join(", ")}` }
        }
        if (step.kind === "bundles") return await npmStep(root, step.dir, "build", "bundles:check")
        if (step.kind === "lint") return await npmStep(root, step.dir, "eslint", "lint")
        if (step.kind === "test" && step.dir === CLI_DIR) {
            const run = asToolRun(await runHeavy({ kind: "test", label: CLI_TESTS, cwd: folder, argv: [process.execPath, "--test", "--test-concurrency=2", "dist/**/*.test.js"] }))
            return { ok: run.exitCode === 0, output: tail(run.stdout, run.stderr) }
        }
        if (step.kind === "test") return await npmStep(root, step.dir, "test", "test")
        const run = await captureTool(process.execPath, [join(root, CLI_DIR, "dist", "main.js"), ...(step.args ?? [])], root)
        return { ok: run.exitCode === 0, output: tail(run.stdout, run.stderr) }
    } catch (error) {
        return { ok: false, output: error instanceof Error ? error.message : String(error) }
    }
}

/** The step as the plan in the gate's log names it: with the label and the kind of the run it starts, `judge` when it starts none. */
export const plannedStep = (step: GateStep): PlannedStep => {
    const id = [step.kind, step.dir, ...(step.args ?? [])].join(" ")
    const npm = (kind: string, script: string): PlannedStep => ({ id, label: npmLabel(script, step.dir), kind })
    if (step.kind === "install") return { id, label: `npm ci ${step.dir}`, kind: "install" }
    if (step.kind === "build") return npm("build", "build")
    if (step.kind === "bundles") return npm("build", "bundles:check")
    if (step.kind === "typecheck") return npm("tsc", "typecheck")
    if (step.kind === "lint") return npm("eslint", "lint")
    if (step.kind === "test") return step.dir === CLI_DIR ? { id, label: CLI_TESTS, kind: "test" } : npm("test", "test")
    if (step.kind === "check") return { id, label: (step.args ?? []).filter((word) => !word.startsWith("-")).join(" "), kind: step.args?.[0] === "check" ? "check" : "task" }
    return { id, label: id, kind: "judge" }
}

/** How one step ended: green or red, skipped behind a red build, or reused from a green record (or unneeded preparation) without running. */
export type StepOutcome = boolean | "skipped" | "reused"

/** What one gate did. */
export interface HarnessGate {
    readonly level: HarnessLevel
    readonly base: string | null
    readonly head: string
    readonly summary: readonly string[]
    readonly steps: readonly (GateStep & { readonly ok: StepOutcome })[]
    readonly findings: readonly GateFinding[]
    readonly verdict: "green" | "red"
}

const codeOf = (step: GateStep): string => `HARNESS_GATE_${step.kind.toUpperCase()}`

/** A failed test in `node --test` output: a TAP `not ok N - <name>` line, or a spec reporter `✖ <name> (<ms>)` line. */
const TAP_FAIL = /^\s*not ok \d+ - (.+?)\s*(?:#.*)?$/
const SPEC_FAIL = /^\s*✖ (.+?)(?: \([\d.]+m?s\))?\s*$/
/** Spec reporter headings that are not tests. */
const NOT_A_TEST = /^(?:failing tests:?|fail(?:ed)? \d+)$/i
/**
 * The budget of a red test's finding (TEST_FINDING_CHARS, what `lane gate` reads back): at most NAMED_FAILURES names, each cut at NAME_CHARS, on a
 * names line cut at NAMES_CHARS; then the run's last TAIL_LINES lines, each cut at TAIL_LINE_CHARS. The caps add up below the budget, so a long
 * names line never pushes the last lines out: all TAIL_LINES of them always fit.
 */
const NAMED_FAILURES = 8
const NAME_CHARS = 120
const NAMES_CHARS = 480
const TAIL_LINES = 15
const TAIL_LINE_CHARS = 120
const TEST_FINDING_CHARS = 2400

/** `text` cut to `most` characters, marked with an ellipsis when it was cut. Pure. */
const cut = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1)}…`)
const FINDING_CHARS = 600

/**
 * The names of the failed tests in the output of a package's `npm test`, in order and each once: node's TAP and spec reporters both mark a
 * failed test (and the suite holding it) on a line of its own. Empty when the run failed before any test ran (a typecheck, a lint). Pure.
 */
export const failingTests = (output: string): string[] => {
    const names: string[] = []
    for (const line of output.split(/\r?\n/)) {
        const name = (TAP_FAIL.exec(line) ?? SPEC_FAIL.exec(line))?.[1]?.trim()
        if (name === undefined || name === "" || NOT_A_TEST.test(name) || names.includes(name)) continue
        names.push(name)
    }
    return names
}

/** The message of a red step; a red test's first line names its failing tests and the lines after it are the run's last lines. Pure. */
export const failureMessage = (step: GateStep, output: string): string => {
    const head = `${step.kind}${step.args === undefined ? "" : ` ${step.args.join(" ")}`} in ${step.dir} failed`
    if (step.kind !== "test") return `${head}: ${output}`.slice(0, FINDING_CHARS)
    const names = failingTests(output)
    const named =
        names.length === 0
            ? "no failing test named (the run stopped before or outside its tests: see its last lines)"
            : cut(`${String(names.length)} failing: ${names.slice(0, NAMED_FAILURES).map((name) => cut(name, NAME_CHARS)).join("; ")}${names.length > NAMED_FAILURES ? `; +${String(names.length - NAMED_FAILURES)} more` : ""}`, NAMES_CHARS)
    const tail = output
        .split(/\r?\n/)
        .filter((line) => line.trim() !== "")
        .slice(-TAIL_LINES)
        .map((line) => cut(line.trimEnd(), TAIL_LINE_CHARS))
    return [`${head}: ${named}`, ...tail].join("\n").slice(0, TEST_FINDING_CHARS)
}

/**
 * The report lines of one finding: its code, folder and first line; a red test (HARNESS_GATE_TEST) also prints, indented, the last lines of its
 * run, so the refusal shows what broke without opening a log. `lane gate` prints its findings with this too. Pure.
 */
export const findingLines = (finding: { readonly code: string; readonly path: string; readonly message: string }): string[] => {
    const [first = "", ...rest] = finding.message.split("\n")
    const head = `  ${finding.code} ${finding.path} ${first}`.trimEnd()
    if (finding.code !== codeOf({ dir: "", kind: "test" })) return [head]
    return [head, ...rest.filter((line) => line.trim() !== "").slice(-TAIL_LINES).map((line) => `      ${line.trimEnd()}`)]
}

/**
 * The folders a gate must install and build for the steps that run: for every step that is not reused (`reused[i]`), the build order of its folder (a
 * package's, the CLI alone), and the CLI for the light gates, which run its build. An install or build
 * of a folder outside this set is only preparation nobody needs (its own build verdict reused), so the gate skips it. Pure.
 */
export const neededFolders = (steps: readonly GateStep[], reused: readonly boolean[], plan: Pick<Affected, "packages">): Set<string> => {
    const orders = new Map(plan.packages.map((pkg) => [pkg.dir, pkg.build]))
    const orderOf = (dir: string): readonly string[] => orders.get(dir) ?? [dir]
    const needed = new Set<string>()
    steps.forEach((step, index) => {
        if (step.kind === "install" || reused[index] === true) return
        // `check esm-dist` loads every package from its built dist: all of them are built before it, whatever the cache already proves
        const dirs = step.kind === "check" ? [CLI_DIR, ...(step.args?.includes("esm-dist") === true ? plan.packages.flatMap((pkg) => pkg.build) : [])] : orderOf(step.dir)
        for (const dir of dirs) needed.add(dir)
    })
    return needed
}

/**
 * Runs the steps in order. A red install or build of a folder skips every later step in that folder and in each package whose build order needs it,
 * since they would only repeat its failure; every other step still runs, so one gate names every red folder at once. At dev a red light gate skips every
 * step after the light gates: the landing is refused already, and it is refused in seconds. `reusable` says which steps a
 * green record of the harness check cache already proves for the tree (check-cache.ts): those report `reused` and run nothing, and the installs and
 * builds no running step needs are skipped with them (`neededFolders`).
 */
export const runHarnessGate = async (root: string, plan: Affected, level: HarnessLevel, scriptsOf: (dir: string) => Readonly<Record<string, string>>, light: readonly LightGate[], run: StepRunner = runStep, say: (line: string) => void = () => undefined, reusable: (step: GateStep) => boolean = () => false, planned: (steps: readonly PlannedStep[]) => void = () => undefined): Promise<HarnessGate> => {
    const steps = harnessGateSteps(plan, level, scriptsOf, light)
    const reused = steps.map((step) => isCachedKind(step.kind) && reusable(step))
    const needed = neededFolders(steps, reused, plan)
    // The gate's log names what is to run before the first of it starts: a proven step, and the preparation only such steps need, are not in it.
    const comes = (step: GateStep, index: number): boolean => (step.kind === "install" || step.kind === "build" ? needed.has(step.dir) : reused[index] !== true)
    planned(steps.filter(comes).map(plannedStep))
    const broken = new Set<string>()
    let refusedEarly = false
    const needs = new Map(plan.packages.map((pkg) => [pkg.dir, pkg.build]))
    const outcomes: (GateStep & { ok: StepOutcome })[] = []
    const failures: (GateFinding | undefined)[] = []
    // A typecheck reads what its folder and the packages of its build order built before it, and writes nothing, so it starts at its place in the order and the next
    // steps go on while it runs: the typechecks of the folders run together, each tsc taking its own heavy slot (cli/src/shared/heavy/pool.ts), so the host's pool bounds them.
    const pending: Promise<void>[] = []
    const record = (index: number, step: GateStep, result: StepRun): void => {
        outcomes[index] = { ...step, ok: result.ok }
        if (!result.ok) failures[index] = { level: "error", code: codeOf(step), path: step.dir, message: failureMessage(step, result.output) }
    }
    const execute = async (index: number, step: GateStep): Promise<void> => {
        say(`${step.kind} ${step.dir}${step.args === undefined ? "" : ` (${step.args.join(" ")})`}`)
        record(index, step, await run(root, step))
    }
    try {
        await inOrder(steps.map((step, index) => ({ step, index })), async ({ step, index }) => {
            const prepOnly = step.kind === "install" || step.kind === "build"
            if ((reused[index] === true || step.kind === "install") && !(prepOnly && needed.has(step.dir))) {
                outcomes[index] = { ...step, ok: "reused" }
                return
            }
            const blocked = (refusedEarly && step.kind !== "check") || broken.has(step.dir) || (needs.get(step.dir) ?? []).some((dir) => dir !== step.dir && broken.has(dir)) || (step.kind === "check" && broken.has(CLI_DIR))
            if (blocked) {
                outcomes[index] = { ...step, ok: "skipped" }
                return
            }
            if (step.kind === "typecheck") {
                pending.push(execute(index, step))
                return
            }
            await execute(index, step)
            if (outcomes[index]?.ok === false && (step.kind === "install" || step.kind === "build")) broken.add(step.dir)
            if (level === "dev" && step.kind === "check" && outcomes[index]?.ok === false) refusedEarly = true
        })
    } finally {
        await Promise.allSettled(pending)
    }
    await Promise.all(pending)
    const findings = failures.filter((each): each is GateFinding => each !== undefined)
    return { level, base: plan.base, head: plan.head, summary: plan.summary, steps: outcomes, findings, verdict: findings.length === 0 ? "green" : "red" }
}

/** The harness check cache as one gate uses it: which steps it reuses, and the records it writes afterwards. */
interface GateCache {
    readonly line: string
    readonly forged: readonly GateFinding[]
    readonly reusable: (step: GateStep) => boolean
    readonly record: (gate: HarnessGate) => Promise<{ readonly files: readonly string[]; readonly contradicted: readonly GateFinding[] }>
}

/**
 * Opens the harness check cache for a gate over `root` (contexts/harness/check-cache.md): every node's key over the work tree, and the committed records,
 * each checked (an edited or malformed record is a HARNESS_CHECK_CACHE_FORGED finding and is never reused). The FAST level trusts the work tree's records,
 * as an app's host run does; the full level trusts them while the nightly verify (`cache-verify.yml`) is green or has not run, and, when it is red only because
 * steps did not verify, all but those steps and their dependents (`trustOf`); `--fresh` trusts none. After the gate, every cached step that ran green writes its record, and a step that ran red under a key a committed record claims green is a
 * FORGED finding, its record removed.
 */
export const openGateCache = async (root: string, plan: Pick<Affected, "graph">, level: HarnessLevel, fresh: boolean, head: string, runs: () => Promise<VerifyRun[] | undefined> = () => listVerifyRuns(root), verdict: (run: VerifyRun) => Promise<string | undefined> = (run) => readRunVerdict(root, run)): Promise<GateCache> => {
    const p = await loadPrimitives()
    const keys = await treeKeys(root, plan.graph)
    const book = bookOf(readTreeFiles(root), p)
    const everything = (reason: string): Trust => ({ trusted: true, reason, distrusted: () => false })
    const trust: Trust = fresh ? { trusted: false, reason: "--fresh: every step runs", distrusted: () => true } : level === "full" ? await trustOf(await runs(), head, verdict) : everything("the work tree's records (the FAST level)")
    const stepOf = (step: GateStep): string | undefined => (isCachedKind(step.kind) ? CACHED_STEPS[step.kind] : undefined)
    const keyOfStep = (step: GateStep): string | undefined => {
        const name = stepOf(step)
        return name === undefined ? undefined : keys.key(step.dir, name)
    }
    return {
        line: trust.reason,
        forged: book.forged,
        reusable: (step) => {
            const name = stepOf(step)
            const key = keyOfStep(step)
            return trust.trusted && name !== undefined && key !== undefined && !trust.distrusted(step.dir, name) && hasGreen(book, name, step.dir, key)
        },
        record: async (gate) => {
            const green: { dir: string; step: string; parts: KeyParts }[] = []
            const red: { dir: string; step: string }[] = []
            const contradicted: GateFinding[] = []
            for (const step of gate.steps) {
                const name = stepOf(step)
                const parts = keys.parts.get(step.dir)
                const key = keyOfStep(step)
                if (name === undefined || parts === undefined || key === undefined) continue
                if (step.ok === true) green.push({ dir: step.dir, step: name, parts })
                if (step.ok === false && hasGreen(book, name, step.dir, key)) {
                    red.push({ dir: step.dir, step: name })
                    contradicted.push({ level: "error", code: FORGED, path: step.dir, message: `the committed record of ${step.dir} ${name} says green under the key this tree computes, and the step ran red: the record was forged or the step is not deterministic` })
                }
            }
            return { files: await writeRecords(root, green, red, plan.graph), contradicted }
        },
    }
}

/** The base of a FAST gate when none is given: where HEAD forks from origin/dev (the branch it lands on), else from origin/main. */
const defaultBase = async (root: string): Promise<string | undefined> => {
    for (const trunk of ["origin/dev", "origin/main"]) {
        if (!(await refExists(root, trunk))) continue
        const fork = await captureGit(["merge-base", "HEAD", trunk], root)
        if (fork.exitCode === 0 && fork.stdout.trim() !== "") return fork.stdout.trim()
    }
    return undefined
}

/** What the deprecated `starci release gate` prints on stderr before it runs `starci check` with the same flags. */
export const renamedGateNotice = (level: string | undefined): string => `renamed: use starci check${level === "full" ? " --release" : ""}`

/**
 * `starci check [--release]`: the harness's own check (contexts/project/branches.md PROJECT-BRANCH-3). `--level dev` (the default) is the FAST level
 * `lane gate` runs when the harness lands on dev (the affected packages' own `npm test`, as CI's package jobs; not the CLI's suite); `--release`, the same
 * as `--level full`, is the check of the train's dev -> main merge, tests included. `starci release gate` is its deprecated spelling.
 */
export const checkVerb = defineVerb({
    path: ["check"],
    summary: "the harness's own check (starci release gate is its deprecated spelling): --release (= --level full, the train's dev -> main merge) every package and the CLI with lint and tests, then CI's light gates; --level dev (default, the FAST level of a landing on dev) installs, builds and typechecks the packages changed since --base and their dependents, the CLI when affected, runs the publish checks (declarations name .js, bundles:check) and each of those packages' own npm test (CI's package jobs; not the CLI's suite); --level full (the train's dev -> main merge) every package and the CLI with lint and tests, then CI's light gates",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/release-gate",
    flags: {
        release: { kind: "boolean", summary: "the release check of the train: the same as --level full" },
        level: { kind: "string", summary: "dev (default: the packages changed since --base and their dependents, built, typechecked and their npm test run) or full (everything, with lint, tests and CI's light gates)" },
        base: { kind: "string", summary: "the commit the FAST level measures from (default: where HEAD forks from origin/dev, else origin/main); the full level ignores it" },
        verdict: { kind: "string", summary: "write the gate's verdict (starci/check-verdict: the sha, the forged records it found, the cached steps that did not verify) to this file; the nightly cache-verify.yml uploads it so the release check can trust the records of every step a red run did verify" },
        fresh: { kind: "boolean", summary: "ignore the harness check cache (.cache/check): run every step, rewrite the records, and report a committed record the run contradicts as HARNESS_CHECK_CACHE_FORGED (the nightly verify runs --level full --fresh)" },
    },
    run: async (context, flags) => {
        if (flags.release && flags.level !== undefined && flags.level !== "full") throw new Refusal("CLI_USAGE", `--release is the full level; it takes no --level ${flags.level}`)
        const level = flags.release ? "full" : (flags.level ?? "dev")
        if (level !== "dev" && level !== "full") throw new Refusal("CLI_USAGE", `--level is dev or full, not "${level}"`)
        assertPosixSh("check")
        const root = await repositoryRoot(context.cwd)
        if (!isHarnessCheckout(root)) throw new Refusal("RELEASE_GATE_NOT_HARNESS", `${root} is not the harness checkout (cli/, contexts/README.md, packages/); an app checks with starci app check [--level dev|full] [--release]`)
        const base = level === "full" ? undefined : (flags.base ?? (await defaultBase(root)))
        const plan = await affectedBy(root, base ?? "", undefined)
        const all = listPackages(root)
        const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
        const light = ciLightGates(readFileSync(join(root, CI_WORKFLOW), "utf8"))
        const cache = await openGateCache(root, plan, level, flags.fresh, plan.head)
        const gate = await runHarnessGate(root, plan, level, scriptsOf, light, runStep, context.progress, cache.reusable, recordPlan)
        const written = await cache.record(gate)
        const findings = [...gate.findings, ...cache.forged, ...written.contradicted]
        const verdict = findings.length === 0 ? "green" : "red"
        const ran = gate.steps.filter((step) => step.ok === true || step.ok === false).length
        const reusedCount = gate.steps.filter((step) => step.ok === "reused").length
        // A Grammar component changed without its story or its contract and context (contexts/grammars/contributing.md "Proof by reading"): a notice for the review, never red.
        const notices = level === "dev" ? grammarProofNoticesIn(root, plan.changed) : []
        const skipped = gate.steps.filter((step) => step.ok === "skipped").length
        const lines = [
            ...gate.summary,
            `cache: ${cache.line}; ${String(reusedCount)} step(s) reused, ${String(written.files.length)} record file(s) written`,
            `${level} gate ${verdict}: ${String(ran)} step(s) ran, ${String(reusedCount)} reused, ${String(skipped)} skipped behind a red build or light gate`,
            ...(level === "dev" ? [`light gates: ${String(light.length)}, the list of ${CI_WORKFLOW}; ${ESM_DIST.join(" ")} NOT run (it needs every back-end package built, and CI does not run it on dev): the full level runs it`] : []),
            ...findings.flatMap((finding) => findingLines(finding)),
            ...notices.map((notice) => `notice ${notice}`),
        ]
        if (flags.verdict !== undefined) writeFileSync(flags.verdict, `${JSON.stringify(verdictOf(gate.steps, cache.forged.length + written.contradicted.length, plan.head), null, 2)}\n`)
        const data: HarnessGate & { readonly cache: { readonly line: string; readonly written: readonly string[] }; readonly notices: readonly string[] } = { ...gate, findings, verdict, cache: { line: cache.line, written: written.files }, notices }
        return { data, message: lines.join("\n"), exitCode: verdict === "green" ? 0 : 1 }
    },
})

/** `starci release gate`: the deprecated spelling of `starci check`; it prints the rename on stderr and runs the same check with the same flags. */
export const releaseGateVerb = defineVerb({
    ...checkVerb,
    path: ["release", "gate"],
    summary: "renamed: use starci check (--level dev) or starci check --release (--level full); this deprecated spelling prints the rename and runs the same check",
    run: async (context, flags) => {
        process.stderr.write(`${renamedGateNotice(flags.release ? "full" : flags.level)}\n`)
        return checkVerb.run(context, flags)
    },
})
