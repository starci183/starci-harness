import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { asToolRun, run as runHeavy } from "../heavy/index.js"
import { captureTool } from "../exec.js"
import { installPackage, tail } from "../../core/deps/packages.js"

/** One step of the gate: where it runs and what it runs. */
export interface GateStep {
    readonly dir: string
    readonly kind: "install" | "build" | "typecheck" | "declarations" | "lint" | "test" | "check"
    /** A `check` step: the CLI verb CI's gates job runs (`check shape`, `contexts anchor`, ...). */
    readonly args?: readonly string[]
}

export const CLI_DIR = "cli"

/** How one step ran: green, or red with the output that says why. */
export interface StepRun {
    readonly ok: boolean
    readonly output: string
}

/** The seam a spec replaces: runs one step in the repository `root`. */
export type StepRunner = (root: string, step: GateStep) => Promise<StepRun>

export const npmLabel = (script: string, dir: string): string => `release gate: npm run ${script} ${dir}`
export const CLI_TESTS = "release gate: the CLI's tests"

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
        if (step.kind === "lint") return await npmStep(root, step.dir, "eslint", "lint")
        if (step.kind === "test" && step.dir === CLI_DIR) {
            const run = asToolRun(await runHeavy({ kind: "test", label: CLI_TESTS, cwd: folder, argv: [process.execPath, "--import", "../.github/scripts/spec-temp.mts", "--test", "--test-concurrency=2", "dist/**/*.test.js"] }))
            return { ok: run.exitCode === 0, output: tail(run.stdout, run.stderr) }
        }
        if (step.kind === "test") return await npmStep(root, step.dir, "test", "test")
        const run = await captureTool(process.execPath, [join(root, CLI_DIR, "dist", "main.js"), ...(step.args ?? [])], root)
        return { ok: run.exitCode === 0, output: tail(run.stdout, run.stderr) }
    } catch (error) {
        return { ok: false, output: error instanceof Error ? error.message : String(error) }
    }
}

export const codeOf = (step: GateStep): string => `HARNESS_GATE_${step.kind.toUpperCase()}`
export const TAIL_LINES = 15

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
