// Where a file of the CLI may lie (contexts/harness/cli/top-folders.yaml, contexts/harness/cli/group.yaml): the slots never.cli-elsewhere and never.cli-group of
// contexts/hfs/harness-slot/, read from the real manifest, and what a dated exception of a slot covers. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { loadShapeManifest } from "./shape-manifest.js"
import { scanShape } from "./shape-scan.js"
import type { ShapeFinding } from "./shape-scan.js"


void test("the reusable app belongs at example/ and scattered examples stay forbidden", () => {
    for (const file of ["example/package.json", "example/be/src/features/api/tasks/create.ts", "example/fe/package.json"]) {
        assert.equal(findingOf(file), undefined, file)
    }
    assert.equal(findingOf("packages/sample/examples/app/package.json")?.code, "SHAPE_FORBIDDEN")
})
const root = fileURLToPath(new URL("../../../../", import.meta.url))
const manifest = loadShapeManifest(root)

const findingsOf = (files: readonly string[], today = "2026-12-24"): readonly ShapeFinding[] => scanShape(root, manifest, files, today).findings
const findingOf = (file: string): ShapeFinding | undefined => findingsOf([file]).find((finding) => finding.path === file)

void test("the repository-wide esm-dist check has only its one record file", () => {
    assert.equal(findingOf(".cache/check/esm-dist/packages.jsonl"), undefined)
    for (const file of [".cache/check/esm-dist/cli.jsonl", ".cache/check/esm-dist/packages.json", ".cache/check/esm-dist/sub/packages.jsonl"]) {
        assert.equal(findingOf(file)?.code, "SHAPE_UNPLACED", file)
    }
})

const caught = (file: string, slot: string, code: string, text: RegExp): void => {
    const finding = findingOf(file)
    assert.equal(finding?.code, code, file)
    assert.equal(finding.slot, slot, file)
    assert.match(finding.detail, text)
}

void test("contexts/harness/cli/top-folders.yaml: cli/src holds command/, shared/, main.ts and registry.ts", () => {
    for (const file of ["cli/src/helpers.ts", "cli/src/lib/text.ts", "cli/src/commands/npm/ci.ts"]) caught(file, "never.cli-elsewhere", "SHAPE_FORBIDDEN", /a command goes to command\/<group>\/ and what several groups use to shared\/ .*harness\/cli\/top-folders/)
    for (const file of ["cli/src/main.ts", "cli/src/registry.ts", "cli/src/shared/exec.ts", "cli/src/shared/heavy/index.ts"]) assert.equal(findingOf(file), undefined, file)
})

void test("contexts/harness/cli/group.yaml: a folder of command/ is one of the groups, one level deep", () => {
    for (const file of ["cli/src/command/deps/check.ts", "cli/src/command/lint.ts", "cli/src/command/lane/steps/merge.ts"]) caught(file, "never.cli-group", "SHAPE_FORBIDDEN", /put the command in the group its first word names.*harness\/cli\/group/)
    for (const file of ["cli/src/command/npm/ci.ts", "cli/src/command/lane/gate.test.ts", "cli/src/command/contexts/pick-index.ts", "cli/src/command/version.ts"]) assert.equal(findingOf(file), undefined, file)
})

void test("cli/src/core is gone: a file there is red like any other place outside the structure", () => {
    for (const file of ["cli/src/core/app/check.ts", "cli/src/core/one.ts"]) caught(file, "never.cli-elsewhere", "SHAPE_FORBIDDEN", /a command goes to command\/<group>\/ .*harness\/cli\/top-folders/)
})

void test("a dated exception covers the files it names, is stale once they are gone and red past its date", () => {
    const target = {
        ...manifest,
        slots: [{ id: "never.old", path: ["old/"], holds: "an old folder of a spec", rule: "a spec", presence: "forbidden" as const, enforce: "target" as const, exceptions: [{ path: "old/", until: "2027-01-31", owner: "a spec", why: "moves in one lane", files: ["a.ts", "b.ts"] }] }, ...manifest.slots],
    }
    const found = (files: readonly string[], today: string) => scanShape(root, target, files, today).findings.filter((finding) => finding.slot === "never.old").map((finding) => `${finding.code} ${finding.path}`)
    assert.deepEqual(found(["old/a.ts", "old/b.ts"], "2026-12-24"), [])
    assert.deepEqual(found(["old/a.ts", "old/c.ts"], "2026-12-24"), ["SHAPE_TARGET old/c.ts", "SHAPE_EXCEPTION_STALE old/b.ts"])
    assert.ok(found(["old/a.ts", "old/b.ts"], "2027-02-01").includes("SHAPE_EXCEPTION_EXPIRED old/"))
})
