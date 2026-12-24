import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { readTruthTree } from "../../shared/truth-tree.js"
import type { TruthTree } from "../../shared/truth-tree.js"
import { judgeTruths } from "./truth-gate.js"
import type { TruthFinding } from "./truth-gate.js"
import { truthViews } from "./truth-views.js"

type Files = Readonly<Record<string, string>>

const LOOK = "ask: What does each kind look like?\nanswer: A plain fill.\nview: { page: P/look.md, heading: Button, order: 10 }\n"
const look = (family: string): string => `id: ${family}.look.button.kind\nscope: ${family}\n${LOOK.replace("P/", `${family}/`)}`

/** A Grammar of two families in which nothing is wrong. */
const GREEN: Files = {
    "grammar/index.yaml": [
        "schema: starci/grammar",
        "grammars: [core, offset-pop]",
        "views:",
        "  - { page: contract.md, title: The contract, intro: Read a role. }",
        "  - { page: common.md, title: Common }",
        "  - { page: core/look.md, title: Core }",
        "  - { page: offset-pop/look.md, title: Offset Pop }",
        "",
    ].join("\n"),
    "grammar/role/card.yaml": "id: card\ntitle: Card\nrenderers: [SurfaceCard]\nvariants:\n  kind: { chosenBy: the app }\nstates: [loading]\nlint: [starci-grammar/card-is-object]\n",
    "grammar/law/DNA-COMMON-CARD-FLAT.yaml": "id: DNA-COMMON-CARD-FLAT\nscope: common\nrole: card\nlaw: A card casts no shadow.\nmeasure: { kind: style, select: .card, metric: shadow, op: '=', value: none }\nowner: role.card\n",
    "grammar/rule/scan/card.no-nesting.yaml": "id: card.no-nesting\nask: May a surface stand inside a card?\nscope: every grammar\nanswer: No. See `gap.size`.\nheld: [DNA-COMMON-CARD-FLAT]\nview: { page: contract.md, under: Roles, heading: Card, order: 20 }\n",
    "grammar/rule/space/gap.size.yaml": "id: gap.size\nask: Which gap parts two cards?\nscope: every grammar\nrows:\n  - { when: in a grid, then: \"16 | 24\" }\nwhy: The eye groups by nearness.\nfree: any step of the scale\nsee: [card.no-nesting]\nview: { page: common.md, heading: Space, order: 10 }\n",
    "grammar/core/look/button.kind.yaml": look("core"),
    "grammar/offset-pop/look/button.kind.yaml": look("offset-pop"),
}

const inTree = <T>(files: Files, use: (knowledge: string, tree: TruthTree) => T): T => {
    const knowledge = mkdtempSync(join(tmpdir(), "truths-"))
    try {
        for (const [path, content] of Object.entries({ ...GREEN, ...files })) {
            if (content === "") continue
            mkdirSync(dirname(join(knowledge, path)), { recursive: true })
            writeFileSync(join(knowledge, path), content)
        }
        return use(knowledge, readTruthTree(knowledge))
    } finally {
        rmSync(knowledge, { recursive: true, force: true })
    }
}

const judged = (files: Files): TruthFinding[] => inTree(files, (knowledge, tree) => judgeTruths(knowledge, tree, new Set(tree.pages.map((page) => page.file)), (anchor) => anchor === "contexts/ui/think.md"))

/** The one finding a change of the green tree makes. */
const only = (files: Files, kind: TruthFinding["kind"], file: string, says: RegExp): void => {
    const found = judged(files)
    assert.deepEqual(found.map((one) => [one.kind, one.file]), [[kind, file]], JSON.stringify(found))
    assert.match(found[0]?.detail ?? "", says)
}

const GAP = "grammar/rule/space/gap.size.yaml"
const gap = (from: string, to: string): Files => {
    const text = GREEN[GAP] ?? ""
    assert.ok(text.includes(from))
    return { [GAP]: text.replace(from, to) }
}

void test("a tree whose truths each answer one question is green", () => {
    assert.deepEqual(judged({}), [])
})

void test("a file that is not its form is refused: a field nobody reads, a wrong id, a folder that holds no truth", () => {
    only(gap("why:", "reason:"), "truth-form", GAP, /reason/)
    only(gap("id: gap.size", "id: gap.other"), "truth-form", GAP, /gap\.size/)
    only({ "grammar/notes/one.yaml": "id: one\n" }, "truth-form", "grammar/notes/one.yaml", /lies in no folder/)
})

void test("a file has one question, with one question mark, and an answer", () => {
    only(gap("ask: Which gap parts two cards?\n", ""), "truth-form", GAP, /has no `ask`/)
    only(gap("two cards?", "two cards? And two rows?"), "truth-form", GAP, /a second question is a second file/)
    only(gap("rows:\n  - { when: in a grid, then: \"16 | 24\" }\n", ""), "truth-form", GAP, /answers nothing/)
})

void test("a truth says for whom it holds, and links by id", () => {
    only(gap("scope: every grammar", "scope: paper-cut"), "truth-form", GAP, /says scope paper-cut/)
    only(gap("The eye groups", "[The eye](../eye.md) groups"), "truth-form", GAP, /Markdown link/)
})

void test("a question asked twice is refused, and so is an answer given twice in other files", () => {
    const words = "A card has one depth so no edge is ever doubled and a dialog or a drawer may host an object card drawn as anywhere else on the page"
    only({ "grammar/rule/space/gap.again.yaml": (GREEN[GAP] ?? "").replace("id: gap.size", "id: gap.again").replace("16 | 24", "wide") }, "truth-twice", GAP, /asks what .*gap\.again\.yaml asks/)
    only({ "grammar/rule/scan/card.no-nesting.yaml": (GREEN["grammar/rule/scan/card.no-nesting.yaml"] ?? "").replace("No. See `gap.size`.", words), "grammar/rule/scan/z.yaml": `id: z\nask: What hosts a card?\nscope: every grammar\nanswer: ${words}, always.\nview: { page: common.md, heading: Z }\n` }, "truth-twice", "grammar/rule/scan/z.yaml", /answers in the words of .*card\.no-nesting\.yaml/)
})

void test("the pair of look files two families hold is one question, not a copy", () => {
    only({ "grammar/offset-pop/look/button.kind.yaml": "" }, "look-pair", "grammar/core/look/button.kind.yaml", /has no pair grammar\/offset-pop\/look\/button\.kind\.yaml/)
    only({ "grammar/offset-pop/look/button.kind.yaml": look("offset-pop").replace("each kind", "every kind") }, "look-pair", "grammar/offset-pop/look/button.kind.yaml", /one `ask` and one heading/)
})

void test("a truth over 40 lines answers more than one question; a role may be longer", () => {
    const rows = Array.from({ length: 40 }, (_, at) => `  - { when: case ${String(at)}, then: do ${String(at)} }`).join("\n")
    only(gap("  - { when: in a grid, then: \"16 | 24\" }", rows), "truth-long", GAP, /at most 40/)
    const states = Array.from({ length: 50 }, (_, at) => `  - state ${String(at)}`).join("\n")
    assert.deepEqual(judged({ "grammar/role/card.yaml": `id: card\ntitle: Card\nrenderers: [SurfaceCard]\nstates:\n${states}\n` }), [])
})

void test("`see` and `held` name what exists, and a law names a role that exists", () => {
    assert.deepEqual(judged(gap("see: [card.no-nesting]", "see: [contexts/ui/think.md]")), [])
    only(gap("see: [card.no-nesting]", "see: [card.gone]"), "truth-see", GAP, /names card\.gone/)
    only(gap("see: [card.no-nesting]", "held: [DNA-COMMON-GONE]"), "truth-see", GAP, /DNA-COMMON-GONE/)
    const law = GREEN["grammar/law/DNA-COMMON-CARD-FLAT.yaml"] ?? ""
    assert.deepEqual(judged({ "grammar/law/DNA-COMMON-CARD-FLAT.yaml": law.replace("role: card", "role: root") }), [])
    const lost = judged({ "grammar/law/DNA-COMMON-CARD-FLAT.yaml": law.replace("role: card", "role: icon-tile") })
    assert.ok(lost.some((one) => one.kind === "truth-see" && /names the role icon-tile/.test(one.detail)), JSON.stringify(lost))
})

void test("a page nobody generates is written by hand, and a page no index names is told once", () => {
    only({ "grammar/heroui.md": "# HeroUI\n" }, "page-by-hand", "grammar/heroui.md", /is a view of its truths/)
    only(gap("page: common.md", "page: spacing.md"), "truth-form", "grammar/index.yaml", /names no page spacing\.md .*gap\.size/)
})

void test("a view draws its truths: the question, the rows, what is free and why, each id as a link", () => {
    const pages = inTree({}, (_knowledge, tree) => new Map(truthViews(tree, () => undefined).map((page) => [page.file, page.text])))
    const common = pages.get("grammar/common.md") ?? ""
    assert.match(common, /^# Common\n/)
    assert.match(common, /\*\*Which gap parts two cards\?\*\*/)
    assert.match(common, /\| in a grid \| 16 \\\| 24 \|/)
    assert.match(common, /Free: any step of the scale/)
    assert.match(common, /The eye groups by nearness\./)
    const contract = pages.get("grammar/contract.md") ?? ""
    assert.match(contract, /Read a role\./)
    assert.match(contract, /\[`?gap\.size`?\]\(rule\/space\/gap\.size\.yaml\)/)
    assert.match(contract, /\| kind \| the app \|/)
    assert.ok(contract.indexOf("### Card") < contract.indexOf("May a surface stand inside a card?"), contract)
    assert.match(contract, /DNA-COMMON-CARD-FLAT/)
})
