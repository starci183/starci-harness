// The real command on a small app: a signature of A changes, B is not named, and the finding in B must come out, with a resident worker and without one.
import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test, { type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { toolCacheDir } from "@starci/hfs/tool-cache"
import { ownStore } from "../../shared/heavy/virtual-host-fixture.js"

// A pool of its own: in the one of the check that runs this spec, no worker would get its turn before the command stops waiting for it.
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
    t.after(async () => {
        await starci("app", "daemon", "stop")
        rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })
    return { root, change, starci }
}

const FOUND = { types: /be\/src\/b\.ts:2/u, lint: /be\/src\/b\.ts.*floating|floating.*be\/src\/b\.ts/isu }

for (const gate of ["types", "lint"] as const) {
    void test(`app check --files judges the dependants of a changed signature: ${gate}`, async t => {
        const { starci, change } = fixture(t)
        change()
        // The first call starts the worker, the second is answered by it.
        for (const call of ["cold", "warm"]) {
            const answer = await starci("app", "check", `--files=${A}`, "--gate", gate)
            assert.match(answer.output, FOUND[gate], call)
            assert.equal(answer.exit, 1, `${call}: ${answer.output}`)
            assert.doesNotMatch(answer.output, /gave no answer/u, call)
        }
    })

    void test(`app check --files judges them without a resident worker: ${gate}`, async t => {
        const { root, change, starci } = fixture(t)
        // A file where the workers' folder belongs: no worker can start, and the command runs the compiler and ESLint as its own steps.
        mkdirSync(toolCacheDir(root), { recursive: true })
        writeFileSync(join(toolCacheDir(root), "workers-v1"), "")
        // `--compute-diff` compares with the inputs saved here, before the change.
        const saved = await starci("app", "check", "--save-baseline")
        assert.equal(saved.exit, 0, saved.output)
        change()
        for (const args of [[`--files=${A}`], ["--compute-diff"]]) {
            const answer = await starci("app", "check", ...args, "--gate", gate)
            assert.match(answer.output, FOUND[gate], args.join(" "))
            assert.equal(answer.exit, 1, `${args.join(" ")}: ${answer.output}`)
            assert.match(answer.output, /check worker gave no answer \(.+\)/u, args.join(" "))
        }
    })
}
