import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { captureGitSync } from "../../shared/git.js"
import { judgeShapePicks } from "./shape-pick.js"

const put = (root: string, files: Readonly<Record<string, string>>): void => {
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), text)
    }
}

const folder = (files: Readonly<Record<string, string>>): string => {
    const root = mkdtempSync(join(tmpdir(), "shape-pick-"))
    put(root, files)
    return root
}

const knowledge = (): string =>
    folder({
        "grammar/about.yaml": "holds: the families\nfamilies: [core, other]\n",
        "ui/pick/act/thing.choose.role.yaml": [
            "ask: Which thing?",
            "look: [it]",
            "rows:",
            "  - { row: list, when: a list, use: DataList }",
            "  - { row: by-family, when: a family says, use: by-grammar }",
            "  - { row: on, when: it is another question, see: thing.choose.look }",
            "  - { row: nothing, when: nothing is drawn, use: none, how: write nothing }",
            "",
        ].join("\n"),
        "grammar/core/pick/act/thing.choose.role.yaml": "rows:\n  - { row: by-family, use: CoreThing }\n",
        "grammar/other/pick/act/thing.choose.role.yaml": "rows:\n  - { row: by-family, use: OtherThing }\n",
        "grammar/other/pick/act/only.choose.one.yaml": "ask: Which?\nlook: [it]\nrows:\n  - { row: a, when: a, use: A }\n",
        "ui/use/thing/thing.choose.look.yaml": "ask: Which look?\nrows:\n  - { row: plain, when: always, then: plain }\n",
    })

const record = (parts: string): string => `title: T\nparts:\n${parts}shapes: {}\n`

const app = (parts: string, extra: Readonly<Record<string, string>> = {}): string =>
    folder({ "hfs.json": JSON.stringify({ sides: { fe: { grammar: "core" } } }), "fe/apps/web/src/components/blocks/One/shape.yaml": record(parts), ...extra })

const lines = async (root: string, all = true): Promise<string[]> => (await judgeShapePicks(root, knowledge(), all)).findings.map((finding) => `${finding.part}: ${finding.says}`)

const part = (id: string, body: string): string => `  ${id}: { title: T, ${body} }\n`

void test("a part with a component and a pick that exists is green, in pick files and truths alike", async () => {
    const root = app(
        part("list", "component: DataList, pick: 'thing.choose.role:list'") +
            part("fam", "component: CoreThing, pick: 'thing.choose.role:by-family'") +
            part("look", "component: Text, pick: 'thing.choose.look:plain'") +
            part("on", "component: Any, pick: 'thing.choose.role:on'") +
            part("nothing", "component: Any, pick: 'thing.choose.role:nothing'") +
            part("free", "component: Any, pick: none, why: no row fits") +
            part("why", "component: Other, pick: 'thing.choose.role:list', why: the rows are cards") +
            part("two", "component: Other, pick: ['thing.choose.role:list', 'thing.choose.look:plain']") +
            part("gone", "place: omitted") +
            part("moved", "place: page"),
    )
    assert.deepEqual(await lines(root), [])
})

void test("a missing component or pick, and none without a why, are red", async () => {
    const found = await lines(app(part("a", "pick: 'thing.choose.role:list'") + part("b", "component: X") + part("c", "component: X, pick: none")))
    assert.equal(found.length, 3)
    assert.match(found[0] ?? "", /^a: has no component/)
    assert.match(found[1] ?? "", /^b: has no pick/)
    assert.match(found[2] ?? "", /^c: pick is none with no why/)
})

void test("a choice or a row that does not exist is red with what does", async () => {
    const found = await lines(app(part("a", "component: X, pick: 'thing.choose.nope:list'") + part("b", "component: X, pick: 'thing.choose.role:nope'") + part("c", "component: A, pick: 'only.choose.one:a'") + part("d", "component: A, pick: thing")))
    assert.match(found[0] ?? "", /^a: thing\.choose\.nope is no choice/)
    assert.match(found[1] ?? "", /^b: thing\.choose\.role has no row nope; its rows: list, by-family, on, nothing$/)
    assert.match(found[2] ?? "", /^c: only\.choose\.one is a choice of other alone, and this app is core/)
    assert.match(found[3] ?? "", /^d: thing is not a choice and its row/)
})

void test("another component than the row's, one pick and no why, is red", async () => {
    const found = await lines(app(part("a", "component: Table, pick: 'thing.choose.role:list'") + part("b", "component: OtherThing, pick: ['thing.choose.role:by-family']")))
    assert.deepEqual(found, ["a: is drawn with Table, and thing.choose.role:list draws DataList: say why, or draw it with DataList", "b: is drawn with OtherThing, and thing.choose.role:by-family draws CoreThing: say why, or draw it with CoreThing"])
})

void test("without --all the records the branch changed are judged, and none changed is none judged", async () => {
    const root = app(part("a", "component: Table, pick: 'thing.choose.role:list'"))
    const git = (...args: string[]): void => {
        const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], root)
        assert.equal(run.exitCode, 0, run.stderr)
    }
    git("init", "-q", "-b", "lane")
    git("add", "-A")
    git("commit", "-q", "-m", "base")
    git("update-ref", "refs/remotes/origin/dev", "HEAD")
    const same = await judgeShapePicks(root, knowledge(), false)
    assert.deepEqual([same.judged, same.findings.length], [0, 0])
    put(root, { "fe/apps/web/src/components/blocks/Two/shape.yaml": record(part("b", "component: DataList, pick: 'thing.choose.role:nope'")) })
    const changed = await judgeShapePicks(root, knowledge(), false)
    assert.equal(changed.judged, 1)
    assert.deepEqual(changed.findings.map((finding) => finding.file), ["fe/apps/web/src/components/blocks/Two/shape.yaml"])
})

void test("a record the branch adds is in English; an old one that changed or moved keeps its words", async () => {
    const drawn = part("a", "component: DataList, pick: 'thing.choose.role:list'")
    const vietnamese = (title: string): string => `title: ${title}\nparts:\n${drawn}shapes: {}\n`
    const blocks = "fe/apps/web/src/components/blocks"
    const root = app(drawn, { [`${blocks}/Old/shape.yaml`]: vietnamese("Khoá API"), "gallery/shapes/blocks/Moved/shape.yaml": vietnamese("Đơn hàng: của tôi".replace(":", " -")) })
    const git = (...args: string[]): void => {
        const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], root)
        assert.equal(run.exitCode, 0, run.stderr)
    }
    git("init", "-q", "-b", "lane")
    git("add", "-A")
    git("commit", "-q", "-m", "base")
    git("update-ref", "refs/remotes/origin/dev", "HEAD")
    put(root, {
        [`${blocks}/Old/shape.yaml`]: `${vietnamese("Khoá API")}purpose: Người dùng xem khoá\n`,
        [`${blocks}/Moved/shape.yaml`]: vietnamese("Đơn hàng - của tôi"),
        [`${blocks}/New/shape.yaml`]: `# ghi chú tiếng Việt\n${vietnamese("Hoá đơn")}purpose: Khách xem hoá đơn\n`,
        [`${blocks}/New/shape.json`]: JSON.stringify({ filled: { rows: [{ name: "Đơn 12", total: "120.000 ₫" }] } }),
        [`${blocks}/Moved/shape.json`]: JSON.stringify({ filled: { name: "Đơn 12" } }),
        [`${blocks}/English/shape.json`]: JSON.stringify({ filled: { name: "Order 12", total: "120.000 ₫" } }),
        [`${blocks}/English/shape.yaml`]: `${vietnamese("Invoices")}purpose: "A customer reads their invoices — 20 € at most…"\n`,
    })
    const { findings } = await judgeShapePicks(root, knowledge(), false)
    assert.deepEqual(findings.map((finding) => finding.file), [`${blocks}/New/shape.yaml`, `${blocks}/New/shape.json`])
    assert.match(findings[1]?.says ?? "", /not in English: "Đơn 12"\. Write/u)
    assert.match(findings[0]?.says ?? "", /not in English: "Hoá đơn", "Khách xem hoá đơn"\. Write/u)
    assert.deepEqual((await judgeShapePicks(root, knowledge(), true)).findings, [])
})

void test("the parts of a view are judged with its name, and a record under node_modules is not one", async () => {
    const view = "title: T\nshapes: {}\nviews:\n  add:\n    parts:\n      a: { title: T, component: Table, pick: 'thing.choose.role:list' }\n    shapes: {}\n"
    const root = app(part("b", "component: DataList, pick: 'thing.choose.role:list'"), {
        "fe/apps/web/src/app/[locale]/about/shape.yaml": view,
        "fe/apps/web/node_modules/x/shape.yaml": view,
    })
    assert.deepEqual(await lines(root), ["add/a: is drawn with Table, and thing.choose.role:list draws DataList: say why, or draw it with DataList"])
})

void test("records without a family in hfs.json, and no origin/dev without --all, are refused", async () => {
    const bare = folder({ "hfs.json": "{}", "fe/apps/web/src/components/blocks/One/shape.yaml": record(part("a", "component: X, pick: none, why: w")) })
    await assert.rejects(judgeShapePicks(bare, knowledge(), true), /sides\.fe\.grammar/)
    const alone = app(part("a", "component: X, pick: none, why: w"))
    assert.equal(captureGitSync(["init", "-q"], alone).exitCode, 0)
    await assert.rejects(judgeShapePicks(alone, knowledge(), false), /origin\/dev/)
})

const page = (body: string): string =>
    folder({ "hfs.json": JSON.stringify({ sides: { fe: { grammar: "core" } } }), "fe/apps/web/src/features/pages/OnePage/shape.yaml": `title: T\n${body}parts:\n${part("list", "component: DataList, pick: 'thing.choose.role:list'")}` })

void test("a shape of a page or a block names a leading part it has, and a page what only it has", async () => {
    const found = await lines(page("shapes: { ready: { title: R, has: [list] }, gone: { title: G, has: [list], leads: other } }\nviews: { side: { shapes: { open: { title: O, has: [list], leads: list } } } }\n"))
    assert.equal(found.length, 3)
    assert.match(found[0] ?? "", /^-: is a page with no own/)
    assert.match(found[1] ?? "", /^ready: is a shape with no leads/)
    assert.match(found[2] ?? "", /^gone: is led by other, which it does not have; its parts: list$/)
    assert.deepEqual(await lines(page("own: The two sides and the way between them\nshapes: { ready: { title: R, has: [list], leads: list } }\n")), [])
})
