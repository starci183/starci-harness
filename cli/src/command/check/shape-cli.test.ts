// Where a file of the CLI may lie (contexts/harness/cli.md HARNESS-CLI-1, HARNESS-CLI-2): the slots never.cli-elsewhere, never.cli-group and never.cli-core of
// contexts/hfs/harness.yaml, read from the real manifest. core/ is being emptied: the files it held are named one by one, so a new one is red and the list only
// shrinks. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { loadShapeManifest } from "../../core/check/shape-manifest.js"
import { scanShape } from "../../core/check/shape-scan.js"
import type { ShapeFinding } from "../../core/check/shape-scan.js"

const root = fileURLToPath(new URL("../../../../", import.meta.url))
const manifest = loadShapeManifest(root)

const findingsOf = (files: readonly string[], today = "2026-12-24"): readonly ShapeFinding[] => scanShape(root, manifest, files, today).findings
const findingOf = (file: string): ShapeFinding | undefined => findingsOf([file]).find((finding) => finding.path === file)

const caught = (file: string, slot: string, code: string, text: RegExp): void => {
    const finding = findingOf(file)
    assert.equal(finding?.code, code, file)
    assert.equal(finding.slot, slot, file)
    assert.match(finding.detail, text)
}

void test("HARNESS-CLI-1: cli/src holds command/, shared/, main.ts and registry.ts", () => {
    for (const file of ["cli/src/helpers.ts", "cli/src/lib/text.ts", "cli/src/commands/npm/ci.ts"]) caught(file, "never.cli-elsewhere", "SHAPE_FORBIDDEN", /a command goes to command\/<group>\/ and what several groups use to shared\/ \(contexts\/harness\/cli\.md HARNESS-CLI-1\)/)
    for (const file of ["cli/src/main.ts", "cli/src/registry.ts", "cli/src/shared/exec.ts", "cli/src/shared/heavy/index.ts"]) assert.equal(findingOf(file), undefined, file)
})

void test("HARNESS-CLI-2: a folder of command/ is one of the groups, one level deep", () => {
    for (const file of ["cli/src/command/deps/check.ts", "cli/src/command/lint.ts", "cli/src/command/lane/steps/merge.ts"]) caught(file, "never.cli-group", "SHAPE_FORBIDDEN", /put the command in the group its first word names.*HARNESS-CLI-2/)
    for (const file of ["cli/src/command/npm/ci.ts", "cli/src/command/lane/gate.test.ts", "cli/src/command/contexts/search-eval.json", "cli/src/command/version.ts"]) assert.equal(findingOf(file), undefined, file)
})

void test("a new file in core/ is red today; one that was there is excepted until its date", () => {
    caught("cli/src/core/app/new-thing.ts", "never.cli-core", "SHAPE_TARGET", /a command goes to command\/<group>\/.*HARNESS-CLI-1/)
    caught("cli/src/core/brand-new/one.ts", "never.cli-core", "SHAPE_TARGET", /HARNESS-CLI-1/)
    assert.equal(findingOf("cli/src/core/app/check.ts"), undefined)
    assert.ok(findingsOf(["cli/src/core/app/check.ts"], "2027-02-01").some((finding) => finding.code === "SHAPE_EXCEPTION_EXPIRED" && finding.path === "cli/src/core/app/"))
})

void test("a file that left core/ leaves the list: its name alone is stale", () => {
    const stale = findingsOf(["cli/src/core/app/check.ts"]).filter((finding) => finding.code === "SHAPE_EXCEPTION_STALE").map((finding) => finding.path)
    assert.ok(stale.includes("cli/src/core/app/release.ts"))
    assert.ok(!stale.includes("cli/src/core/app/check.ts"))
})
