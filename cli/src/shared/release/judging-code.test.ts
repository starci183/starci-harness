import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { judgeId, judgingFiles } from "./judging-code.js"
import { viewTree } from "./tree-view.js"

const HERE = "cli/src/shared/release"
const FILES = {
    [`${HERE}/check-cache.ts`]: 'import { git } from "../git.js"\nimport { rows } from "./rows.js"\n',
    [`${HERE}/check-steps.ts`]: 'import { run } from "../heavy/index.js"\n',
    [`${HERE}/rows.ts`]: "export const rows = 1\n",
    [`${HERE}/unasked.ts`]: "export const unasked = 1\n",
    "cli/src/shared/git.ts": "export const git = 1\n",
    "cli/src/shared/heavy/index.ts": 'import { back } from "../release/unasked.js"\nexport const run = 1\n',
    "packages/hfs/cache/hash.mts": "export const hash = 1\n",
    "packages/hfs/cache/jsonl.mts": "export const jsonl = 1\n",
}

void test("the judging code is what the gate's own folder reaches in itself: a change of how a process is started or waits voids no record", (t) => {
    const root = mkdtempSync(join(tmpdir(), "starci-judge-"))
    t.after(() => {
        rmSync(root, { recursive: true, force: true })
    })
    for (const [path, text] of Object.entries(FILES)) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), text)
    }
    /** The id of the same tree with one file at another content. */
    const idWith = (moved?: string): string => judgeId(root, viewTree(root, new Map(Object.keys(FILES).map((path) => [path, path === moved ? "moved" : "first"])), () => ""))
    const judging = [`${HERE}/check-cache.ts`, `${HERE}/check-steps.ts`, `${HERE}/rows.ts`, "packages/hfs/cache/hash.mts", "packages/hfs/cache/jsonl.mts"]
    assert.deepEqual(judgingFiles(root, { ids: new Map(Object.keys(FILES).map((path) => [path, "first"])) }), judging)
    for (const path of Object.keys(FILES)) assert.equal(idWith(path) !== idWith(), judging.includes(path), path)
})
