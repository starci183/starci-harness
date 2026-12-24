import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { readTruthTree } from "../../shared/truth-tree.js"
import { defineVerb } from "../../shared/verb.js"
import type { AnyVerb } from "../../shared/verb.js"
import { judgeTruths } from "./truth-gate.js"
import type { TruthFinding } from "./truth-gate.js"

type Files = Readonly<Record<string, string>>

const LOOK = "ask: What does each kind look like?\n"
const GAP = "contexts/grammar/rule/space/gap.size.yaml"
const CARD = "contexts/grammar/role/card.yaml"
const LAW = "contexts/grammar/law/DNA-COMMON-CARD-FLAT.yaml"
const LAND = "contexts/lane/land/steps.yaml"
const DEPTH = "contexts/ui/structure/surface/depth.yaml"

/** A tree of truths in which nothing is wrong. */
const GREEN: Files = {
    "contexts/grammar/about.yaml": "holds: how each component looks\nfamilies: [core, offset-pop]\n",
    [CARD]: "ask: What belongs to Card in every family?\ndata:\n  title: Card\n  renderers: [SurfaceCard]\n  variants:\n    kind: { chosenBy: the app }\nheld: [starci-grammar/card-is-object]\n",
    [LAW]: "ask: Does a card cast a shadow?\nanswer: No.\ndata:\n  role: card\n  measure: { kind: style, select: .card, metric: shadow, op: '=', value: none }\n  owner: grammar/role/card\n",
    [GAP]: "ask: Which gap parts two cards?\nanswer: \"The place decides, as `ui/structure/surface/depth:grid` says.\"\nrows:\n  - { when: in a grid, then: \"16\" }\nwhy: The eye groups by nearness.\nheld: [DNA-COMMON-CARD-FLAT, R12]\nsee: [grammar/role/card, ui/structure]\n",
    "contexts/grammar/core/look/button.kind.yaml": `${LOOK}answer: A plain fill.\n`,
    "contexts/grammar/offset-pop/look/button.kind.yaml": `${LOOK}answer: A key on a wall.\n`,
    [DEPTH]: "ask: How deep may surfaces nest?\nrows:\n  - { row: grid, when: in a grid, then: one level }\n  - { when: anywhere else, then: two }\n",
    "contexts/ui/structure/order.yaml": "ask: In which order do the regions stand?\nfree:\n  choose: the order of the regions\n  within: [one main button]\n",
    [LAND]: "ask: How does a lane land?\nanswer: With one verb.\ndo:\n  - commit the change\n  - \"`starci lane gate <lane> --push`\"\nnever: [push by hand]\n",
    "contexts/constraints/land.yaml": "when: you land a lane\nneeds:\n  - { know: the steps, where: lane/land, missing: stop }\n",
    "AGENTS.md": "Read contexts/ui/structure first.\n",
}

const verb = (path: readonly [string, string], effect: "read" | "local-write"): AnyVerb =>
    defineVerb({ path, summary: "x", effect, roles: ["coordinator"], schema: "starci/x", flags: { push: { kind: "boolean", summary: "x" } }, run: () => Promise.resolve({ data: {}, message: "" }) }) as unknown as AnyVerb
const GATE = verb(["lane", "gate"], "local-write")

const inTree = <T>(files: Files, use: (knowledge: string) => T): T => {
    const root = mkdtempSync(join(tmpdir(), "truths-"))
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

const judged = (files: Files, verbs: readonly AnyVerb[] = [GATE]): TruthFinding[] => inTree(files, (knowledge) => judgeTruths(knowledge, readTruthTree(knowledge), { verbs, isRule: (id) => id === "R12" }))

/** The one finding a change of the green tree makes. */
const only = (files: Files, kind: TruthFinding["kind"], file: string, says: RegExp, verbs?: readonly AnyVerb[]): void => {
    const found = judged(files, verbs)
    assert.deepEqual(found.map((one) => [one.kind, one.file === "" ? "" : `contexts/${one.file}`]), [[kind, file]], JSON.stringify(found))
    assert.match(found[0]?.detail ?? "", says)
}

/** The green tree with one text of one file replaced. */
const changed = (file: string, from: string, to: string): Files => {
    const text = GREEN[file] ?? ""
    assert.ok(text.includes(from), from)
    return { [file]: text.replace(from, to) }
}

void test("a tree whose truths each answer one question, and whose names all lead somewhere, is green", () => {
    assert.deepEqual(judged({}), [])
})

void test("a file that is not its form is refused: no question, a field nobody reads, data code cannot read, a place that holds no truth", () => {
    only({ "contexts/ui/structure/order.yaml": "answer: From the top.\n" }, "truth-form", "contexts/ui/structure/order.yaml", /ask/)
    only(changed(GAP, "why:", "id: gap.size\nwhy:"), "truth-form", GAP, /id/)
    only({ "contexts/grammar/role/note.yaml": "ask: What is a note?\nanswer: A line.\n" }, "truth-form", "contexts/grammar/role/note.yaml", /data/)
    only({ "contexts/grammar/notes/one.yaml": "ask: What?\nanswer: This.\n" }, "truth-form", "contexts/grammar/notes/one.yaml", /lies in no folder/)
    only({ "contexts/checks/one.yaml": "ask: What?\nanswer: This.\n" }, "truth-form", "contexts/checks/one.yaml", /lies in no domain/)
    only({ "contexts/ui/state/broken.yaml": "ask: [\n" }, "truth-form", "contexts/ui/state/broken.yaml", /is not YAML/)
})

void test("a truth asks one question", () => {
    only(changed(DEPTH, "How deep may surfaces nest?", "How deep may surfaces nest? And why?"), "truth-form", DEPTH, /one question mark/)
    only(changed(DEPTH, "How deep may surfaces nest?", "Depth of surfaces"), "truth-form", DEPTH, /one question mark/)
})

void test("a truth answers, and in one way", () => {
    const at = "contexts/ui/state/wait.yaml"
    only({ [at]: "ask: What does a wait show?\nwhy: The reader waits.\n" }, "truth-form", at, /answers nothing/)
    only({ [at]: "ask: What does a wait show?\nrows: [{ when: short, then: nothing }]\nfree: { choose: a, within: b }\n" }, "truth-form", at, /`rows` and `free`/)
    only({ [at]: "ask: What does a wait show?\nrows: [{ when: short, then: nothing }]\ndata: { a: 1 }\n" }, "truth-form", at, /`rows` and `data`/)
    only({ [at]: "ask: What does a wait show?\nanswer: A bar.\nfree: { choose: a, within: b }\n" }, "truth-form", at, /`answer` beside `free`/)
    assert.deepEqual(judged({ [at]: "ask: What does a wait show?\nrows: [{ when: short, then: nothing }]\nnever: [a spinner alone]\ndata: |\n  <Skeleton />\n" }), [])
})

void test("a truth holds no Markdown link, and its name is lower case, without an article and at most three folders deep", () => {
    only(changed(DEPTH, "one level", "\"see [the card](card.yaml)\""), "truth-form", DEPTH, /Markdown link/)
    only({ "contexts/ui/state/Wait_long.yaml": "ask: What is long?\nanswer: A second.\n" }, "truth-form", "contexts/ui/state/Wait_long.yaml", /lower case/)
    for (const name of ["end-of-a-wait", "the-wait", "wait.an-end"]) only({ [`contexts/ui/state/${name}.yaml`]: "ask: What ends?\nanswer: The wait.\n" }, "truth-form", `contexts/ui/state/${name}.yaml`, /without a, an or the/)
    assert.deepEqual(judged({ "contexts/ui/state/data.yaml": "ask: What ends?\nanswer: The wait.\n" }), [])
    only({ "contexts/ui/a/b/c/d/deep.yaml": "ask: What is deep?\nanswer: Four.\n" }, "truth-form", "contexts/ui/a/b/c/d/deep.yaml", /4 folders below/)
})

void test("one question is asked once, but two families may each ask it", () => {
    only({ "contexts/ui/state/again.yaml": "ask: How deep may surfaces nest?\nanswer: Never mind.\n" }, "truth-twice", DEPTH, /asks what ui\/state\/again\.yaml asks/)
})

void test("an answer is given once", () => {
    const said = "A region that waits keeps the size it will have when it is filled, so that nothing on the page jumps under the hand of the reader."
    only({ "contexts/ui/state/size.yaml": `ask: How large is a wait?\nanswer: ${said}\n`, "contexts/ui/state/waits.yaml": `ask: What must not jump?\nanswer: ${said}\n` }, "truth-twice", "contexts/ui/state/waits.yaml", /in the words of ui\/state\/size\.yaml/)
    const family = (name: string): string => `contexts/grammar/${name}/why/wait.yaml`
    assert.deepEqual(judged({ [family("core")]: `ask: How large is a wait?\nanswer: ${said}\n`, [family("offset-pop")]: `ask: How large is a wait?\nanswer: ${said}\n` }), [])
})

void test("a truth that is too long is refused, and a table in `data` never is", () => {
    const rows = (count: number): string => Array.from({ length: count }, (_, at) => `  - { when: case ${String(at)}, then: do ${String(at)} }`).join("\n")
    const at = "contexts/ui/state/long.yaml"
    only({ [at]: `ask: What is long?\nrows:\n${rows(40)}\n` }, "truth-long", at, /may have 40/)
    only({ [at]: `ask: What is long?\ndo:\n${Array.from({ length: 60 }, (_, step) => `  - step ${String(step)}`).join("\n")}\n` }, "truth-long", at, /may have 60/)
    assert.deepEqual(judged({ [at]: `ask: What is long?\ndata:\n${rows(90)}\n` }), [])
})

void test("`see`, `held` and the paths in a text name what exists, and a law names a role that exists", () => {
    only(changed(GAP, "ui/structure]", "ui/gone]"), "truth-see", GAP, /see names ui\/gone/)
    only(changed(GAP, "depth:grid", "depth:shelf"), "truth-see", GAP, /names ui\/structure\/surface\/depth:shelf/)
    only(changed(GAP, "DNA-COMMON-CARD-FLAT,", "DNA-COMMON-GONE,"), "truth-see", GAP, /held names DNA-COMMON-GONE/)
    only(changed(GAP, "R12", "R13"), "truth-see", GAP, /held names R13/)
    only(changed(LAW, "role: card", "role: icon-tile"), "truth-see", LAW, /names the role icon-tile/)
    assert.deepEqual(judged(changed(LAW, "role: card", "role: root")), [])
    only(changed(LAW, "owner: grammar/role/card", "owner: CTA-1"), "truth-see", LAW, /names its owner CTA-1/)
})

void test("a file outside contexts/ names only what is there", () => {
    const outside = (files: Files): string[] => judged(files).map((one) => `${one.kind} ${one.file} ${one.detail}`)
    assert.deepEqual(outside({ "AGENTS.md": "Read contexts/authority/lanes.md.\n" }), ["truth-see ../AGENTS.md names contexts/authority/lanes.md, which is not there"])
    assert.deepEqual(outside({ "packages/hfs/lint/a.mts": "// contexts/ui/gone.yaml\n" }), ["truth-see ../packages/hfs/lint/a.mts names contexts/ui/gone.yaml, which is not there"])
    assert.deepEqual(outside({ "packages/hfs/lint/a.spec.mts": "// contexts/ui/gone.yaml\n", "skills/x/SKILL.md": `See ${DEPTH}.\n` }), [])
})

void test("a page outside contexts/index/ is written by hand", () => {
    only({ "contexts/ui/think.md": "# Think\n" }, "page-by-hand", "contexts/ui/think.md", /outside contexts\/index\//)
    assert.deepEqual(judged({ "contexts/index/main.md": "# Where\n" }), [])
})

void test("every family draws each thing, and the pair asks one question", () => {
    only({ "contexts/grammar/core/look/tabs.yaml": "ask: How do tabs look?\nanswer: A line.\n" }, "look-pair", "contexts/grammar/core/look/tabs.yaml", /has no pair grammar\/offset-pop\/look\/tabs\.yaml/)
    const pop = "contexts/grammar/offset-pop/look/button.kind.yaml"
    only(changed(pop, "each kind", "every kind"), "look-pair", pop, /asks otherwise/)
})

void test("a constraint that is not its form is refused, or that says where it is not known", () => {
    const at = "contexts/constraints/land.yaml"
    only(changed(at, "needs:\n  - { know: the steps, where: lane/land, missing: stop }\n", ""), "constraint", at, /needs/)
    only(changed(at, "missing: stop", "missing: guess"), "constraint", at, /missing/)
})

void test("a truth calls only commands and flags of this build", () => {
    only(changed(LAND, "starci lane gate <lane> --push", "starci lane land"), "command-unknown", LAND, /no command has that name/, [verb(["lane", "close"], "read")])
    only(changed(LAND, "--push", "--push --fast"), "command-unknown", LAND, /has no --fast/)
    assert.deepEqual(judged(changed(LAND, "--push", "--push --json -- --anything")), [])
})

void test("a command that changes something is named by a truth, one that reads need not be", () => {
    only({}, "command-unnamed", "", /`starci npm patch` changes something/, [GATE, verb(["npm", "patch"], "local-write")])
    assert.deepEqual(judged({}, [GATE, verb(["npm", "view"], "read")]), [])
})
