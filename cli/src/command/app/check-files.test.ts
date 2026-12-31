// The real command on a small app: a signature of A changes and B is not named, by `--files` and by `--compute-diff`. The type check must find what broke in B;
// the lint judges each file from itself alone, so it says nothing of B.
import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test, { type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { ownStore } from "../../shared/heavy/virtual-host-fixture.js"

// A pool of its own: in the one of the check that runs this spec, no step would get its turn before the command stops waiting for it.
const store = ownStore("starci-check-files-")
test.after(store.remove)

const main = fileURLToPath(new URL("../../main.js", import.meta.url))
const installed = fileURLToPath(new URL("../../../node_modules", import.meta.url))
const A = "be/src/a.ts"

const write = (root: string, file: string, text: string): void => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
}

/** An app whose `a` returned a number at the base and returns a promise now: B no longer type-checks, and leaves a promise floating. */
const fixture = (t: TestContext): { root: string; change: () => void; starci: (...args: string[]) => Promise<{ exit: number; output: string }> } => {
    const root = mkdtempSync(join(tmpdir(), "check-files-"))
    const files: Record<string, string> = {
        "hfs.json": JSON.stringify({ hfs: 3, kind: "app", project: "demo", sides: { be: { apps: [{ name: "api", kind: "api" }] } } }),
        ".gitignore": "node_modules/\n",
        "be/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: "es2022" }, include: ["src/**/*.ts"] }),
        "be/eslint.config.mjs": 'import tseslint from "typescript-eslint"\nexport default tseslint.config({ files: ["**/*.ts"], languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },\n    plugins: { ts: tseslint.plugin }, rules: { "ts/no-floating-promises": "error" } })\n',
        [A]: "export const a = (): number => 1\n",
        "be/src/b.ts": "import { a } from './a'\nexport const total: number = a()\nexport const run = (): void => { a() }\n",
    }
    for (const [file, text] of Object.entries(files)) write(root, file, text)
    // The canon says which sources the lint covers; the rules themselves are the app's eslint.config.mjs.
    write(root, "node_modules/@starci/eslint-canon-be/package.json", JSON.stringify({ name: "@starci/eslint-canon-be", type: "module", exports: "./index.js" }))
    write(root, "node_modules/@starci/eslint-canon-be/index.js", 'export const loadHfs = () => ({})\nexport const starciBeConfig = () => [{ files: ["src/**/*.ts"] }]\n')
    for (const name of ["typescript", "eslint", "typescript-eslint"]) {
        mkdirSync(join(root, "node_modules"), { recursive: true })
        symlinkSync(join(installed, name), join(root, "node_modules", name), "junction")
    }
    // The type check is run by TypeScript 7, which hfs installs beside 5.9 and the CLI does not.
    mkdirSync(join(root, "node_modules", "@typescript"), { recursive: true })
    symlinkSync(join(installed, "../../packages/hfs/node_modules/@typescript/native"), join(root, "node_modules/@typescript/native"), "junction")
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], { cwd: root })
    git("init", "-q", "-b", "main")
    git("add", "-A")
    git("commit", "-q", "-m", "base")
    git("checkout", "-q", "-b", "lane")
    const change = () => { write(root, A, "export const a = async (): Promise<number> => 1\n") }
    const env = process.env
    const own = (name: string) => name.startsWith("GIT_") || name.startsWith("GITHUB_") || ["CI", "STARCI_HEAVY_PARENTS", "NODE_TEST_CONTEXT"].includes(name)
    const clean = Object.fromEntries(Object.entries(env).filter(([name]) => !own(name)))
    const starci = (...args: string[]) => new Promise<{ exit: number; output: string }>(resolve => {
        execFile(process.execPath, [main, ...args], { cwd: root, env: clean, maxBuffer: 1 << 26, timeout: 300_000 },
            (error, stdout, stderr) => { resolve({ exit: typeof error?.code === "number" ? error.code : error ? -1 : 0, output: stdout + stderr }) })
    })
    t.after(() => {
        rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })
    return { root, change, starci }
}

/** `app check --gate <gate>` over A alone, both ways of naming it, after its signature changed. */
const judged = async (t: TestContext, gate: "types" | "lint", expect: (answer: { exit: number; output: string }, how: string) => void) => {
    const { change, starci } = fixture(t)
    // `--compute-diff` compares with the inputs saved here, before the change.
    const saved = await starci("app", "check", "--save-baseline")
    assert.equal(saved.exit, 0, saved.output)
    change()
    for (const args of [[`--files=${A}`], ["--compute-diff"]]) expect(await starci("app", "check", ...args, "--gate", gate), args.join(" "))
}

void test("app check --files judges the dependants of a changed signature: types", async t => {
    await judged(t, "types", (answer, how) => {
        assert.match(answer.output, /be\/src\/b\.ts:2/u, how)
        assert.equal(answer.exit, 1, `${how}: ${answer.output}`)
    })
})

void test("app check --files lints the changed file alone: a dependant is not linted", async t => {
    await judged(t, "lint", (answer, how) => {
        assert.doesNotMatch(answer.output, /be\/src\/b\.ts/u, how)
        assert.match(answer.output, /lint checked 1 /u, how)
        assert.equal(answer.exit, 0, `${how}: ${answer.output}`)
    })
})
