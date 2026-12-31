import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { asToolRun, run as runHeavy } from "../heavy/index.js"
import { captureTool } from "../exec.js"
import { installPackage, tail } from "../packages/packages.js"
import { inOrder } from "../sequential.js"
import { READS_FOLDER, READS_ROOT, withRecorder } from "./read-names.js"
import { splitTest, testCommands } from "./test-script.js"

/** One step of the gate: where it runs and what it runs. */
export interface GateStep {
    readonly dir: string
    readonly kind: "install" | "build" | "typecheck" | "declarations" | "lint" | "test" | "check"
    /** A `check` step: the CLI verb CI's gates job runs (`check shape`, `contexts anchor`, ...). */
    readonly args?: readonly string[]
    /** An install or a build: the folders whose preparation it waits for (affected.ts `Waits`); without them it waits for the folder prepared before. */
    readonly after?: readonly string[]
}

export const CLI_DIR = "cli"

/** How one step ran: green, or red with the output that says why. */
export interface StepRun {
    readonly ok: boolean
    readonly output: string
}

/** How the gate wants a step run. */
export interface StepOptions {
    /** An empty folder the processes of the step write down what they read in (read-trace.ts); without it nothing is recorded. */
    readonly notes?: string | undefined
    /** The spec files that must run, by repository path, of a test step that keeps a verdict for each; without them all of them do. */
    readonly specs?: readonly string[] | undefined
    /** The scripts of the folder. */
    readonly scripts?: Readonly<Record<string, string>> | undefined
    /** The command of the part of a package's spec files this machine takes; it runs instead of all of them, and of `specs`. */
    readonly part?: string | undefined
}

/** The seam a spec replaces: runs one step in the repository `root`. */
export type StepRunner = (root: string, step: GateStep, options?: StepOptions) => Promise<StepRun>

/** What loads the recorder into every Node process of a step. */
const recorder = (root: string, notes: string | undefined): Readonly<Record<string, string>> =>
    notes === undefined ? {} : { [READS_FOLDER]: notes, [READS_ROOT]: root, NODE_OPTIONS: withRecorder(process.env.NODE_OPTIONS) }

export const npmLabel = (script: string, dir: string): string => `release gate: npm run ${script} ${dir}`
export const CLI_TESTS = "release gate: the CLI's tests"
/** How many spec files of the CLI run at once: a runner of CI has its four cores to itself (publish.yml runs them so too), a computer of ours is shared. Pure over its argument. */
export const cliSpecsAtOnce = (env: NodeJS.ProcessEnv = process.env): number => (env.CI === "true" ? 4 : 2)

const npmStep = async (root: string, dir: string, kind: "tsc" | "eslint" | "test" | "build", script: string, notes: string | undefined, argv: readonly string[] = ["npm", "run", script]): Promise<StepRun> => {
    const folder = join(root, dir)
    const run = asToolRun(await runHeavy({ kind, label: npmLabel(script, dir), cwd: folder, argv, env: recorder(root, notes) }))
    // A test run and a typecheck hand back their whole output: the names of the failed tests and the first errors sit anywhere in it, and failureMessage keeps what says why.
    return { ok: run.exitCode === 0, output: kind === "test" || kind === "tsc" ? [run.stdout, run.stderr].join("\n") : tail(run.stdout, run.stderr) }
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
export const runStep: StepRunner = async (root, step, { notes, specs, scripts, part } = {}) => {
    const folder = join(root, step.dir)
    try {
        if (step.kind === "install") {
            // The siblings the CLI is installed on come before it in the gate's order, so they are built when it is reached.
            await installPackage({ name: step.dir, folder }, undefined, step.dir === CLI_DIR)
            return { ok: true, output: "" }
        }
        if (step.kind === "build") return await npmStep(root, step.dir, "build", "build", notes)
        if (step.kind === "typecheck") return await npmStep(root, step.dir, "tsc", "typecheck", notes)
        if (step.kind === "declarations") {
            const hits = tsSpecifierDeclarations(folder)
            return { ok: hits.length === 0, output: hits.length === 0 ? "" : `a built declaration imports a .ts specifier: ${hits.slice(0, 10).join(", ")}` }
        }
        if (step.kind === "lint") return await npmStep(root, step.dir, "eslint", "lint", notes)
        if (step.kind === "test" && step.dir === CLI_DIR) {
            const run = asToolRun(await runHeavy({ kind: "test", label: CLI_TESTS, cwd: folder, argv: [process.execPath, "--import", "../.github/scripts/spec-temp.mts", "--test", `--test-concurrency=${String(cliSpecsAtOnce())}`, ...(specs === undefined ? ["dist/**/*.test.js"] : specs.map((file) => file.slice(CLI_DIR.length + 1)))], env: recorder(root, notes) }))
            return { ok: run.exitCode === 0, output: tail(run.stdout, run.stderr) }
        }
        if (step.kind === "test") {
            if (part !== undefined) return await npmStep(root, step.dir, "test", "test", notes, ["npm", "exec", "-c", part])
            const split = scripts === undefined ? undefined : splitTest(scripts)
            // The parts of `npm test` that are steps of the gate have run as such: what is left runs as npm runs a script.
            if (split === undefined) return await npmStep(root, step.dir, "test", "test", notes)
            const runs: StepRun[] = []
            await inOrder(testCommands(split, step.dir, specs), async (command) => { runs.push(await npmStep(root, step.dir, "test", "test", notes, ["npm", "exec", "-c", command])) })
            return { ok: runs.every((run) => run.ok), output: runs.map((run) => run.output).join("\n") }
        }
        const run = await captureTool(process.execPath, [join(root, CLI_DIR, "dist", "main.js"), ...(step.args ?? [])], root)
        return { ok: run.exitCode === 0, output: tail(run.stdout, run.stderr) }
    } catch (error) {
        return { ok: false, output: error instanceof Error ? error.message : String(error) }
    }
}

export const codeOf = (step: GateStep): string => `HARNESS_GATE_${step.kind.toUpperCase()}`
export const TAIL_LINES = 15

/**
 * The report lines of one finding: its code, folder and first line, then the lines after it, indented: the first errors of a compiler, or the last lines of another run,
 * so the refusal shows what broke without opening a log. `lane gate` prints its findings with this too. Pure.
 */
export const findingLines = (finding: { readonly code: string; readonly path: string; readonly message: string }): string[] => {
    const [first = "", ...rest] = finding.message.split("\n")
    return [`  ${finding.code} ${finding.path} ${first}`.trimEnd(), ...rest.filter((line) => line.trim() !== "").slice(-TAIL_LINES).map((line) => `      ${line.trimEnd()}`)]
}
