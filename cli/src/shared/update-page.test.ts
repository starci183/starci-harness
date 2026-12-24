// The edit hook names the page of the moment (shared/update-page.ts): the harness's own trees, an app's pin, and silence everywhere else.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { updatePagesOf } from "./update-page.js"

const trees = (): { base: string; harness: string; app: string } => {
    const base = mkdtempSync(join(tmpdir(), "update-page-"))
    const [harness, app] = [join(base, "harness"), join(base, "app")]
    for (const [root, kind] of [[harness, "runtime"], [app, "app"]] as const) {
        mkdirSync(root, { recursive: true })
        writeFileSync(join(root, "hfs.json"), JSON.stringify({ kind }))
    }
    return { base, harness, app }
}

const RUNTIME = "/runtime"
const pages = (file: string, text = ""): string[] => updatePagesOf(file, text, RUNTIME).map((page) => page.slice(page.indexOf("contexts/")))

void test("an edit of cli/, contexts/ or the Grammar in the harness names its page; another file names none", () => {
    const { base, harness } = trees()
    try {
        assert.deepEqual(pages(join(harness, "cli/src/main.ts")), ["contexts/update/README.md"])
        assert.deepEqual(pages(join(harness, "contexts/harness/cli.md")), ["contexts/update/README.md"])
        for (const file of ["packages/grammar/src/core/tier.ts", "packages/eslint-grammar/src/index.ts", "contexts/grammars/contract.yaml"]) assert.deepEqual(pages(join(harness, file)), ["contexts/update/grammar/README.md"], file)
        assert.deepEqual(pages(join(harness, "README.md")), [])
        assert.deepEqual(pages(join(base, "elsewhere/cli/src/main.ts")), [])
    } finally {
        rmSync(base, { recursive: true, force: true })
    }
})

void test("an edit of an app's pin names the page of a new version, the Grammar's too; other edits of the app name none", () => {
    const { base, app } = trees()
    try {
        assert.deepEqual(pages(join(app, "package.json"), '"starci-harness": "1.0.27"'), ["contexts/update/app/take-version.md"])
        assert.deepEqual(pages(join(app, "fe/apps/web/package.json"), '"@starci/grammar": "0.64.1"'), ["contexts/update/app/take-version.md", "contexts/update/app/take-grammar-version.md"])
        assert.deepEqual(pages(join(app, "package.json"), '"zod": "4.0.0"'), [])
        assert.deepEqual(pages(join(app, "be/src/main.ts"), "@starci/bus"), [])
        assert.ok(updatePagesOf(join(app, "package.json"), "starci-harness", RUNTIME)[0]?.replaceAll("\\", "/").includes("/runtime/contexts/"))
    } finally {
        rmSync(base, { recursive: true, force: true })
    }
})
