// A CLI is published only when its packed copy starts on the packages it pins (pack-loads.ts). Packages of the spec's own, installed without a registry.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureNpm } from "../../shared/exec.js"
import { ownStore } from "../../shared/heavy/virtual-host-fixture.js"
import { assertCliLoads } from "./pack-loads.js"

const store = ownStore("starci-pack-loads-store-")
test.after(store.remove)

const root = mkdtempSync(join(tmpdir(), "starci-pack-loads-spec-"))
test.after(() => { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) })

const packed = async (folder: string, files: Readonly<Record<string, string>>): Promise<string> => {
    const dir = join(root, folder)
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(join(dir, file, ".."), { recursive: true })
        writeFileSync(join(dir, file), text)
    }
    const run = await captureNpm(["pack", "--pack-destination", root, "--json"], dir)
    assert.equal(run.exitCode, 0, run.stderr)
    return join(root, (JSON.parse(run.stdout) as { readonly filename: string }[])[0]?.filename ?? "")
}
const sibling = (version: string, files: Readonly<Record<string, string>>): Promise<string> =>
    packed(`sibling-${version}`, { "package.json": JSON.stringify({ name: "@starci/spec-sibling", version, type: "module", exports: { "./*": "./*" } }), ...files })
const cli = (version: string, needs: string, files: Readonly<Record<string, string>>): Promise<string> =>
    packed(`cli-${version}`, { "package.json": JSON.stringify({ name: "spec-cli", version, type: "module", dependencies: { "@starci/spec-sibling": `file:${needs.replaceAll("\\", "/")}` } }), ...files })
const loads = (tarball: string): Promise<void> => assertCliLoads({ tarball, name: "spec-cli", dir: root, registry: ["--offline"] })

void test("a CLI whose pinned sibling has all it imports may be published; one whose sibling lacks a module is refused, whether it is loaded at the start or late", async () => {
    const whole = await sibling("2.0.0", { "plan.mjs": "export const plan = 1\n", "late.mjs": "export const late = 1\n" })
    const old = await sibling("1.0.0", { "late.mjs": "export const late = 1\n" })
    const early = { "dist/main.js": 'import { plan } from "@starci/spec-sibling/plan.mjs"\nconsole.log(plan)\n' }
    await loads(await cli("1.0.0", whole, early))
    await assert.rejects(loads(await cli("1.0.1", old, early)), /CLI_PACK_BROKEN|does not start on the packages it pins[\s\S]*plan\.mjs/u)
    const late = (name: string): Record<string, string> => ({ "dist/main.js": "console.log('starts')\n", "dist/verb.js": `export const run = () => import("@starci/spec-sibling/${name}")\n` })
    await loads(await cli("1.0.2", old, late("late.mjs")))
    await assert.rejects(loads(await cli("1.0.3", old, late("plan.mjs"))), /imports modules the packages it pins do not have[\s\S]*spec-sibling\/plan\.mjs/u)
})
