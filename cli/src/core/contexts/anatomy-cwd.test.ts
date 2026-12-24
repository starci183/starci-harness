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

/** A minimal harness checkout: the slot catalog, the rule catalog, the checkout markers and a stale slice. */
const harness = (): string => {
    const root = mkdtempSync(join(tmpdir(), "anatomy-cwd-"))
    put(root, "cli/package.json", "{}")
    put(root, "contexts/README.md", "# Contexts\n")
    put(root, "packages/.gitkeep", "")
    put(root, "contexts/hfs/slots.yaml", "slots: []\n")
    put(root, "contexts/hfs/rules.yaml", "enforcerKinds:\n  hfs: a check of the hfs CLI\nrules: []\n")
    mkdirSync(join(root, "contexts/code/be"), { recursive: true })
    mkdirSync(join(root, "contexts/code/fe"), { recursive: true })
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
        assert.ok(existsSync(join(root, "contexts/project/anatomy-fe.md")), "every slice was written into --cwd")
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
        assert.deepEqual(regenerateContexts(join(root, "contexts")).sort((left, right) => left.localeCompare(right)), ["contexts/project/anatomy-be.md", "contexts/project/anatomy-fe.md"])
        assert.deepEqual(regenerateContexts(join(root, "contexts")), [], "a second run changes nothing")
        // Stale again: only the slice that drifted is reported.
        put(root, "contexts/project/anatomy-fe.md", "stale\n")
        assert.deepEqual(regenerateContexts(join(root, "contexts")), ["contexts/project/anatomy-fe.md"])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
