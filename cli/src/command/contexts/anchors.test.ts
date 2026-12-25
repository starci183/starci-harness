// The anchor check (shared/contexts/anchors.ts): one place an id, and no link that names nothing.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { anchorTable, checkAnchors } from "../../shared/contexts/anchors.js"
import type { AnchorReport } from "../../shared/contexts/anchors.js"
import { readCorpus } from "../../shared/contexts/corpus.js"

const judged = (files: Readonly<Record<string, string>>): AnchorReport => {
    const root = mkdtempSync(join(tmpdir(), "anchors-"))
    try {
        for (const [path, content] of Object.entries(files)) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        return checkAnchors(anchorTable(readCorpus(root)))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const RULES = "# Rules\n\n## BE-ERROR-1 One envelope\n\nText.\n\n## Where to look\n\nText.\n"

void test("a link to a heading, to a rule and to a file that is there is green", () => {
    const report = judged({
        "contexts/code/rules.md": RULES,
        "contexts/code/other.md": "# Other\n\n[a](rules.md#where-to-look), [b](rules.md#be-error-1-one-envelope), [c](rules.md), [d](rules.md#L3)\n",
    })
    assert.deepEqual([report.duplicates, report.dangling], [[], []])
})

void test("a link to a heading or a file that is not there is dangling, with the line that names it", () => {
    const report = judged({ "contexts/code/rules.md": RULES, "contexts/code/other.md": "# Other\n\n[a](rules.md#gone)\n[b](lost.md)\n" })
    assert.deepEqual(report.dangling.map(({ ref, from, line }) => [ref, from, line]), [
        ["contexts/code/rules.md#gone", "contexts/code/other.md", 3],
        ["contexts/code/lost.md", "contexts/code/other.md", 4],
    ])
})

void test("an id two places declare is a duplicate", () => {
    const report = judged({ "contexts/code/rules.md": RULES, "contexts/code/again.md": "# Again\n\n## BE-ERROR-1 Another envelope\n\nText.\n" })
    assert.deepEqual(report.duplicates.map(({ id, places }) => [id, places.length]), [["BE-ERROR-1", 2]])
})
