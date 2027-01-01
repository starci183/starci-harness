import { parse } from "yaml"
import { z } from "zod"
import type { PlannedStep } from "../process/index.js"
import { Refusal } from "../errors.js"
import { inOrder } from "../sequential.js"
import type { Affected, Waits } from "./affected.js"
import { CLI_DIR, CLI_TESTS, codeOf, npmLabel, runStep, TAIL_LINES } from "./check-steps.js"
import type { GateStep, StepRunner } from "./check-steps.js"
import { splitTest } from "./test-script.js"

/*
 * The harness's own gate, the harness counterpart of `app check`: one level, the same at a lane's landing and in CI. CI's light gates run first, once the
 * tree's CLI is built; then every package of the plan and the CLI are installed, built, typechecked, linted and tested; `check esm-dist` closes it, loading every
 * built package. Every step runs: nothing a gate judged before is believed.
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

/** The gate CI's list does not hold, run last by every gate: it loads every back-end package from its built dist, so it needs all of them built when it runs. */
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
        // What the package's own `npm test` runs of these is run here, once, as a step of its own; the test step runs the rest.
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

/** How one step ended: green or red, or skipped behind a red build. */
export type StepOutcome = boolean | "skipped"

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

const isPreparation = (step: GateStep): boolean => step.kind === "install" || step.kind === "build"

/**
 * How many installs and builds of one gate are started at once: an install mostly waits for the registry, and a CI runner has four cores. An
 * install that is only linked from the cache starts no process, so the door alone would not bound them.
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
    readonly #broken = new Set<string>()
    /** The folders whose install and build are under way or done. */
    readonly #preparing = new Map<string, Promise<void>>()
    readonly #slot = limited(PREPARED_AT_ONCE)
    /** The typechecks under way: each reads what its folder and the packages of its build order built before it, and writes nothing, so they run together (cli/src/shared/process/turns.ts bounds them). */
    readonly #pending: Promise<void>[] = []

    constructor(root: string, plan: Pick<Affected, "packages" | "cliBuild">, steps: readonly GateStep[], scriptsOf: (dir: string) => Readonly<Record<string, string>>, run: StepRunner, say: (line: string) => void) {
        this.#root = root
        this.#plan = plan
        this.#steps = steps
        this.#scriptsOf = scriptsOf
        this.#run = run
        this.#say = say
    }

    async #execute(index: number, step: GateStep): Promise<void> {
        this.#say(`${step.kind} ${step.dir}${step.args === undefined ? "" : ` (${step.args.join(" ")})`}`)
        const result = await this.#run(this.#root, step, { scripts: this.#scriptsOf(step.dir) })
        this.outcomes[index] = { ...step, ok: result.ok }
        if (!result.ok) this.failures[index] = { level: "error", code: codeOf(step), path: step.dir, message: failureMessage(step, result.output) }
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

    async runStep(index: number, step: GateStep): Promise<void> {
        if (isPreparation(step)) {
            await this.prepare(step.dir)
            return
        }
        await inOrder(step.kind === "check" ? checkFolders(step, this.#plan) : [step.dir], (dir) => this.prepare(dir))
        if (step.kind === "check" ? this.isBlocked(CLI_DIR) : this.isBlocked(step.dir)) {
            this.outcomes[index] = { ...step, ok: "skipped" }
            return
        }
        if (step.kind === "typecheck") this.#pending.push(this.#execute(index, step))
        else await this.#execute(index, step)
    }

    skip(index: number, step: GateStep): void {
        this.outcomes[index] = { ...step, ok: "skipped" }
    }

    /** Waits for what still runs, whatever became of the rest. */
    async settle(): Promise<void> {
        await Promise.allSettled([...this.#preparing.values(), ...this.#pending])
    }

    /** Waits for the typechecks: one that threw throws here. */
    async finish(): Promise<void> {
        await Promise.all(this.#pending)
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
 * step after the light gates: the landing is refused already, and it is refused in seconds.
 */
export const runHarnessGate = (root: string, plan: Affected, scriptsOf: (dir: string) => Readonly<Record<string, string>>, light: readonly LightGate[], run: StepRunner = runStep, say: (line: string) => void = () => undefined, planned: (steps: readonly PlannedStep[]) => void = () => undefined, closing: readonly LightGate[] = []): Promise<HarnessGate> =>
    runGateSteps(root, plan, harnessGateSteps(plan, scriptsOf, light, closing), scriptsOf, run, say, planned, closing)

/** Runs the steps given, as `runHarnessGate` runs all of them: the whole gate, or the part of it one job of CI takes (`check job`). */
export const runGateSteps = async (root: string, plan: Affected, steps: readonly GateStep[], scriptsOf: (dir: string) => Readonly<Record<string, string>>, run: StepRunner = runStep, say: (line: string) => void = () => undefined, planned: (steps: readonly PlannedStep[]) => void = () => undefined, closing: readonly LightGate[] = []): Promise<HarnessGate> => {
    // The gate's log names what is to run before the first of it starts.
    planned(steps.map(plannedStep))
    const gate = new GateRun(root, plan, steps, scriptsOf, run, say)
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
            if (step.kind === "check" && gate.outcomes[index]?.ok === false) refusedEarly = true
        })
    } finally {
        await gate.settle()
    }
    await gate.finish()
    const findings = gate.failures.filter((each): each is GateFinding => each !== undefined)
    return { head: plan.head, summary: plan.summary, steps: gate.outcomes, findings, verdict: findings.length === 0 ? "green" : "red" }
}
