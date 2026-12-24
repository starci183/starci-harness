// A spec of this repository leaves no temporary folder behind (contexts/update/harness/change-code.yaml step 3): where one makes a folder with `mkdtemp`, its package's
// test run loads .github/scripts/spec-temp.mts, or the spec file removes the folder itself. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import test from "node:test"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const PRELOAD = join(".github", "scripts", "spec-temp.mts").replaceAll("\\", "/")
const UNREAD = /(?:^|[\\/])(?:node_modules|dist|fixtures|templates)(?:[\\/]|$)/

/** The scripts a package's `npm test` runs: its own line and the runner file it names. */
const testRunOf = (folder: string): string => {
    const line = (JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { scripts?: Record<string, string> }).scripts?.test ?? ""
    const runner = /node (scripts\/[\w-]+)\.mjs/.exec(line)?.[1]
    return runner === undefined ? line : [line, readFileSync(join(folder, `${runner}.mts`), "utf8")].join("\n")
}

const specsOf = (folder: string): string[] =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.(?:spec|test)\.[mc]?tsx?$/.test(entry.name) && !UNREAD.test(entry.parentPath.slice(folder.length)))
        .map((entry) => join(entry.parentPath, entry.name))

void test("a spec that makes a temporary folder runs under the preload that removes it, or removes it itself", () => {
    const folders = ["cli", ...readdirSync(join(ROOT, "packages")).map((name) => `packages/${name}`)].filter((dir) => existsSync(join(ROOT, dir, "package.json")))
    const left = folders
        .filter((dir) => !testRunOf(join(ROOT, dir)).includes(PRELOAD))
        .flatMap((dir) => specsOf(join(ROOT, dir)))
        .filter((file) => {
            const text = readFileSync(file, "utf8")
            return /mkdtemp(?:Sync)?\(/.test(text) && !/\brm(?:Sync)?\(/.test(text)
        })
    assert.deepEqual(left, [], `these specs leave a temporary folder: add \`--import <up to the root>/.github/scripts/spec-temp.mts\` to the test script of their package`)
})

void test("a run under the preload leaves nothing, also when it fails, and sweeps the folder of a run that was killed", () => {
    const root = mkdtempSync(join(tmpdir(), "outer-"))
    try {
        const gone = mkdtempSync(join(root, "starci-spec-999999999-"))
        const spec = join(root, "leaves.mjs")
        writeFileSync(spec, 'import { mkdtempSync } from "node:fs"\nimport { tmpdir } from "node:os"\nimport { join } from "node:path"\nprocess.stdout.write(mkdtempSync(join(tmpdir(), "left-")))\nprocess.exit(3)\n')
        const run = spawnSync(process.execPath, ["--import", pathToFileURL(join(ROOT, PRELOAD)).href, spec], { encoding: "utf8", env: { ...process.env, TEMP: root, TMP: root, TMPDIR: root } })
        assert.equal(run.status, 3, run.stderr)
        assert.match(run.stdout, /starci-spec-\d+-\w+[\\/]left-/)
        assert.equal(existsSync(gone), false)
        assert.deepEqual(readdirSync(root), [basename(spec)])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
