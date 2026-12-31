// The build order of a CI package job: a sibling a package installs or builds against comes before it, even when the specs of the
// two read each other's files. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { captureTool } from "../../shared/exec.js"
import { affectedBy, buildEdges, buildOrder, jobOrder, needsOf, waitsIn } from "../../shared/release/affected.js"

const need = (
    hard: readonly string[],
    soft: readonly string[] = [],
    built: readonly string[] = [],
): { readonly hard: ReadonlySet<string>; readonly built: ReadonlySet<string>; readonly soft: ReadonlySet<string> } => ({
    hard: new Set(hard),
    built: new Set(built),
    soft: new Set([...soft, ...built]),
})

void test("a file: sibling is built before its dependent although the sibling's specs read the dependent's files", () => {
    // core imports fe through `file:` and fe's specs read ../core/: the install edge wins, whichever package starts the walk.
    const edges = buildEdges(
        new Map([
            ["packages/fe", need(["packages/tsconfig"], ["packages/core"])],
            ["packages/core", need(["packages/fe", "packages/tsconfig"])],
            ["packages/pop", need(["packages/core", "packages/fe"])],
            ["packages/tsconfig", need([])],
        ]),
    )
    assert.deepEqual(buildOrder("packages/core", edges), ["packages/tsconfig", "packages/fe", "packages/core"])
    assert.deepEqual(buildOrder("packages/pop", edges), ["packages/tsconfig", "packages/fe", "packages/core", "packages/pop"])
    // fe cannot wait for core, but its specs read core's files: core is still installed and built after fe, before fe's tests.
    assert.deepEqual(buildOrder("packages/fe", edges, ["packages/core"]), ["packages/tsconfig", "packages/fe", "packages/core"])
})

void test("a relative read that closes no cycle still orders its sibling first", () => {
    const edges = buildEdges(new Map([["packages/a", need([], ["packages/b"])], ["packages/b", need([])]]))
    assert.deepEqual(buildOrder("packages/a", edges), ["packages/b", "packages/a"])
})

void test("two siblings that only read each other still get one deterministic order", () => {
    const edges = buildEdges(new Map([["packages/a", need([], ["packages/b"])], ["packages/b", need([], ["packages/a"])]]))
    assert.deepEqual(buildOrder("packages/a", edges, ["packages/b"]), ["packages/b", "packages/a"])
    assert.deepEqual(buildOrder("packages/b", edges, ["packages/a"]), ["packages/b", "packages/a"])
})

void test("a sibling whose dist a package imports is built before it, the sibling reading the package only follows it", () => {
    // hfs's build typechecks against canon-be/dist while canon-be's specs read hfs's files.
    const edges = buildEdges(new Map([["packages/hfs", need([], ["packages/be"], ["packages/be"])], ["packages/be", need([], ["packages/hfs"])]]))
    assert.deepEqual(buildOrder("packages/hfs", edges, ["packages/be"]), ["packages/be", "packages/hfs"])
    assert.deepEqual(buildOrder("packages/be", edges, ["packages/hfs"]), ["packages/be", "packages/hfs"])
})

/** The needs of the packages `packages/<folder>`, each given as the siblings it requires and its files by path. */
const needsIn = (tree: Readonly<Record<string, { readonly requires?: readonly string[]; readonly files?: Readonly<Record<string, string>> }>>) => {
    const nodes = Object.entries(tree).map(([folder, { requires = [], files = {} }]) => ({
        pkg: { name: folder, relativeDir: `packages/${folder}`, requires: Object.fromEntries(requires.map((name) => [name, "1.0.0"])), fileDependencies: [] },
        own: Object.values(files),
        all: Object.values(files),
        files: Object.entries(files).map(([file, text]) => ({ file, text })),
    })) as unknown as Parameters<typeof needsOf>[0][]
    return new Map(nodes.map((node) => [node.pkg.relativeDir, needsOf(node, nodes)]))
}

/** The build order of a job by folder name. */
const orderIn = (folder: string, needs: ReturnType<typeof needsIn>): string[] => jobOrder(`packages/${folder}`, needs).map((dir) => dir.slice("packages/".length))

void test("a relative path that is the package's own folder builds no sibling of that name, and still counts as affected", () => {
    const needs = needsIn({
        canon: { files: { "src/arch/door.spec.ts": 'import { door } from "../auth/door.ts"', "src/core/a.tsx": 'import { state } from "../common/state.js"', "src/auth/door.ts": "", "src/common/state.ts": "" } },
        auth: {},
        common: {},
    })
    assert.deepEqual(orderIn("canon", needs), ["canon"])
    assert.deepEqual([...(needs.get("packages/canon")?.soft ?? [])], ["packages/auth", "packages/common"], "what a change affects did not get narrower")
})

void test("a path that names nothing the package has, or leaves it, still builds its sibling", () => {
    const needs = needsIn({
        canon: { files: { "src/a.spec.ts": 'read("../auth/styles.css")', "src/b.spec.ts": 'import x from "../../mail/src/x.ts"' } },
        auth: {},
        mail: {},
    })
    assert.deepEqual(orderIn("canon", needs), ["auth", "mail", "canon"])
})

void test("what only a sibling's specs or pages read is built for the sibling's job and not for its dependants", () => {
    const needs = needsIn({
        canon: { requires: ["hfs"] },
        hfs: { files: { "scaffold/a.heavy.spec.mts": "const paths = '../../mail/dist'", "README.md": "see ../steps/README.md", "templates/x.tpl": 'from "../../steps/x"' } },
        mail: {},
        steps: {},
    })
    assert.deepEqual(orderIn("canon", needs), ["hfs", "canon"])
    assert.deepEqual(orderIn("hfs", needs), ["mail", "steps", "hfs"], "the sibling's own job keeps what its files read")
    assert.ok(needs.get("packages/hfs")?.soft.has("packages/mail"), "a change of mail still affects hfs")
})

void test("what code that is no spec reads, a built dist or a source, is built for the dependants too", () => {
    const needs = needsIn({
        canon: { requires: ["hfs"] },
        hfs: { files: { "test/helpers/cli.mts": "require('../../../jest/dist/index.js')", "fixtures/root.ts": 'join(here, "..", "..", "grammar")' } },
        jest: {},
        grammar: {},
    })
    assert.deepEqual(orderIn("canon", needs), ["grammar", "jest", "hfs", "canon"])
})

void test("what a sibling installs on is built for every dependant, however far", () => {
    const needs = needsIn({ canon: { requires: ["hfs"] }, hfs: { requires: ["seed"] }, seed: { requires: ["common"] }, common: {} })
    assert.deepEqual(orderIn("canon", needs), ["common", "seed", "hfs", "canon"])
})

void test("a folder waits only for folders earlier in its order: what a cycle left for later is no wait", () => {
    const needs: Record<string, readonly string[]> = { hfs: ["seed"], canon: ["hfs"], seed: [] }
    const waits = waitsIn(["seed", "hfs", "canon"], (dir) => needs[dir] ?? [], (dir) => (dir === "hfs" ? ["canon", "seed"] : []))
    assert.deepEqual(waits, { seed: { install: [], build: [] }, hfs: { install: ["seed"], build: ["seed"] }, canon: { install: [], build: ["hfs"] } })
})

// Two places work out what the CLI is installed on: the script CI's install and `installPackage` read, and the plan the CLI's job builds by.
void test("the CLI's job builds exactly the packages the CLI is installed on, on this tree", async () => {
    const root = fileURLToPath(new URL("../../../../", import.meta.url))
    const script = await captureTool(process.execPath, [".github/scripts/cli-siblings.mts"], root)
    assert.equal(script.exitCode, 0, script.stderr)
    const installed = script.stdout.split(/\r?\n/u).filter((line) => line !== "").map((line) => line.split(" ")[1] ?? "")
    const built = (await affectedBy(root, undefined, undefined)).cliBuild.filter((dir) => dir !== "cli")
    const sorted = (dirs: readonly string[]): string[] => dirs.toSorted((left, right) => left.localeCompare(right))
    assert.ok(installed.length > 0, "the CLI is installed on packages of this tree")
    assert.deepEqual(sorted(built), sorted(installed))
})
