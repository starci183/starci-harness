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

const record = (parts: string): string => `title: T\nparts:\n${parts}shapes: {}\n`

const AT = "node_modules/@starci/grammar"
const GRAMMAR: Readonly<Record<string, string>> = {
    [`${AT}/package.json`]: JSON.stringify({ name: "@starci/grammar", exports: { "./core": { types: "./dist/core/index.d.ts" } } }),
    [`${AT}/dist/core/index.d.ts`]: ["DataList", "Table", "Text"].map((name) => `export declare const ${name}: () => null;\n`).join(""),
}

const app = (parts: string, extra: Readonly<Record<string, string>> = {}): string =>
    folder({ ...GRAMMAR, "hfs.json": JSON.stringify({ sides: { fe: { grammar: "core" } } }), "fe/apps/web/src/components/blocks/One/shape.yaml": record(parts), ...extra })

const lines = async (root: string, all = true): Promise<string[]> => (await judgeShapePicks(root, all)).findings.map((finding) => `${finding.part}: ${finding.says}`)

const part = (id: string, body: string): string => `  ${id}: { title: T, ${body} }\n`

void test("a part that names a component of the Grammar is green, with or without a why", async () => {
    const root = app(part("list", "component: DataList") + part("why", "component: Table, why: rows are compared") + part("gone", "place: omitted") + part("moved", "place: page"))
    assert.deepEqual(await lines(root), [])
    assert.deepEqual((await judgeShapePicks(root, true)).notices, [])
})

void test("a part with no component, or one the Grammar does not export, is red", async () => {
    const found = await lines(app(part("a", "why: w") + part("b", "component: Nope")))
    assert.match(found[0] ?? "", /^a: has no component/)
    assert.match(found[1] ?? "", /^b: is drawn with Nope, which @starci\/grammar\/core does not export/)
})

void test("an old `pick` is read by nothing and is said once; without a Grammar no name is checked", async () => {
    const old = app(part("a", "component: DataList, pick: 'x.choose.y:z'") + part("b", "component: Table, pick: none"))
    const report = await judgeShapePicks(old, true)
    assert.deepEqual(report.findings, [])
    assert.match(report.notices.join(), /^2 part\(s\) still carry `pick`/)
    const bare = folder({ "hfs.json": JSON.stringify({ sides: { fe: { grammar: "core" } } }), "fe/apps/web/src/components/blocks/One/shape.yaml": record(part("a", "component: Nope")) })
    const unchecked = await judgeShapePicks(bare, true)
    assert.deepEqual(unchecked.findings, [])
    assert.match(unchecked.notices.join(), /no component name was checked/)
})

void test("without --all the records the branch changed are judged, and none changed is none judged", async () => {
    const root = app(part("a", "component: Table"))
    const git = (...args: string[]): void => {
        const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], root)
        assert.equal(run.exitCode, 0, run.stderr)
    }
    git("init", "-q", "-b", "lane")
    git("add", "-A")
    git("commit", "-q", "-m", "base")
    git("update-ref", "refs/remotes/origin/dev", "HEAD")
    const same = await judgeShapePicks(root, false)
    assert.deepEqual([same.judged, same.findings.length], [0, 0])
    put(root, { "fe/apps/web/src/components/blocks/Two/shape.yaml": record(part("b", "component: Nope")) })
    const changed = await judgeShapePicks(root, false)
    assert.equal(changed.judged, 1)
    assert.deepEqual(changed.findings.map((finding) => finding.file), ["fe/apps/web/src/components/blocks/Two/shape.yaml"])
})

void test("a record the branch adds is in English; an old one that changed or moved keeps its words", async () => {
    const drawn = part("a", "component: DataList")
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
    const { findings } = await judgeShapePicks(root, false)
    assert.deepEqual(findings.map((finding) => finding.file), [`${blocks}/New/shape.yaml`, `${blocks}/New/shape.json`])
    assert.match(findings[1]?.says ?? "", /not in English: "Đơn 12"\. Write/u)
    assert.match(findings[0]?.says ?? "", /not in English: "Hoá đơn", "Khách xem hoá đơn"\. Write/u)
    assert.deepEqual((await judgeShapePicks(root, true)).findings, [])
})

void test("the parts of a view are judged with its name, and a record under node_modules is not one", async () => {
    const view = "title: T\nshapes: {}\nviews:\n  add:\n    parts:\n      a: { title: T, component: Nope }\n    shapes: {}\n"
    const root = app(part("b", "component: DataList"), {
        "fe/apps/web/src/app/[locale]/about/shape.yaml": view,
        "fe/apps/web/node_modules/x/shape.yaml": view,
    })
    assert.match((await lines(root)).join(), /^add\/a: is drawn with Nope/)
})

void test("records without a family in hfs.json, and no origin/dev without --all, are refused", async () => {
    const bare = folder({ "hfs.json": "{}", "fe/apps/web/src/components/blocks/One/shape.yaml": record(part("a", "component: X, why: w")) })
    await assert.rejects(judgeShapePicks(bare, true), /sides\.fe\.grammar/)
    const alone = app(part("a", "component: X, why: w"))
    assert.equal(captureGitSync(["init", "-q"], alone).exitCode, 0)
    await assert.rejects(judgeShapePicks(alone, false), /origin\/dev/)
})
