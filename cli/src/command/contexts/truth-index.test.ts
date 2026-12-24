import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { readTruthTree } from "../../shared/truth-tree.js"
import { indexPages, judgeIndex } from "./truth-index.js"

type Files = Readonly<Record<string, string>>

const truth = (ask: string): string => `ask: ${ask}\nanswer: Yes.\n`

/** A small and a large domain, and the way into both. */
const GREEN: Files = {
    "ui/about.yaml": "holds: what a screen holds\nnot: how a component looks (grammar)\n",
    "ui/state/about.yaml": "holds: what a region shows while it waits\n",
    "ui/state/wait.yaml": truth("Does a wait keep its size?"),
    "code/about.yaml": "holds: how code is written\n",
    "code/be/about.yaml": "holds: the server\n",
    "code/be/error/about.yaml": "holds: what is thrown\n",
    "code/be/data/about.yaml": "holds: what is stored\n",
    ...Object.fromEntries(Array.from({ length: 45 }, (_, at) => [`code/be/error/e${String(at)}.yaml`, truth(`Is ${String(at)} an error?`)])),
    ...Object.fromEntries(Array.from({ length: 45 }, (_, at) => [`code/be/data/d${String(at)}.yaml`, truth(`Is ${String(at)} stored?`)])),
    "constraints/every-task.yaml": "when: you start any task\nneeds:\n  - { know: the laws, where: ui, missing: stop }\n",
    "constraints/back-end.yaml": "when: you write a server\nneeds:\n  - { know: what is thrown, where: code/be/error, missing: stop }\n  - { know: what is stored, where: code/be/data, missing: leave }\n  - { know: the states, where: ui/state, missing: leave }\n",
}

const inTree = <T>(files: Files, use: (tree: ReturnType<typeof readTruthTree>) => T): T => {
    const knowledge = mkdtempSync(join(tmpdir(), "index-"))
    try {
        for (const [path, content] of Object.entries({ ...GREEN, ...files })) {
            if (content === "") continue
            mkdirSync(dirname(join(knowledge, path)), { recursive: true })
            writeFileSync(join(knowledge, path), content)
        }
        return use(readTruthTree(knowledge))
    } finally {
        rmSync(knowledge, { recursive: true, force: true })
    }
}

const pagesOf = (files: Files): ReadonlyMap<string, string> => inTree(files, (tree) => new Map(indexPages(tree).map((page) => [page.file, page.text])))
const faults = (files: Files): string[] => inTree(files, (tree) => judgeIndex(tree).map((one) => `${one.kind} ${one.file} ${one.detail}`))

void test("main.md leads a job to its constraints and its domains, every task first, and says what a domain is not", () => {
    const main = pagesOf({}).get("index/main.md") ?? ""
    assert.match(main, /## By job\n\n- When you start any task: \[every-task\]\(\.\.\/constraints\/every-task\.yaml\), then \[ui\]\(part\/ui\.md\)\n- When you write a server: \[back-end\]\(\.\.\/constraints\/back-end\.yaml\), then \[code\]\(part\/code\.md\), \[ui\]\(part\/ui\.md\)\n/)
    assert.match(main, /- \[ui\]\(part\/ui\.md\): what a screen holds\. Not: how a component looks \(grammar\)/)
})

void test("a small domain lists its truths on its part, a large one its folders, and no page gives an answer", () => {
    const pages = pagesOf({})
    assert.deepEqual([...pages.keys()], ["index/main.md", "index/part/ui.md", "index/part/code.md", "index/part/code/be/data.md", "index/part/code/be/error.md"])
    assert.match(pages.get("index/part/ui.md") ?? "", /## state: what a region shows while it waits\n\n- Does a wait keep its size\? `contexts\/ui\/state\/wait\.yaml`/)
    assert.match(pages.get("index/part/code.md") ?? "", /- \[be\/error\]\(code\/be\/error\.md\): what is thrown/)
    assert.match(pages.get("index/part/code/be/error.md") ?? "", /- Is 3 an error\? `contexts\/code\/be\/error\/e3\.yaml`/)
    assert.ok([...pages.values()].every((text) => !text.includes("Yes.")))
})

void test("a part with too many folders names the folders of one parent on one line", () => {
    const topics = (parent: string, count: number): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => [0, 1].map((one) => [`code/${parent}/t${String(at)}/${String(one)}.yaml`, truth(`Is ${parent} ${String(at)} ${String(one)}?`)] as const)).flat())
    const part = pagesOf({ "code/fe/about.yaml": "holds: the client\n", ...topics("fe", 70) }).get("index/part/code.md") ?? ""
    assert.match(part, /^- fe: the client: \[t0\]\(code\/fe\/t0\.md\), \[t1\]/m)
    assert.match(part, /^- \[be\/error\]/m)
})

void test("a tree every folder of which says what it holds has a way in", () => {
    assert.deepEqual(faults({}), [])
})

void test("a folder without its about.yaml is refused, the domain too", () => {
    assert.match(faults({ "ui/state/about.yaml": "" }).join("\n"), /^index ui\/state\/about\.yaml is not there/)
    assert.match(faults({ "code/about.yaml": "" }).join("\n"), /^index code\/about\.yaml is not there/)
})

void test("a need that leads to an empty or an unknown place is refused", () => {
    const at = "constraints/every-task.yaml"
    for (const where of ["ui/words", "app"]) assert.match(faults({ [at]: (GREEN[at] ?? "").replace("where: ui,", `where: ${where},`) }).join("\n"), new RegExp(`^constraint constraints/every-task\\.yaml looks for "the laws" in ${where}, which holds no truth`))
})

void test("a page too long to read whole is refused: main.md, a part, a folder", () => {
    const many = (count: number, make: (at: string) => readonly [string, string]): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => make(String(at))))
    assert.match(faults(many(30, (at) => [`constraints/j${at}.yaml`, `when: you do ${at}\nneeds:\n  - { know: a, where: ui, missing: stop }\n`])).join("\n"), /^index index\/main\.md has \d+ lines and may have 40/)
    assert.match(faults(many(61, (at) => [`ui/r${at}.yaml`, truth(`Is ${at} right?`)])).join("\n"), /^index index\/part\/ui\.md has 62 lines and may have 60/)
    assert.match(faults(many(81, (at) => [`ui/state/r${at}.yaml`, truth(`Is ${at} right?`)])).join("\n"), /^index index\/part\/ui\/state\.md has 82 lines and may have 80/)
})
