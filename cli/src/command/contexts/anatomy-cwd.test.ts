import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { contextsAnatomyVerb, harnessRootOf, regenerateContexts } from "./anatomy.js"
import type { VerbContext } from "../../shared/verb.js"
import { putHfs } from "../../shared/hfs-fixture.js"

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

/** A minimal harness checkout: the slot catalog, the rule catalog, the marks of a checkout and a stale index page. */
const harness = (): string => {
    const root = mkdtempSync(join(tmpdir(), "anatomy-cwd-"))
    put(root, "cli/package.json", "{}")
    put(root, "hfs.json", '{ "kind": "runtime" }')
    putHfs(root, { rules: "enforcerKinds:\n  hfs: a check of the hfs CLI\nrules: []\n" })
    put(root, "contexts/ui/about.yaml", "holds: what a screen holds\ntype: law\n")
    put(root, "contexts/grammar/about.yaml", "holds: how a component looks\ntype: law\nfamilies: [plain]\n")
    put(root, "contexts/ui/lines.yaml", "ask: What stands first?\nanswer: The title.\n")
    put(root, "contexts/grammar/plain/about.yaml", "holds: the plain family\n")
    put(root, "contexts/grammar/plain/dna.yaml", "ask: How does this family think?\nrows:\n  - { when: anything, then: plainly }\n")
    put(root, "contexts/index/domains/gone.md", "a page of a domain that is gone\n")
    return root
}

const contextAt = (cwd: string): VerbContext => ({ cwd, tree: "runtime", treeRoot: cwd, verbs: [], json: false, progress: () => undefined }) as unknown as VerbContext

void test("contexts anatomy --execute writes into the harness of --cwd, never into the checkout the CLI runs from", async () => {
    const root = harness()
    try {
        const result = await contextsAnatomyVerb.run(contextAt(root), { execute: true } as never)
        assert.equal(result.exitCode ?? 0, 0)
        assert.match(readFileSync(join(root, "contexts/index/domains/ui.md"), "utf8"), /- What stands first\? `contexts\/ui\/lines\.yaml`/)
        assert.ok(!existsSync(join(root, "contexts/index/domains/gone.md")), "a page the generator does not write any more is deleted")
        assert.ok(!(result as { message: string }).message.includes("starci-harness"), "no path of another checkout")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("contexts anatomy --execute writes the index and is red all the same while a gap is left, which it names", async () => {
    const root = harness()
    try {
        put(root, "contexts/ui/lines.yaml", "ask: What stands first?\n")
        const left = await contextsAnatomyVerb.run(contextAt(root), { execute: true } as never)
        assert.equal(left.exitCode, 1)
        assert.match((left as { message: string }).message, /^red: \d+ completeness gap\(s\); wrote [^]*\nANATOMY_[A-Z_]+: [^\n]*ui\/lines/u)
        assert.ok(existsSync(join(root, "contexts/index/domains/ui.md")), "the index is written all the same")
        put(root, "contexts/ui/lines.yaml", "ask: What stands first?\nanswer: The title.\n")
        put(root, "contexts/grammar/plain/about.yaml", "holds: the plain family\n")
        put(root, "contexts/grammar/plain/dna.yaml", "ask: How does this family think?\nrows:\n  - { when: anything, then: plainly }\n")
        assert.equal((await contextsAnatomyVerb.run(contextAt(root), { execute: true } as never)).exitCode, 0)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("harnessRootOf finds the harness above a sub folder and regenerateContexts lists only what changed", () => {
    const root = harness()
    try {
        mkdirSync(join(root, "contexts", "project", "deeper"), { recursive: true })
        assert.equal(harnessRootOf(join(root, "contexts", "project", "deeper")), root)
        assert.deepEqual(regenerateContexts(join(root, "contexts")).sort((left, right) => left.localeCompare(right)), ["contexts/index/domains/gone.md", "contexts/index/domains/grammar.md", "contexts/index/domains/hfs.md", "contexts/index/domains/ui.md", "contexts/index/main.md"])
        assert.deepEqual(regenerateContexts(join(root, "contexts")), [], "a second run changes nothing")
        // Stale again: only the page that drifted is reported.
        put(root, "contexts/index/domains/ui.md", "stale\n")
        assert.deepEqual(regenerateContexts(join(root, "contexts")), ["contexts/index/domains/ui.md"])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a folder of the index the generator writes no page into any more goes whole, with the folders below it", () => {
    const root = harness()
    try {
        for (const page of ["ui.md", "code.md", "code/be/error.md", "code/be/data.md"]) put(root, `contexts/index/retired/${page}`, "a page under a name the index had\n")
        const changed = regenerateContexts(join(root, "contexts"))
        assert.equal(changed.filter((file) => file.startsWith("contexts/index/retired/")).length, 4)
        assert.ok(!existsSync(join(root, "contexts/index/retired")), "no empty folder is left for a pointer to resolve to")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("contexts anatomy without --execute is red while a generated page is stale or missing, and --only judges one folder without them", async () => {
    const root = harness()
    try {
        const check = (only?: string): ReturnType<typeof contextsAnatomyVerb.run> => contextsAnatomyVerb.run(contextAt(root), { only } as never)
        const drifted = await check()
        assert.equal(drifted.exitCode, 1)
        assert.match(drifted.message, /index[\\/]main\.md differs/)
        assert.match(drifted.message, /gone\.md differs/)
        assert.equal((await check("contexts/ui/")).exitCode, 0)
        put(root, "contexts/ui/state/wait.yaml", "ask: What waits?\n")
        assert.match((await check("ui/state")).message, /ui\/state\/wait\.yaml answers nothing/)
        assert.equal((await check("code")).exitCode, 0)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
