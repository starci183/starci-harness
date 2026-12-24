// The one test for "is this folder the harness checkout?" and what ledger.ts does with it. Fixture folders only; built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { isHarnessCheckout } from "./harness-checkout.js"
import { newStateNotice, runtimeRootOf } from "./state/ledger.js"

const tree = (t: { after: (fn: () => void) => void }, files: readonly string[]): string => {
    const root = mkdtempSync(join(tmpdir(), "starci-checkout-"))
    t.after(() => { rmSync(root, { recursive: true, force: true }) })
    for (const file of files) {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), "{}")
    }
    return root
}
const declare = (root: string, kind: string): void => { writeFileSync(join(root, "hfs.json"), JSON.stringify({ kind }, null, 2)) }

void test("a folder that holds the CLI and declares itself the runtime is the harness", (t) => {
    const root = tree(t, ["cli/package.json"])
    declare(root, "runtime")
    assert.equal(isHarnessCheckout(root), true)
    assert.equal(runtimeRootOf(join(root, "cli")), root)
    assert.equal(newStateNotice(root), undefined)
})

void test("an empty folder, an app and an installed CLI are not", (t) => {
    const empty = tree(t, [])
    const app = tree(t, ["package.json", "hfs.json", "be/package.json", "fe/package.json", "cli/package.json"])
    declare(app, "app")
    const installed = tree(t, ["package.json", "contexts/index/main.md"])
    declare(installed, "runtime")
    for (const root of [empty, app, installed]) assert.equal(isHarnessCheckout(root), false, root)
})

void test("the CLI outside a checkout says once that its state folder starts empty, and is quiet when it exists", (t) => {
    const root = tree(t, ["node_modules/starci-harness/package.json"])
    const installed = join(root, "node_modules", "starci-harness")
    assert.equal(runtimeRootOf(installed), installed)
    assert.match(newStateNotice(installed) ?? "", /^STATE_FOLDER_NEW: .*cli\/package\.json/u)
    mkdirSync(join(installed, ".runtime"))
    assert.equal(newStateNotice(installed), undefined)
})
