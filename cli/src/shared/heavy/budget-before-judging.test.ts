// The learned memory figures an app check writes into the app's own declaration stand there before it judges. Written after, a check changed a file it had just judged and
// recorded, so the next one of the same tree judged it again. Driven through the built CLI, on a check that reaches no verdict: one that only writes at its end writes nothing.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { parseDocument } from "yaml"
import { captureGitSync } from "../git.js"
import { withCore } from "../state/store.js"
import { demandFor, recordDemand } from "./figure.js"
import { ownStore } from "./virtual-host-fixture.js"

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "main.js")
const store = ownStore("starci-budget-order-")
test.after(store.remove)

void test("an app check writes what earlier runs measured before it judges the tree", () => {
    const app = mkdtempSync(join(store.dir, "app-"))
    const file = join(app, ".starcistacks", "application-stacks.yaml")
    mkdirSync(dirname(file))
    writeFileSync(file, "schema: starci/application-stacks\nstacks: {}\n")
    writeFileSync(join(app, "hfs.json"), "{}\n")
    assert.equal(captureGitSync(["init", "-q", "-b", "lane/x"], app).exitCode, 0)
    const demand = demandFor({ cwd: app, kind: "eslint", label: "lint", fallback: 8192 }, { factor: 2, peers: 3, jobs: 20 })
    assert.ok(demand)
    withCore((db) => { recordDemand(db, demand, { peakMb: 1000, success: true, oom: false, heapMb: 8192 }, 1.2, 5) })
    const check = (...args: readonly string[]) => spawnSync(process.execPath, [CLI, "--json", "app", "check", ...args], { cwd: app, env: { ...process.env, STARCI_LANE: "budget" }, encoding: "utf8", timeout: 120_000 })
    const before = readFileSync(file, "utf8")
    check("--help")
    assert.equal(readFileSync(file, "utf8"), before, "asking for the help judges nothing and writes nothing")
    const ran = check("--gate", "format")
    assert.notEqual(ran.status, 0, "the check of this folder reaches no verdict")
    const written = parseDocument(readFileSync(file, "utf8")).toJS() as { readonly heavyMemoryMiB?: Record<string, unknown> }
    assert.deepEqual(Object.keys(written.heavyMemoryMiB ?? {}), ["eslint"], ran.stderr)
})
