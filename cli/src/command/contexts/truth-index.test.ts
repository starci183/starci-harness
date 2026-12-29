import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { readFlowTree } from "../../shared/flow-tree.js"
import type { FlowTree } from "../../shared/flow-tree.js"
import { readTruthTree } from "../../shared/truth-tree.js"
import { indexPages, judgeIndex } from "./truth-index.js"

type Files = Readonly<Record<string, string>>

/** flows/ and hooks/ stand beside contexts/. */
const BESIDE = ".."
const truth = (ask: string): string => `ask: ${ask}\nanswer: Yes.\n`

/** A small and a large domain, and the way into both. */
const GREEN: Files = {
    "ui/about.yaml": "holds: what a screen holds\ntype: law\nnot: how a component looks (grammar)\n",
    "ui/state/about.yaml": "holds: what a region shows while it waits\n",
    "ui/state/wait.yaml": truth("Does a wait keep its size?"),
    "code/about.yaml": "holds: how code is written\ntype: law\n",
    "code/be/about.yaml": "holds: the server\n",
    "code/be/error/about.yaml": "holds: what is thrown\n",
    "code/be/data/about.yaml": "holds: what is stored\n",
    ...Object.fromEntries(Array.from({ length: 45 }, (_, at) => [`code/be/error/e${String(at)}.yaml`, truth(`Is ${String(at)} an error?`)])),
    ...Object.fromEntries(Array.from({ length: 45 }, (_, at) => [`code/be/data/d${String(at)}.yaml`, truth(`Is ${String(at)} stored?`)])),
    [`${BESIDE}/hooks/worktree.yaml`]: "when: files change\nstart: [{ do: open it }]\nend: [{ do: close it }]\nstopped: leave it\ndone: it is gone\n",
    [`${BESIDE}/flows/back-end.yaml`]: "when: you write a server\nguideline:\n  - { know: what is thrown, where: code/be/error, missing: stop }\n  - { know: what is stored, where: code/be/data, missing: leave }\n  - { know: the states, where: ui/state, missing: leave }\nsteps: [{ do: write }]\n",
}

const inTree = <T>(files: Files, use: (tree: ReturnType<typeof readTruthTree>, flows: FlowTree) => T): T => {
    const root = mkdtempSync(join(tmpdir(), "index-"))
    const knowledge = join(root, "contexts")
    try {
        for (const [path, content] of Object.entries({ ...GREEN, ...files })) {
            if (content === "") continue
            mkdirSync(dirname(join(knowledge, path)), { recursive: true })
            writeFileSync(join(knowledge, path), content)
        }
        return use(readTruthTree(knowledge), readFlowTree(root))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const pagesOf = (files: Files): ReadonlyMap<string, string> => inTree(files, (tree, flows) => new Map(indexPages(tree, flows).map((page) => [page.file, page.text])))
const faults = (files: Files): string[] => inTree(files, (tree, flows) => judgeIndex(tree, flows).map((one) => `${one.kind} ${one.file} ${one.detail}`))

void test("main.md leads a job to its flow and its domains, names the hooks with their case, and says what a domain is not", () => {
    const main = pagesOf({}).get("index/main.md") ?? ""
    assert.match(main, /## By job\n- When you write a server: \[back-end\]\(\.\.\/\.\.\/flows\/back-end\.yaml\), then \[code\]\(domains\/code\.md\), \[ui\]\(domains\/ui\.md\)\n## Hooks\n- One of them opens and closes a stage that changes files: \[worktree\]\(\.\.\/\.\.\/hooks\/worktree\.yaml\) when files change\n## By domain\n/)
    assert.match(main, /## By domain\n### law: [^\n]*`strict`[^\n]*\n- \[ui\]/)
    assert.match(main, /- \[ui\]\(domains\/ui\.md\): what a screen holds\. Not: how a component looks \(grammar\)/)
})

void test("a job that leaves a name to the task reads one folder of the domain, and main.md says so", () => {
    const flow = GREEN[`${BESIDE}/flows/back-end.yaml`] ?? ""
    const main = pagesOf({ [`${BESIDE}/flows/back-end.yaml`]: flow.replace("where: code/be/error", "where: code/be/<concern>") }).get("index/main.md") ?? ""
    assert.match(main, /then \[code\]\(domains\/code\.md\) \(`code\/be\/<concern>`: one of them, not all\), \[ui\]\(domains\/ui\.md\)\n/)
})

void test("a small domain lists its truths on its page, a large one its folders, and no page gives an answer", () => {
    const pages = pagesOf({})
    assert.deepEqual([...pages.keys()], ["index/main.md", "index/domains/ui.md", "index/domains/code.md", "index/domains/code/be/data.md", "index/domains/code/be/error.md"])
    assert.match(pages.get("index/domains/ui.md") ?? "", /## state: what a region shows while it waits\n\n- Does a wait keep its size\? `contexts\/ui\/state\/wait\.yaml`/)
    assert.match(pages.get("index/domains/code.md") ?? "", /- \[be\/error\]\(code\/be\/error\.md\): what is thrown/)
    assert.match(pages.get("index/domains/code/be/error.md") ?? "", /- Is 3 an error\? `contexts\/code\/be\/error\/e3\.yaml`/)
    assert.ok([...pages.values()].every((text) => !text.includes("Yes.")))
})

void test("a domain with too many folders names the folders of one parent on one line", () => {
    const topics = (parent: string, count: number): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => [0, 1].map((one) => [`code/${parent}/t${String(at)}/${String(one)}.yaml`, truth(`Is ${parent} ${String(at)} ${String(one)}?`)] as const)).flat())
    const domain = pagesOf({ "code/fe/about.yaml": "holds: the client\n", ...topics("fe", 70) }).get("index/domains/code.md") ?? ""
    assert.match(domain, /^- fe: the client: \[t0\]\(code\/fe\/t0\.md\), \[t1\]/m)
    assert.match(domain, /^- \[be\/error\]/m)
})

void test("a tree every folder of which says what it holds has a way in", () => {
    assert.deepEqual(faults({}), [])
})

void test("a folder without its about.yaml is refused, the domain too", () => {
    assert.match(faults({ "ui/state/about.yaml": "" }).join("\n"), /^index ui\/state\/about\.yaml is not there/)
    assert.match(faults({ "code/about.yaml": "" }).join("\n"), /^index code\/about\.yaml is not there/)
})

void test("a page too long to read whole is refused: main.md, a domain, a folder", () => {
    const many = (count: number, make: (at: string) => readonly [string, string]): Files => Object.fromEntries(Array.from({ length: count }, (_, at) => make(String(at))))
    assert.match(faults(many(40, (at) => [`${BESIDE}/flows/j${at}.yaml`, `when: you do ${at}\nguideline:\n  - { know: a, where: ui, missing: stop }\nsteps: [{ do: it }]\n`])).join("\n"), /^index index\/main\.md has \d+ lines and may have 42/)
    assert.match(faults(many(61, (at) => [`ui/r${at}.yaml`, truth(`Is ${at} right?`)])).join("\n"), /^index index\/domains\/ui\.md has 62 lines and may have 60/)
    assert.match(faults(many(81, (at) => [`ui/state/r${at}.yaml`, truth(`Is ${at} right?`)])).join("\n"), /^index index\/domains\/ui\/state\.md has 82 lines and may have 80/)
})

void test("the domains stand in groups by their type, and a page says its type, a folder with another one on its line", () => {
    const creative: Files = { "creative/about.yaml": "holds: how to make what is left free\ntype: creative\n", "creative/words.yaml": truth("How are words made?") }
    const main = pagesOf(creative).get("index/main.md") ?? ""
    assert.match(main, /### law: [^\n]*\n(?:- [^\n]*\n)+### creative: [^\n]*`zone`[^\n]*\n- \[creative\]/)
    assert.doesNotMatch(main, /### model/)
    const small = pagesOf({ "ui/state/about.yaml": "holds: the states\ntype: model\n" }).get("index/domains/ui.md") ?? ""
    assert.match(small, /^# ui\n\n<!--[^\n]*-->\n\nType: law/)
    assert.match(small, /## state \(model\): the states/)
})

void test("the folders of one part of a domain stand law, model, creative, each with its type when they differ", () => {
    const many = (folder: string): Files => Object.fromEntries(Array.from({ length: 30 }, (_, at) => [`code/be/${folder}/t${String(at)}.yaml`, truth(`Is ${folder} ${String(at)} right?`)]))
    const domain = pagesOf({ "code/be/bold/about.yaml": "holds: free\ntype: creative\n", "code/be/copy/about.yaml": "holds: to copy\ntype: model\n", ...many("bold"), ...many("copy") }).get("index/domains/code.md") ?? ""
    assert.match(domain, /- \[be\/data\]\([^)]*\) \(law\): [^\n]*\n- \[be\/error\]\([^)]*\) \(law\): [^\n]*\n- \[be\/copy\]\([^)]*\) \(model\): to copy\n- \[be\/bold\]\([^)]*\) \(creative\): free/)
})
