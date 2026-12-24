import assert from "node:assert/strict"
import test from "node:test"
import { changeList, sayChanges } from "./change-list.js"
import type { Flow } from "./flow-tree.js"

const flow = (name: string, paths: string[]): Flow => ({ name, file: `flows/${name}.yaml`, lines: 1, when: "x", paths, after: [], guideline: [], steps: [] })
const FLOWS = [flow("fe-ui", ["<app>/fe/**"]), flow("data", ["<app>/db/**"])]

const part = (file: string, lines: string, isNew = false): string => `diff --git a/${file} b/${file}\n${isNew ? "new file mode 100644\n" : ""}--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n${lines}\n`
const news = (diff: string): string[] => changeList(diff, FLOWS, true).news.map(({ kind, what }) => `${kind} ${what}`)

void test("each changed file names the flow whose paths hold it, or none", () => {
    const { files } = changeList(part("fe/apps/web/src/a.ts", "+const a = 1") + part("ext/notes.txt", "+hello"), FLOWS, true)
    assert.deepEqual(files, [{ file: "fe/apps/web/src/a.ts", flows: ["fe-ui"] }, { file: "ext/notes.txt", flows: [] }])
})

void test("a new component, route and picture are named, an edited one is not", () => {
    const at = "fe/apps/web/src/components/blocks/LanguageMenu/index.tsx"
    assert.deepEqual(news(part(at, "+export {}", true)), ["component LanguageMenu"])
    assert.deepEqual(news(part(at, "+export {}")), [])
    assert.deepEqual(news(part("fe/apps/web/src/app/[locale]/duel/page.tsx", "+export {}", true)), ["route fe/apps/web/src/app/[locale]/duel/page.tsx"])
    assert.deepEqual(news(part("statics/cat.webp", "", true)), ["picture statics/cat.webp"])
})

void test("a text is new when its words are, not when its line moved", () => {
    const at = "fe/apps/web/src/modules/i18n/messages/vi.json"
    assert.deepEqual(news(part(at, '+  "role": "Nhân viên",\n-  "role": "Quản lý",\n+  "same": "Như cũ"\n-  "same": "Như cũ",')), ["text role: Nhân viên"])
})

void test("a library, a key, a table, a column and an operation are named", () => {
    assert.deepEqual(news(part("package.json", '-    "zod": "^4.0.1",\n+    "zod": "^4.1.0",\n+    "left-pad": "^1.3.0",')), ["dependency left-pad"])
    assert.deepEqual(news(part("db/migrations/core/1_a.sql", "+create table orders (id uuid);\n+alter table a add column note text;", true)), ["table orders", "column note"])
    assert.deepEqual(news(part("be/contracts/app/schema.graphql", "+  reviewGoal(day: Int): Goal!")), ["operation reviewGoal"])
    assert.deepEqual(news(part(".starcistacks/prod/app/KEYS.md", "+| `MAIL_TOKEN` | the mail |")), ["key MAIL_TOKEN"])
})

void test("a number of the code is named, one of a spec or a generated file is not", () => {
    assert.deepEqual(news(part("be/src/a.ts", "+const limit = 90 * 24\n+const name = utf8")), ["number 90", "number 24"])
    assert.deepEqual(news(part("be/src/a.spec.ts", "+const limit = 90")), [])
    assert.deepEqual(changeList(part("package-lock.json", '+ "left-pad": "^1.3.0"'), FLOWS, true).files, [])
})

void test("a file in several flows names them all, the closest first; a deleted one is named too and brings nothing new", () => {
    const flows = [...FLOWS, flow("text", ["<app>/fe/a.json"])]
    assert.deepEqual(changeList(part("fe/a.json", "+{}"), flows, true).files, [{ file: "fe/a.json", flows: ["text", "fe-ui"] }])
    const deleted = `diff --git a/db/1.sql b/db/1.sql\ndeleted file mode 100644\n--- a/db/1.sql\n+++ /dev/null\n@@ -1 +0,0 @@\n-create table a (id uuid);\n`
    assert.deepEqual(changeList(deleted, FLOWS, true), { files: [{ file: "db/1.sql", flows: ["data"] }], news: [] })
})

void test("what only moved is not new, in one file or to another; a route at another address is", () => {
    const renamed = (from: string, to: string): string => `diff --git a/${from} b/${to}\nsimilarity index 100%\nrename from ${from}\nrename to ${to}\n`
    assert.deepEqual(news(part("be/src/a.ts", "-const limit = 90") + part("be/src/limits.ts", "+const limit = 90", true)), [])
    assert.deepEqual(news(renamed("fe/apps/web/src/app/old/page.tsx", "fe/apps/web/src/app/new/page.tsx")), ["route fe/apps/web/src/app/new/page.tsx"])
    assert.deepEqual(news(renamed("fe/apps/web/src/components/blocks/Menu/index.tsx", "fe/apps/web/src/components/frames/Menu/index.tsx")), [])
})

void test("one digit is named as the value of a constant or of a key in a setting, not elsewhere", () => {
    assert.deepEqual(news(part("be/src/a.ts", "+export const MAX_TRIES = 3\n+    if (tries > 5) return\n+slice(0, 1)")), ["number MAX_TRIES: 3"])
    assert.deepEqual(news(part("be/config/limits.yaml", "+  atMost: 3   # a day\n+  seconds: 40\n+  day: 2026-12-24\n+  name: x3\n+version: 4\n+  35f8ab448744: 689")), ["number atMost: 3", "number seconds: 40"])
    assert.deepEqual(news(part("be/config/limits.json", '-  "tries": 5\n+  "tries": 5,\n+  "wait": 2')), ["number wait: 2"])
})

void test("a date, a style, a comment and the version of a package are no new number or library; a very long text breaks nothing", () => {
    assert.deepEqual(news(part("fe/a.tsx", '+<div className="gap-12 p-16">\n+// at most 40 lines\n+ * 50 more\n+const day = "2026-12-24"\n+const low = -90')), ["number -90"])
    assert.deepEqual(news(part("package.json", '+  "version": "1.0.0",', true)), [])
    assert.equal(news(part("fe/messages/vi.json", `+"a": "${"x".repeat(9_000_000)}"`)).length, 1)
})

void test("a list that can be read is said whole, a longer one by its counts and the place of the whole", () => {
    const files = (count: number): string => Array.from({ length: count }, (_, at) => part(`fe/a${String(at)}.txt`, "+x")).join("")
    const small = files(1) + part("statics/cat.webp", "", true) + part("package.json", '+    "left-pad": "^1.3.0",')
    assert.deepEqual(sayChanges(changeList(small, FLOWS, true), "x.json"), ["fe-ui: fe/a0.txt", "no flow: statics/cat.webp", "no flow: package.json", "new picture: statics/cat.webp", "new dependency: left-pad (package.json)"])
    assert.equal(sayChanges(changeList(files(40), FLOWS, true), "x.json").length, 40)
    assert.deepEqual(sayChanges(changeList(files(41) + part("db/migrations/core/1_a.sql", "+create table orders (id uuid);", true), FLOWS, true), "x.json"), ["42 files changed: fe-ui 41, data 1", "1 new things: table 1; each by name in x.json"])
    assert.deepEqual(sayChanges({ files: [], news: [] }, "x.json"), [])
})
