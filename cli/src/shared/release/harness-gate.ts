import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import type { PlannedStep } from "../heavy/index.js"
import { Refusal } from "../errors.js"
import { inOrder } from "../sequential.js"
import type { Affected, Waits } from "./affected.js"
import { bookOf, CACHED_STEPS, FORGED, isIn, joined, listVerifyRuns, loadPrimitives, LOADS, openJudges, openTree, readRunVerdict, readsHold, readTreeFiles, recordOf, trustOf, writeRecords } from "./check-cache.js"
import type { Answer, AskedStep, Book, HarnessRecord, Judge, StepRef, Trust, VerifyRun } from "./check-cache.js"
import { buildKey, keep, lookBefore, restore } from "./build-store.js"
import type { Before } from "./build-store.js"
import { loadReads } from "./built-packages.js"
import { CLI_DIR, CLI_TESTS, codeOf, npmLabel, runStep, TAIL_LINES } from "./check-steps.js"
import type { GateStep, StepRunner } from "./check-steps.js"
import { foreignInstall } from "./foreign-install.js"
import { ownerReads } from "./step-reads.js"
import type { OwnerReads } from "./step-reads.js"
import { builtSpecs, specsOf, splitTest } from "./test-script.js"

/*
 * The harness's own gate, the harness counterpart of `app check`: one level, the same at a lane's landing, the train's dev -> main merge and the
 * nightly verify. CI's light gates run first, once the tree's CLI is built; then every package of the plan and the CLI are installed, built,
 * typechecked, linted and tested; `check esm-dist` closes it, loading every built package. A step a record proves for the tree runs nothing.
 */

/** One blocking finding of the gate, in the shape `lane gate` reads (`level: error`, a path under the folder that failed). */
export interface GateFinding {
    readonly level: "error"
    readonly code: string
    readonly path: string
    readonly message: string
}

/** A light gate: the arguments of a verb of the tree's own built CLI. */
export type LightGate = readonly string[]

/** The workflow whose `gates` job is the one list of light gates: CI runs it on dev, and this gate reads it. */
export const CI_WORKFLOW = ".github/workflows/ci.yml"

const gatesJobSchema = z.looseObject({
    jobs: z.looseObject({ gates: z.looseObject({ strategy: z.looseObject({ matrix: z.looseObject({ include: z.array(z.looseObject({ gate: z.string().min(1), scope: z.string().min(1), run: z.string().trim().min(1) })).min(1) }) }) }) }),
})

/** The `gates` job of ci.yml's text in its order; HARNESS_GATE_CI_LIST when it holds none, never an empty list that would pass. Pure. */
const gatesIn = (workflow: string): readonly { readonly gate: string; readonly scope: string; readonly run: string }[] => {
    const parsed = gatesJobSchema.safeParse(parse(workflow))
    if (!parsed.success) throw new Refusal("HARNESS_GATE_CI_LIST", `${CI_WORKFLOW} has no jobs.gates.strategy.matrix.include with a gate, a scope and a run each, the list of the light gates: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`)
    return parsed.data.jobs.gates.strategy.matrix.include
}

/** The light gates CI runs: one on each line of the `run` of a gates job. Pure. */
export const ciLightGates = (workflow: string): LightGate[] => gatesIn(workflow).flatMap((job) => job.run.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line !== "").map((line) => line.split(/\s+/u)))

/** The gate CI's list does not hold, run last by every gate: it loads every back-end package from its built dist, so it needs all of them built when it runs. It has a record (`LOADS`), so an unchanged output runs nothing. */
export const ESM_DIST: LightGate = ["check", "esm-dist"]

/**
 * The steps of one gate over a plan, in order and each once. CI's light gates (`light`) come first, run with the tree's built CLI; then every
 * folder of a package's build order is installed and built before the package's own typecheck, publish check (its built declarations when it
 * builds), lint and what else its `npm test` runs (CI's `package (...)` job runs the whole script at once, `splitTest`); then the CLI the same
 * way, after the siblings it is installed on; then the `closing` gates (`starci check` closes with `check esm-dist`). `scriptsOf` reads a folder's npm scripts: a step whose script a folder lacks is left out. Pure.
 */
export const harnessGateSteps = (
    plan: Pick<Affected, "packages" | "cliBuild" | "cliWaits">,
    scriptsOf: (dir: string) => Readonly<Record<string, string>>,
    light: readonly LightGate[],
    closing: readonly LightGate[] = [],
): GateStep[] => {
    const steps: GateStep[] = []
    const prepared = new Set<string>()
    // A folder waits for what the first order that holds it says: everything that order puts before it is prepared by then, so no two folders wait for each other.
    const prepare = (dir: string, waits: Waits | undefined): void => {
        if (prepared.has(dir)) return
        prepared.add(dir)
        steps.push({ dir, kind: "install", ...(waits === undefined ? {} : { after: waits.install }) })
        if (scriptsOf(dir).build !== undefined) steps.push({ dir, kind: "build", ...(waits === undefined ? {} : { after: waits.build }) })
    }
    const prepareCli = (): void => {
        for (const dir of plan.cliBuild) prepare(dir, plan.cliWaits?.[dir])
    }
    const own = (dir: string): void => {
        const scripts = scriptsOf(dir)
        const tested = dir === CLI_DIR || scripts.test !== undefined
        // What the package's own `npm test` runs of these is run here, once, as a step with a verdict of its own; the test step runs the rest.
        const split = tested && dir !== CLI_DIR ? splitTest(scripts) : undefined
        if (scripts.typecheck !== undefined) steps.push({ dir, kind: "typecheck" })
        if (dir !== CLI_DIR && scripts.build !== undefined) steps.push({ dir, kind: "declarations" })
        if (scripts.lint !== undefined) steps.push({ dir, kind: "lint" })
        if (tested && split?.rest !== "") steps.push({ dir, kind: "test" })
    }
    const check = (args: LightGate): void => {
        steps.push({ dir: ".", kind: "check", args })
    }
    if (light.length > 0) {
        prepareCli()
        light.forEach(check)
    }
    for (const pkg of plan.packages) {
        for (const dir of pkg.build) prepare(dir, pkg.waits?.[dir])
        own(pkg.dir)
    }
    prepareCli()
    own(CLI_DIR)
    closing.forEach(check)
    return steps
}

/** The names the jobs of CI's light gates have in a run, one for each job of the list. Pure. */
export const ciGateJobs = (workflow: string): string[] => gatesIn(workflow).map((gate) => `gate (${gate.scope}) ${gate.gate}`)

/** The step as the plan in the gate's log names it: with the label and the kind of the run it starts, `judge` when it starts none. */
export const plannedStep = (step: GateStep): PlannedStep => {
    const id = [step.kind, step.dir, ...(step.args ?? [])].join(" ")
    const npm = (kind: string, script: string): PlannedStep => ({ id, label: npmLabel(script, step.dir), kind })
    if (step.kind === "install") return { id, label: `npm ci ${step.dir}`, kind: "install" }
    if (step.kind === "build") return npm("build", "build")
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
    readonly head: string
    readonly summary: readonly string[]
    readonly steps: readonly (GateStep & { readonly ok: StepOutcome })[]
    readonly findings: readonly GateFinding[]
    readonly verdict: "green" | "red"
}

/** A failed test in `node --test` output: a TAP `not ok N - <name>` line, or a spec reporter `✖ <name> (<ms>)` line. */
const TAP_FAIL = /^\s*not ok \d+ - (.+?)\s*(?:#.*)?$/
const SPEC_FAIL = /^\s*✖ (.+?)(?: \([\d.]+m?s\))?\s*$/
/** Spec reporter headings that are not tests. */
const NOT_A_TEST = /^(?:failing tests:?|fail(?:ed)? \d+)$/i
/**
 * The budget of a red step's finding (FINDING_CHARS, what `lane gate` reads back): at most NAMED_FAILURES names, each cut at NAME_CHARS, on a
 * names line cut at NAMES_CHARS; then the run's last TAIL_LINES lines, each cut at TAIL_LINE_CHARS. The caps add up below the budget, so a long
 * names line never pushes the last lines out: all TAIL_LINES of them always fit.
 */
const NAMED_FAILURES = 8
const NAME_CHARS = 120
const NAMES_CHARS = 480
const TAIL_LINE_CHARS = 120
const FINDING_CHARS = 2400
/** A red typecheck names its first SHOWN_ERRORS errors, each cut at ERROR_CHARS: the later ones often follow from them. */
const SHOWN_ERRORS = 10
const ERROR_CHARS = 200

/** `text` cut to `most` characters, marked with an ellipsis when it was cut. Pure. */
const cut = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1)}…`)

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

/** An error of the TypeScript compiler. */
const COMPILER_ERROR = /\berror TS\d+:/u

/** What a red step that is no test says of itself, without the `> ` lines npm writes above a script: the first errors of the compiler where it names any, else its first line and its last ones. Pure. */
const failureLines = (head: string, output: string): string[] => {
    const lines = output.split(/\r?\n/).filter((line) => line.trim() !== "" && !line.startsWith("> "))
    const errors = lines.filter((line) => COMPILER_ERROR.test(line))
    if (errors.length > 0) return [`${head}: ${String(errors.length)} compiler error(s)${errors.length > SHOWN_ERRORS ? `, the first ${String(SHOWN_ERRORS)}` : ""}`, ...errors.slice(0, SHOWN_ERRORS).map((line) => cut(line.trim(), ERROR_CHARS))]
    const [first = "it said nothing", ...rest] = lines
    return [`${head}: ${cut(first, NAMES_CHARS)}`, ...rest.slice(-TAIL_LINES).map((line) => cut(line.trimEnd(), TAIL_LINE_CHARS))]
}

/** The message of a red step: what broke on its first line, and the lines that say why after it (a red test's are the run's last). Pure. */
export const failureMessage = (step: GateStep, output: string): string => {
    const head = `${step.kind}${step.args === undefined ? "" : ` ${step.args.join(" ")}`} in ${step.dir} failed`
    if (step.kind !== "test") return failureLines(head, output).join("\n").slice(0, FINDING_CHARS)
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
    return [`${head}: ${named}`, ...tail].join("\n").slice(0, FINDING_CHARS)
}

/**
 * The folders a gate must install and build for the steps that run: for every step that is not reused (`reused[i]`), the build order of its folder (a
 * package's, the CLI's), and the CLI's for the light gates, which run its build. An install or build
 * of a folder outside this set is only preparation nobody needs (its own build verdict reused), so the gate skips it. Pure.
 */
export const neededFolders = (steps: readonly GateStep[], reused: readonly boolean[], plan: Pick<Affected, "packages" | "cliBuild">): Set<string> => {
    const orders = new Map([...plan.packages.map((pkg) => [pkg.dir, pkg.build] as const), [CLI_DIR, plan.cliBuild] as const])
    const orderOf = (dir: string): readonly string[] => orders.get(dir) ?? [dir]
    const needed = new Set<string>()
    steps.forEach((step, index) => {
        if (step.kind === "install" || reused[index] === true) return
        // `check esm-dist` loads every package from its built dist: all of them are built before it, whatever the cache already proves
        const dirs = step.kind === "check" ? [...plan.cliBuild, ...(step.args?.includes("esm-dist") === true ? plan.packages.flatMap((pkg) => pkg.build) : [])] : orderOf(step.dir)
        for (const dir of dirs) needed.add(dir)
    })
    return needed
}

/** What the harness check cache answers and keeps while a gate runs. */
export interface GateCache {
    /** Why the committed records are trusted, or not. */
    readonly line: string
    readonly forged: readonly GateFinding[]
    /** Whether a green record proves a step for this tree; or which of its spec files must run; or which folders must be built before that can be said. */
    readonly answer: (step: GateStep) => Answer
    /** Whether the built files of a build step now lie on the disk, taken from the store of this machine (build-store.ts): the step then runs nothing. */
    readonly restored: (step: GateStep) => Promise<boolean>
    /** Stores what a build step that ran green wrote, once its record is taken. Answers a line to say when it could not. */
    readonly keep: (step: GateStep) => Promise<string | undefined>
    /** `dir` is built from this tree. */
    readonly built: (dir: string) => void
    /** What a step that ran came to, with the folder its processes wrote their notes to. */
    /** `specs`: the spec files it was asked for, all of them without. The answer says why a green end is no verdict: a spec file was asked for and no process of it ran. */
    readonly ran: (step: GateStep, ok: boolean, notes: string, specs?: readonly string[]) => string | undefined
    /** The record of every step that ran green or stands. */
    readonly kept: () => Promise<readonly HarnessRecord[]>
    /** Writes the records the tree lacks, and takes away those a red step contradicts. */
    readonly record: () => Promise<{ readonly files: readonly string[]; readonly contradicted: readonly GateFinding[] }>
}

const isPreparation = (step: GateStep): boolean => step.kind === "install" || step.kind === "build"
const RUN_ALL: Answer = { state: "moved", units: [""] }

/**
 * How many installs and builds of one gate are started at once: an install mostly waits for the registry, and a CI runner has four cores. What runs of them is still the
 * pool's to say (cli/src/shared/heavy/pool.ts).
 */
export const PREPARED_AT_ONCE = 4

/** Runs what it is given, `width` of them at most at a time, in the order they asked. */
const limited = (width: number): (<T>(work: () => Promise<T>) => Promise<T>) => {
    let running = 0
    const waiting: (() => void)[] = []
    return async <T>(work: () => Promise<T>): Promise<T> => {
        if (running >= width) await new Promise<void>((resolve) => waiting.push(resolve))
        else running += 1
        try {
            return await work()
        } finally {
            const next = waiting.shift()
            if (next === undefined) running -= 1
            else next()
        }
    }
}

/** The order a folder is prepared in: its own build order, else the part of another's that leads to it. */
const orderIn = (plan: Pick<Affected, "packages" | "cliBuild">, dir: string): readonly string[] => {
    const own = dir === CLI_DIR ? plan.cliBuild : plan.packages.find((pkg) => pkg.dir === dir)?.build
    if (own !== undefined) return own
    const order = plan.packages.find((pkg) => pkg.build.includes(dir))?.build ?? [dir]
    return order.slice(0, order.indexOf(dir) + 1)
}

/** One gate over its steps: what is prepared, what is broken, and how each step ended. */
class GateRun {
    readonly outcomes: (GateStep & { ok: StepOutcome })[] = []
    readonly failures: (GateFinding | undefined)[] = []
    readonly #root: string
    readonly #plan: Pick<Affected, "packages" | "cliBuild">
    readonly #steps: readonly GateStep[]
    readonly #scriptsOf: (dir: string) => Readonly<Record<string, string>>
    readonly #run: StepRunner
    readonly #say: (line: string) => void
    readonly #cache: GateCache | undefined
    readonly #broken = new Set<string>()
    /** The folders whose install and build are under way or done, and those done. */
    readonly #preparing = new Map<string, Promise<void>>()
    readonly #prepared = new Set<string>()
    readonly #slot = limited(PREPARED_AT_ONCE)
    /** The typechecks under way: each reads what its folder and the packages of its build order built before it, and writes nothing, so they run together (cli/src/shared/heavy/pool.ts bounds them). */
    readonly #pending: Promise<void>[] = []

    constructor(root: string, plan: Pick<Affected, "packages" | "cliBuild">, steps: readonly GateStep[], scriptsOf: (dir: string) => Readonly<Record<string, string>>, run: StepRunner, say: (line: string) => void, cache: GateCache | undefined) {
        this.#root = root
        this.#plan = plan
        this.#steps = steps
        this.#scriptsOf = scriptsOf
        this.#run = run
        this.#say = say
        this.#cache = cache
    }

    async #execute(index: number, step: GateStep, specs?: readonly string[]): Promise<void> {
        if (step.kind === "build" && (await this.#cache?.restored(step)) === true) {
            this.#say(`build ${step.dir}: the built files of an equal build, from the store of this machine`)
            this.outcomes[index] = { ...step, ok: "reused" }
            this.#cache?.built(step.dir)
            return
        }
        this.#say(`${step.kind} ${step.dir}${step.args === undefined ? "" : ` (${step.args.join(" ")})`}${specs === undefined ? "" : `: ${String(specs.length)} spec file(s) read something that changed`}`)
        const notes = this.#cache !== undefined && recordOf(step) !== undefined ? mkdtempSync(join(tmpdir(), "starci-reads-")) : undefined
        try {
            const run = await this.#run(this.#root, step, { notes, specs, scripts: this.#scriptsOf(step.dir) })
            const silent = notes === undefined ? undefined : this.#cache?.ran(step, run.ok, notes, specs)
            const result = silent === undefined ? run : { ok: false, output: `${run.output}\n${silent}` }
            this.outcomes[index] = { ...step, ok: result.ok }
            if (!result.ok) this.failures[index] = { level: "error", code: codeOf(step), path: step.dir, message: failureMessage(step, result.output) }
            if (step.kind === "build" && result.ok) {
                this.#cache?.built(step.dir)
                const unstored = await this.#cache?.keep(step)
                if (unstored !== undefined) this.#say(unstored)
            }
        } finally {
            if (notes !== undefined) rmSync(notes, { recursive: true, force: true })
        }
    }

    /** The folders the install or the build waits for: what the plan says of it, else every folder of its build order that the steps prepare before it. */
    #waitsOf(step: GateStep): readonly string[] {
        if (step.after !== undefined) return step.after
        const folders = [...new Set(this.#steps.filter(isPreparation).map((each) => each.dir))]
        const order = orderIn(this.#plan, step.dir)
        return folders.slice(0, folders.indexOf(step.dir)).filter((dir) => order.includes(dir))
    }

    /** Whether the install or the build must not run: it waits for a red folder, or, where the plan says nothing of its waits, its build order holds one. */
    #isStopped(step: GateStep): boolean {
        if (this.#broken.has(step.dir)) return true
        return step.after === undefined ? this.isBlocked(step.dir) : step.after.some((dir) => this.#broken.has(dir))
    }

    /** The install and then the build of one folder, each as soon as what it waits for is prepared. */
    async #prepareFolder(folder: string): Promise<void> {
        await inOrder(this.#steps.map((step, index) => ({ step, index })).filter(({ step }) => step.dir === folder && isPreparation(step)), async ({ step, index }) => {
            await Promise.all(this.#waitsOf(step).map((dir) => this.#prepareOnce(dir)))
            await this.#slot(async () => {
                if (this.#isStopped(step)) {
                    this.outcomes[index] = { ...step, ok: "skipped" }
                    this.#broken.add(folder)
                    return
                }
                await this.#execute(index, step)
                if (this.outcomes[index]?.ok === false) this.#broken.add(folder)
            })
        })
        this.#cache?.built(folder)
        this.#prepared.add(folder)
    }

    #prepareOnce(folder: string): Promise<void> {
        const known = this.#preparing.get(folder)
        if (known !== undefined) return known
        const started = this.#prepareFolder(folder)
        this.#preparing.set(folder, started)
        return started
    }

    /** Installs and builds `dir` and all it is built on, each once and side by side where none waits for another; what waits for a red one is skipped. */
    async prepare(dir: string): Promise<void> {
        await Promise.all(orderIn(this.#plan, dir).map((folder) => this.#prepareOnce(folder)))
    }

    /**
     * The installs and builds that stand together in the steps: each is judged once those it waits for are, as one after another would judge it, and runs
     * beside the others.
     */
    async runPreparation(batch: readonly { readonly step: GateStep; readonly index: number }[]): Promise<void> {
        const judged = new Map<string, Promise<void>>()
        for (const { step, index } of batch) {
            const before = [...this.#waitsOf(step), step.dir].flatMap((dir) => judged.get(dir) ?? [])
            judged.set(step.dir, Promise.all(before).then(() => this.runStep(index, step)))
        }
        await Promise.all(judged.values())
    }

    /** Whether the install or build of the folder, or of one it is built on, is red. */
    isBlocked(dir: string): boolean {
        return orderIn(this.#plan, dir).some((each) => this.#broken.has(each))
    }

    /** What the cache says of a step, after the builds it asks for. */
    async #answer(step: GateStep): Promise<Answer> {
        if (this.#cache === undefined || recordOf(step) === undefined) return RUN_ALL
        let answer = this.#cache.answer(step)
        // Each turn builds a folder that was not built before it, so it ends.
        while (answer.state === "ask") {
            const missing = answer.nodes.filter((node) => !this.#prepared.has(node))
            if (missing.length === 0) return RUN_ALL
            await Promise.all(missing.map((node) => this.prepare(node)))
            answer = this.#cache.answer(step)
        }
        return answer
    }

    async runStep(index: number, step: GateStep): Promise<void> {
        if (step.kind === "install") {
            // An install is only preparation: with a cache it waits until something needs it.
            if (this.#cache === undefined) await this.prepare(step.dir)
            return
        }
        const answer = await this.#answer(step)
        if (step.kind === "build") {
            if (answer.state !== "stands") await this.prepare(step.dir)
            return
        }
        if (answer.state === "stands") {
            this.outcomes[index] = { ...step, ok: "reused" }
            return
        }
        await inOrder(step.kind === "check" ? checkFolders(step, this.#plan) : [step.dir], (dir) => this.prepare(dir))
        if (step.kind === "check" ? this.isBlocked(CLI_DIR) : this.isBlocked(step.dir)) {
            this.outcomes[index] = { ...step, ok: "skipped" }
            return
        }
        const specs = answer.state === "moved" && !answer.units.includes("") ? answer.units : undefined
        if (step.kind === "typecheck") this.#pending.push(this.#execute(index, step))
        else await this.#execute(index, step, specs)
    }

    skip(index: number, step: GateStep): void {
        this.outcomes[index] = { ...step, ok: "skipped" }
    }

    /** Waits for what still runs, whatever became of the rest. */
    async settle(): Promise<void> {
        await Promise.allSettled([...this.#preparing.values(), ...this.#pending])
    }

    /** Every step with its end: a preparation nothing asked for was not needed. */
    async finish(): Promise<void> {
        await Promise.all(this.#pending)
        this.#steps.forEach((step, index) => { this.outcomes[index] ??= { ...step, ok: "reused" } })
    }
}

/** The steps in their order, the installs and builds that stand next to each other in one batch, every other step alone. */
const batchesOf = (steps: readonly GateStep[]): { readonly step: GateStep; readonly index: number }[][] => {
    const batches: { readonly step: GateStep; readonly index: number }[][] = []
    steps.forEach((step, index) => {
        const last = batches.at(-1)
        if (last?.[0] !== undefined && isPreparation(step) && isPreparation(last[0].step)) last.push({ step, index })
        else batches.push([{ step, index }])
    })
    return batches
}

/** The folders a light gate needs built: the CLI it is a verb of, and for `check esm-dist`, which loads every package from its built dist, all of them. */
const checkFolders = (step: GateStep, plan: Pick<Affected, "packages" | "cliBuild">): string[] => [CLI_DIR, ...(step.args?.includes("esm-dist") === true ? plan.packages.map((pkg) => pkg.dir) : [])]

/**
 * Runs the steps in order. A red install or build of a folder skips every later step in that folder and in each package whose build order needs it,
 * since they would only repeat its failure; every other step still runs, so one gate names every red folder at once. A red light gate skips every
 * step after the light gates: the landing is refused already, and it is refused in seconds; with `everyStep` (the run that proves the records)
 * the rest runs all the same. With a `cache` a step a green record proves for the tree reports `reused` and runs nothing, a test step runs the
 * spec files that read something that changed, and a folder is installed and built when a step that runs needs it, or when only its built files
 * can say whether a record still holds.
 */
export const runHarnessGate = (root: string, plan: Affected, scriptsOf: (dir: string) => Readonly<Record<string, string>>, light: readonly LightGate[], run: StepRunner = runStep, say: (line: string) => void = () => undefined, cache?: GateCache, planned: (steps: readonly PlannedStep[]) => void = () => undefined, everyStep = false, closing: readonly LightGate[] = []): Promise<HarnessGate> =>
    runGateSteps(root, plan, harnessGateSteps(plan, scriptsOf, light, closing), scriptsOf, run, say, cache, planned, everyStep, closing)

/** Runs the steps given, as `runHarnessGate` runs all of them: the whole gate, or the part of it one job of CI takes (`check job`). */
export const runGateSteps = async (root: string, plan: Affected, steps: readonly GateStep[], scriptsOf: (dir: string) => Readonly<Record<string, string>>, run: StepRunner = runStep, say: (line: string) => void = () => undefined, cache?: GateCache, planned: (steps: readonly PlannedStep[]) => void = () => undefined, everyStep = false, closing: readonly LightGate[] = []): Promise<HarnessGate> => {
    // The gate's log names what is to run before the first of it starts: a proven step, and the preparation only such steps need, are not in it.
    const proven = steps.map((step) => cache !== undefined && recordOf(step) !== undefined && cache.answer(step).state === "stands")
    const needed = neededFolders(steps, proven, plan)
    planned(steps.filter((step, index) => (isPreparation(step) ? needed.has(step.dir) : proven[index] !== true)).map(plannedStep))
    const gate = new GateRun(root, plan, steps, scriptsOf, run, say, cache)
    let refusedEarly = false
    try {
        await inOrder(batchesOf(steps), async (batch) => {
            const [first] = batch
            if (first === undefined) return
            const { step, index } = first
            if (refusedEarly && (step.kind !== "check" || closing.includes(step.args ?? []))) {
                // What was prepared for the light gates keeps the end it had.
                for (const each of batch) if (gate.outcomes[each.index] === undefined) gate.skip(each.index, each.step)
                return
            }
            if (isPreparation(step)) {
                await gate.runPreparation(batch)
                return
            }
            await gate.runStep(index, step)
            if (!everyStep && step.kind === "check" && gate.outcomes[index]?.ok === false) refusedEarly = true
        })
    } finally {
        await gate.settle()
    }
    await gate.finish()
    const findings = gate.failures.filter((each): each is GateFinding => each !== undefined)
    return { head: plan.head, summary: plan.summary, steps: gate.outcomes, findings, verdict: findings.length === 0 ? "green" : "red" }
}

/** What a step read that nothing watches: the check of the built declarations, which runs in the gate itself and reads all a build wrote to `dist`, and `check esm-dist` (built-packages.ts). */
const declaredReads = (inputs: readonly string[]): ReadonlyMap<string, OwnerReads> => new Map([["", { inputs: new Set(inputs), unnamed: [] }]])

/**
 * Why a test step that ended green gave no verdict: node ends green too when no file matches. Undefined for a step of one verdict, and for one nobody watched. A part of the
 * files (`isPart`) is judged by those that ran: what the others are is its command's to say, and each of them has no verdict. Pure.
 */
const unjudged = (asked: AskedStep, specs: readonly string[] | undefined, reads: ReadonlyMap<string, OwnerReads>, isPart: boolean): string | undefined => {
    if (asked.specs === undefined || asked.specs === "built" || reads.size === 0) return undefined
    if (asked.specs.length === 0) return "not judged: no spec file matches the pattern of its test script"
    const wanted = specs ?? asked.specs
    if (isPart) return wanted.some((spec) => reads.has(spec)) ? undefined : "not judged: no spec file of this part ran"
    const silent = wanted.filter((spec) => !reads.has(spec))
    return silent.length === 0 ? undefined : `not judged: ${silent.join(", ")} did not run`
}

/** Records of another place than the work tree, which whoever hands them in has judged: what the green ci run of this very commit wrote (judged-run.ts), or, in a job of CI, those of the trusted base. */
export interface GivenRecords {
    /** Record files by repository path. */
    readonly files: ReadonlyMap<string, string>
    readonly from: string
}

/**
 * Opens the harness check cache for a gate over `root` (contexts/work/lane.md): the committed records, each checked (an edited or malformed record is a
 * HARNESS_CHECK_CACHE_FORGED finding and is never reused). A gate trusts the work tree's records, as an app's host run does; the `release` gate, whose
 * verdict goes to npm, trusts them while the nightly verify (`cache-verify.yml`) is green or has not run, and, when it is red only because
 * steps did not verify, all but those steps and their dependents (`trustOf`); `--fresh` trusts none. Every cached step that ran green writes its record, and a step that ran red while a committed record says it is green is a
 * FORGED finding, its record removed. Built files are taken from and put in the store of this machine only when the records are trusted and neither
 * `--fresh` nor `--release` asks for a verdict: such a run builds for real. `given` are records from elsewhere, checked for an edit like the others and believed beside them, but by an install that is another tree's; `isPart` says that the
 * test step takes a part of the spec files.
 */
export const openGateCache = async (root: string, plan: Pick<Affected, "graph">, release: boolean, fresh: boolean, head: string, scriptsOf: (dir: string) => Readonly<Record<string, string>>, runs: () => Promise<VerifyRun[] | undefined> = () => listVerifyRuns(root), verdict: (run: VerifyRun) => Promise<string | undefined> = (run) => readRunVerdict(root, run), given?: GivenRecords, isPart = false): Promise<GateCache> => {
    const p = await loadPrimitives()
    const book = bookOf(readTreeFiles(root), p)
    const brought = bookOf(given?.files ?? new Map(), p)
    const everything = (reason: string): Trust => ({ trusted: true, reason, distrusted: () => false })
    const foreign = foreignInstall(root, plan.graph.map((node) => node.dir))
    const trust: Trust = foreign !== undefined ? { trusted: false, reason: `${foreign}: this install is another tree's, so no record is read or written and every step runs`, distrusted: () => true } : fresh ? { trusted: false, reason: "--fresh: every step runs", distrusted: () => true } : release ? await trustOf(await runs(), head, verdict) : everything("the work tree's records")
    // What the gate may rest on; and what the records claim, to hold it against a step that runs red.
    const believed = (each: Book): Book => ({ ...each, records: new Map([...each.records].map(([key, records]) => [key, records.filter((record) => trust.trusted && !trust.distrusted(record.path, record.step))])) })
    const trusted = joined(believed(book), foreign === undefined ? brought : believed(brought))
    const [judge, claims] = await openJudges(root, plan.graph, [trusted, joined(book, brought)], true)
    if (judge === undefined || claims === undefined) throw new Error("a book without a judge")
    const stored = trust.trusted && !fresh && !release
    const storeKey = (dir: string): string | undefined => {
        const read = judge.buildOf(dir)
        return read === undefined ? undefined : buildKey(dir, read)
    }
    const before = new Map<string, Before>()
    const onDisk = new Set<string>()
    let loads: readonly string[] | undefined
    const asked = (step: GateStep, by: Judge): AskedStep | undefined => {
        const kept = recordOf(step)
        if (kept === undefined) return undefined
        if (kept === LOADS) return { ...LOADS, declared: (loads ??= loadReads(root, by.tree)) }
        const scripts = scriptsOf(step.dir)
        const specs = step.kind === "test" ? specsOf(step.dir, scripts, by.tree) : undefined
        return { ...kept, specs: specs === "built" && onDisk.has(step.dir) ? builtSpecs(root, step.dir, scripts) : specs }
    }
    const green = new Map<string, HarnessRecord>()
    const red: StepRef[] = []
    const reused = new Map<string, AskedStep>()
    const contradicted: GateFinding[] = []
    /** What ran green, and the one record of each step that stands: a build that ran again and wrote the same files has a new record, and what rests on it names that one now. */
    const kept = async (): Promise<readonly HarnessRecord[]> => {
        const now = await openTree(root, plan.graph)
        return [...green.values(), ...[...reused.values()].map((ask) => judge.renewed(ask))].filter((record) => readsHold(record, judge.tree, now))
    }
    return {
        line: given === undefined ? trust.reason : `${trust.reason}; beside them the records of ${given.from}`,
        forged: [...book.forged, ...brought.forged.map((finding) => ({ ...finding, message: `${finding.message} (${given?.from ?? ""})` }))],
        answer: (step) => {
            const ask = asked(step, judge)
            if (ask === undefined) return RUN_ALL
            const answer = judge.answer(ask)
            if (answer.state === "stands") reused.set(`${ask.step} ${ask.dir}`, ask)
            return answer
        },
        restored: async (step) => {
            if (!stored) return false
            const key = storeKey(step.dir)
            if (key !== undefined && (await restore(root, step.dir, key))) return true
            before.set(step.dir, await lookBefore(root, step.dir))
            return false
        },
        keep: async (step) => {
            const record = green.get(`${CACHED_STEPS.build} ${step.dir}`)
            const seen = before.get(step.dir)
            const key = record !== undefined ? storeKey(step.dir) : undefined
            // A source edited since the gate opened may be in the built files and is not in the key: nothing is stored then.
            if (seen === undefined || key === undefined || record === undefined || !readsHold(record, judge.tree, await openTree(root, plan.graph))) return undefined
            return keep(root, step.dir, key, seen)
        },
        built: (dir) => {
            onDisk.add(dir)
            judge.built(dir)
            claims.built(dir)
        },
        ran: (step, ok, notes, specs) => {
            const ask = asked(step, judge)
            if (ask === undefined) return undefined
            const name = `${ask.step} ${ask.dir}`
            reused.delete(name)
            if (ok) {
                const reads = ask.declared !== undefined ? declaredReads(ask.declared) : step.kind === "declarations" ? declaredReads([`Ot ${step.dir}/dist`]) : ownerReads(notes, { root, tree: judge.tree, dir: step.dir })
                const silent = unjudged(ask, specs, reads, isPart)
                if (silent !== undefined) return silent
                const record = judge.record(ask, reads)
                if (record === undefined) return undefined
                judge.take(record)
                green.set(name, record)
                return undefined
            }
            if (claims.answer(ask).state !== "stands") return undefined
            red.push({ dir: ask.dir, step: ask.step })
            contradicted.push({ level: "error", code: FORGED, path: step.dir, message: `the committed record of ${step.dir} ${ask.step} says green for all this step reads, and the step ran red: the record was forged or the step is not deterministic` })
            return undefined
        },
        kept,
        record: async () => {
            if (foreign !== undefined) return { files: [], contradicted }
            const missing = (await kept()).filter((record) => [...green.values()].includes(record) || !isIn(book, record))
            return { files: await writeRecords(root, missing, red, plan.graph), contradicted }
        },
    }
}
