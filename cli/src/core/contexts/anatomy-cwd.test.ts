import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { contextsAnatomyVerb, harnessRootOf, regenerateContexts } from "./anatomy.js"
import type { VerbContext } from "../../shared/verb.js"

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

/** A minimal harness checkout: the slot catalog, the rule catalog, the marks of a checkout and a stale slice. */
const harness = (): string => {
    const root = mkdtempSync(join(tmpdir(), "anatomy-cwd-"))
    put(root, "cli/package.json", "{}")
    put(root, "hfs.json", '{ "kind": "runtime" }')
    put(root, "contexts/hfs/slots.yaml", "slots: []\n")
    put(root, "contexts/hfs/rules.yaml", "enforcerKinds:\n  hfs: a check of the hfs CLI\nrules: []\n")
    put(root, "contexts/ui/about.yaml", "holds: what a screen holds\n")
    put(root, "contexts/ui/order.yaml", "ask: What stands first?\nanswer: The title.\n")
    put(root, "contexts/index/part/gone.md", "a page of a domain that is gone\n")
    put(root, "contexts/project/anatomy-be.md", "stale\n")
    return root
}

const contextAt = (cwd: string): VerbContext => ({ cwd, tree: "runtime", treeRoot: cwd, verbs: [], json: false, progress: () => undefined }) as unknown as VerbContext

void test("contexts anatomy --execute writes into the harness of --cwd, never into the checkout the CLI runs from", async () => {
    const root = harness()
    try {
        const result = await contextsAnatomyVerb.run(contextAt(root), { execute: true } as never)
        assert.equal(result.exitCode ?? 0, 0)
        const slice = readFileSync(join(root, "contexts/project/anatomy-be.md"), "utf8")
        assert.ok(!slice.includes("stale"), "the stale slice of the --cwd tree was regenerated")
        assert.match(readFileSync(join(root, "contexts/index/part/ui.md"), "utf8"), /- What stands first\? `contexts\/ui\/order\.yaml`/)
        assert.ok(!existsSync(join(root, "contexts/index/part/gone.md")), "a page the generator does not write any more is deleted")
        assert.ok(!(result as { message: string }).message.includes("starci-harness"), "no path of another checkout")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("harnessRootOf finds the harness above a sub folder and regenerateContexts lists only what changed", () => {
    const root = harness()
    try {
        mkdirSync(join(root, "contexts", "project", "deeper"), { recursive: true })
        assert.equal(harnessRootOf(join(root, "contexts", "project", "deeper")), root)
        assert.deepEqual(regenerateContexts(join(root, "contexts")).sort((left, right) => left.localeCompare(right)), ["contexts/index/main.md", "contexts/index/part/gone.md", "contexts/index/part/ui.md", "contexts/project/anatomy-be.md", "contexts/project/anatomy-fe.md"])
        assert.deepEqual(regenerateContexts(join(root, "contexts")), [], "a second run changes nothing")
        // Stale again: only the page that drifted is reported.
        put(root, "contexts/index/part/ui.md", "stale\n")
        assert.deepEqual(regenerateContexts(join(root, "contexts")), ["contexts/index/part/ui.md"])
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
