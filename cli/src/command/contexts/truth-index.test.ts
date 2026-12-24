import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { readTruthTree } from "../../shared/truth-tree.js"
import { briefPages, judgeBrief } from "./brief.js"
import type { TruthFinding } from "./truth-gate.js"

type Files = Readonly<Record<string, string>>

const rule = (id: string, ask: string): string => `id: ${id}\nask: ${ask}\nscope: every grammar\nanswer: Yes.\nview: { page: common.md, heading: Space }\n`

/** A brief that leads to every truth there is. */
const GREEN: Files = {
    "contexts/grammar/index.yaml": "schema: starci/grammar\ngrammars: [core]\nkinds:\n  rule/space: gaps\n",
    "contexts/grammar/rule/space/gap.size.yaml": `${rule("gap.size", "Is a gap a step?")}free: which step\n`,
    "contexts/grammar/rule/scan/card.depth.yaml": rule("card.depth", "Has a card one depth?"),
    "contexts/update/index.yaml": "schema: starci/update\n",
    "contexts/update/harness/add-flag.yaml": "id: update.harness.add-flag\ntitle: Add a flag\nwhen: you add a flag\ndo: [write it]\n",
    "contexts/ui/think.md": "# Think\n",
    "contexts/brief/index.yaml": "schema: starci/brief\ntitle: What to read\nintro: Find your job.\n",
    "contexts/brief/part/ui.yaml": "id: brief.ui\ntitle: Screens\ncovers: what stands on a screen\nnot: how it is written (Harness)\norder: 10\nread:\n  - { open: contexts/ui/think.md, for: the order of thought }\n  - { under: Rules, open: contexts/grammar/rule/, for: the rules }\n",
    "contexts/brief/part/harness.yaml": "id: brief.harness\ntitle: Harness\ncovers: this repository\nnot: a screen (Screens)\norder: 20\nmoments: harness\nread:\n  - { open: \"<app>/README.md\" }\n",
    "contexts/brief/job/screen.yaml": "id: brief.job.screen\nwhen: you draw a screen\nparts: [ui, harness]\norder: 10\n",
}

const inTree = <T>(files: Files, use: (knowledge: string) => T): T => {
    const root = mkdtempSync(join(tmpdir(), "brief-"))
    try {
        for (const [path, content] of Object.entries({ ...GREEN, ...files })) {
            if (content === "") continue
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        return use(join(root, "contexts"))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const judged = (files: Files): TruthFinding[] => inTree(files, (knowledge) => judgeBrief(knowledge, readTruthTree(knowledge), (anchor) => anchor === "contexts/ui/think.md#order"))
const only = (files: Files, file: string, says: RegExp): void => {
    const found = judged(files)
    assert.deepEqual(found.map((one) => one.file), [file], JSON.stringify(found))
    assert.match(found[0]?.detail ?? "", says)
}

const UI = "contexts/brief/part/ui.yaml"
const ui = (from: string, to: string): Files => {
    const text = GREEN[UI] ?? ""
    assert.ok(text.includes(from))
    return { [UI]: text.replace(from, to) }
}

void test("a brief that leads to everything once is green, and a tree without a brief is not judged", () => {
    assert.deepEqual(inTree({}, (knowledge) => readTruthTree(knowledge).faults), [])
    assert.deepEqual(judged({}), [])
    assert.deepEqual(judged(ui("think.md", "think.md#order")), [])
    assert.deepEqual(judged({ "contexts/brief/index.yaml": "", "contexts/brief/part/ui.yaml": "", "contexts/brief/part/harness.yaml": "", "contexts/brief/job/screen.yaml": "" }), [])
})

void test("main.md has the jobs and the domains, a part its readings, an index one line a truth", () => {
    const pages = inTree({}, (knowledge) => new Map(briefPages(readTruthTree(knowledge)).map((page) => [page.file, page.text])))
    const main = pages.get("brief/main.md") ?? ""
    assert.match(main, /- When you draw a screen: \[Screens\]\(part\/ui\.md\), \[Harness\]\(part\/harness\.md\)/)
    assert.match(main, /- \[Screens\]\(part\/ui\.md\): what stands on a screen\. Not: how it is written \(Harness\)\./)
    const screens = pages.get("brief/part/ui.md") ?? ""
    assert.match(screens, /- \[ui\/think\.md\]\(\.\.\/\.\.\/ui\/think\.md\): the order of thought/)
    assert.match(screens, /## Rules\n\n- the rules: .*\[space\]\(\.\.\/\.\.\/grammar\/rule\/space\/index\.md\) \(gaps\)/)
    const harness = pages.get("brief/part/harness.md") ?? ""
    assert.match(harness, /- `<app>\/README\.md`/)
    assert.match(harness, /## When you change it\n\n- When you add a flag: \[update\/harness\/add-flag\.yaml\]\(\.\.\/\.\.\/update\/harness\/add-flag\.yaml\)/)
    assert.match(pages.get("grammar/rule/space/index.md") ?? "", /- Is a gap a step\? \[gap\.size\]\(gap\.size\.yaml\) Free: which step/)
})

void test("a reading that is not there is refused, and so is a page of the brief as a reading", () => {
    only(ui("think.md", "gone.md"), "brief/part/ui.yaml", /opens contexts\/ui\/gone\.md, which is no truth/)
    only(ui("think.md", "think.md#gone"), "brief/part/ui.yaml", /think\.md#gone/)
    only(ui("contexts/ui/think.md", "contexts/brief/part/harness.md"), "brief/part/ui.yaml", /a page of the brief/)
})

void test("an index or a moment no part leads to is refused, and so is one two parts lead to", () => {
    only(ui("contexts/grammar/rule/,", "contexts/grammar/rule/space/index.md,"), "grammar/rule/scan/index.md", /is opened by no part/)
    only({ "contexts/brief/part/harness.yaml": (GREEN["contexts/brief/part/harness.yaml"] ?? "").replace("moments: harness\n", "") }, "update/harness/add-flag.yaml", /is listed by no part/)
    only({ "contexts/brief/part/harness.yaml": (GREEN["contexts/brief/part/harness.yaml"] ?? "").replace("\"<app>/README.md\"", "contexts/ui/think.md") }, "brief/part/ui.yaml", /and so does brief\/part\/harness\.yaml/)
})

void test("a part no job names is refused, and a job that names no part", () => {
    only({ "contexts/brief/job/screen.yaml": (GREEN["contexts/brief/job/screen.yaml"] ?? "").replace("[ui, harness]", "[ui]") }, "brief/part/harness.yaml", /named by no job/)
    only({ "contexts/brief/job/screen.yaml": (GREEN["contexts/brief/job/screen.yaml"] ?? "").replace("[ui, harness]", "[ui, harness, gone]") }, "brief/job/screen.yaml", /names the part gone/)
})

void test("a page too long to read whole is refused: main.md, a part, an index", () => {
    const many = (count: number, make: (at: number) => readonly [string, string]): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => make(at)))
    only(many(40, (at) => [`contexts/brief/job/j${String(at)}.yaml`, `id: brief.job.j${String(at)}\nwhen: you do ${String(at)}\nparts: [ui]\norder: ${String(at)}\n`]), "brief/main.md", /may have 40/)
    only(many(60, (at) => [`contexts/update/harness/m${String(at)}.yaml`, `id: update.harness.m${String(at)}\ntitle: M${String(at)}\nwhen: you do ${String(at)}\ndo: [it]\n`]), "brief/part/harness.md", /may have 60/)
    only(many(80, (at) => [`contexts/grammar/rule/space/r${String(at)}.yaml`, rule(`r${String(at)}`, `Is ${String(at)} a step?`)]), "grammar/rule/space/index.md", /may have 80/)
})
