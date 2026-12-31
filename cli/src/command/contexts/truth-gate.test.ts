import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, posix } from "node:path"
import test from "node:test"
import { readFlowTree } from "../../shared/flow-tree.js"
import { readTruthTree } from "../../shared/truth-tree.js"
import { defineVerb } from "../../shared/verb.js"
import type { AnyVerb } from "../../shared/verb.js"
import { judgeTruths } from "./truth-gate.js"
import type { TruthFinding } from "./truth-gate.js"

type Files = Readonly<Record<string, string>>

const LOOK = "ask: What does each kind look like?\n"
const DNA = "ask: How does this family think?\n"
const GAP = "contexts/grammar/rule/space/gap.size.yaml"
const CARD = "contexts/grammar/role/card.yaml"
const LAW = "contexts/grammar/law/DNA-COMMON-CARD-FLAT.yaml"
const LAND = "contexts/lane/land/landing.yaml"
const HARNESS = "flows/harness.yaml"
const HOOK = "hooks/worktree.yaml"
const WORDING = "contexts/creative/wording.yaml"
const DEPTH = "contexts/ui/structure/surface/depth.yaml"

/** A tree of truths in which nothing is wrong. */
const GREEN: Files = {
    "contexts/grammar/about.yaml": "holds: how each component looks\ntype: law\nfamilies: [core, offset-pop]\n",
    "contexts/creative/about.yaml": "holds: how to make what is left free\ntype: creative\n",
    [CARD]: "ask: What belongs to Card in every family?\ndata:\n  title: Card\n  renderers: [SurfaceCard]\n  variants:\n    kind: { chosenBy: the app }\nheld: [starci-grammar/card-is-object]\n",
    [LAW]: "ask: Does a card cast a shadow?\nanswer: No.\ndata:\n  role: card\n  measure: { kind: style, select: .card, metric: shadow, op: '=', value: none }\n  owner: grammar/role/card\n",
    "contexts/hfs/rule/delivery/e2e-in-automatic-gate.yaml": "ask: What runs automatically?\nanswer: The gate.\n",
    [GAP]: "ask: Which gap parts two cards?\nanswer: \"The place decides, as `ui/structure/surface/depth:grid` says.\"\nrows:\n  - { when: in a grid, then: \"16\" }\nwhy: The eye groups by nearness.\nheld: [DNA-COMMON-CARD-FLAT, hfs/rule/delivery/e2e-in-automatic-gate]\nsee: [grammar/role/card, ui/structure]\n",
    "contexts/grammar/core/dna.yaml": `${DNA}rows:\n  - { when: it is worked on, then: raised }\n  - { when: anything else, then: yours }\n`,
    "contexts/grammar/offset-pop/dna.yaml": `${DNA}rows:\n  - { when: it is worked on, then: an outlined object }\n  - { when: anything else, then: the subject's own }\n`,
    "contexts/grammar/core/look/button.kind.yaml": `${LOOK}answer: A plain fill.\n`,
    "contexts/grammar/offset-pop/look/button.kind.yaml": `${LOOK}answer: A key on a wall.\n`,
    [DEPTH]: "ask: How deep may surfaces nest?\nrows:\n  - { row: grid, when: in a grid, then: one level }\n  - { when: anywhere else, then: two }\n",
    "contexts/ui/structure/order.yaml": "ask: In which order do the regions stand?\nanswer: By what the reader asks first.\n",
    [LAND]: "ask: How does a lane land?\nanswer: With one command.\ndo:\n  - commit the change\nnever: [push by hand]\n",
    [HARNESS]: "when: you change the harness\npaths: [\"cli/**\"]\nguideline:\n  - { know: how a lane lands, where: lane/land, missing: stop, cli: starci lane gate <lane> }\nsteps:\n  - do: write it\n",
    [HOOK]: "when: files change\nstart:\n  - do: open a worktree\nend:\n  - run: starci lane gate <lane> --push\n  - do: \"red: mend it, then `starci lane gate <lane>` again\"\nstopped: leave the worktree\ndone: it stands on dev\n",
    [WORDING]: "ask: How do I write words a reader meets?\ndo: [\"take the name the app has, in the order of `ui/structure/order`\"]\nnever: [a number nobody gave]\n",
    "AGENTS.md": "Read contexts/ui/structure first.\n",
}

const verb = (path: readonly [string, string], effect: "read" | "local-write"): AnyVerb =>
    defineVerb({ path, summary: "x", effect, roles: ["coordinator"], schema: "starci/x", flags: { names: { kind: "rest", summary: "x" }, push: { kind: "boolean", summary: "x" } }, run: () => Promise.resolve({ data: {}, message: "" }) }) as unknown as AnyVerb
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

const judged = (files: Files, verbs: readonly AnyVerb[] = [GATE]): TruthFinding[] => inTree(files, (knowledge) => judgeTruths(knowledge, readTruthTree(knowledge), { flows: readFlowTree(join(knowledge, "..")), verbs, isRule: (id) => id === "e2e-in-automatic-gate" }))

/** The one finding a change of the green tree makes. */
const only = (files: Files, kind: TruthFinding["kind"], file: string, says: RegExp, verbs?: readonly AnyVerb[]): void => {
    const found = judged(files, verbs)
    assert.deepEqual(found.map((one) => [one.kind, posix.join("contexts", one.file)]), [[kind, file]], JSON.stringify(found))
    assert.match(found[0]?.detail ?? "", says)
}

/** The green tree with one text of one file replaced. */
const changed = (file: string, from: string, to: string): Files => {
    const text = GREEN[file] ?? ""
    assert.ok(text.includes(from), from)
    return { [file]: text.replace(from, to) }
}

void test("a rule uses the same file names as other truths", () => {
    const file = "contexts/hfs/rule/delivery/R999.yaml"
    only({ [file]: "ask: What names a state?\nanswer: Its role.\n" }, "truth-form", file, /lower case/)
})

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

void test("a row says `when` and `then`, and no other word for either; code holds what `then` says as `outcome`", () => {
    const at = "contexts/ui/state/wait.yaml"
    const asked = (row: string): Files => ({ [at]: `ask: What does a wait show?\nrows: [${row}]\n` })
    assert.deepEqual(judged(asked("{ row: short, when: short, then: nothing }")), [])
    only(asked("{ when: short }"), "truth-form", at, /rows\.0\.then: /)
    only(asked("{ when: short, then: '  ' }"), "truth-form", at, /rows\.0\.then: /)
    only(asked("{ then: nothing }"), "truth-form", at, /rows\.0\.when: /)
    only(asked("{ when: short, then: nothing, also: this }"), "truth-form", at, /also/)
    only(asked("{ when: short, outcome: nothing }"), "truth-form", at, /outcome/)
    only(asked("{ when: short, then: nothing, outcome: nothing }"), "truth-form", at, /outcome/)
    only(asked("a line"), "truth-form", at, /rows\.0: /)
    const rows = inTree(asked("{ when: short, then: ' nothing ' }"), (knowledge) => readTruthTree(knowledge).truths.find((one) => one.name === "ui/state/wait")?.doc.rows)
    assert.deepEqual(rows, [{ when: "short", outcome: "nothing" }])
})

void test("a truth asks one question", () => {
    only(changed(DEPTH, "How deep may surfaces nest?", "How deep may surfaces nest? And why?"), "truth-form", DEPTH, /one question mark/)
    only(changed(DEPTH, "How deep may surfaces nest?", "Depth of surfaces"), "truth-form", DEPTH, /one question mark/)
})

void test("a truth answers, and in one way", () => {
    const at = "contexts/ui/state/wait.yaml"
    only({ [at]: "ask: What does a wait show?\nwhy: The reader waits.\n" }, "truth-form", at, /answers nothing/)
    only({ [at]: "ask: What does a wait show?\nrows: [{ when: short, then: nothing }]\ndata: { a: 1 }\n" }, "truth-form", at, /`rows` and `data`/)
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
    only(changed(GAP, "hfs/rule/delivery/e2e-in-automatic-gate", "hfs/rule/delivery/absent"), "truth-see", GAP, /held names hfs\/rule\/delivery\/absent/)
    only(changed(LAW, "role: card", "role: icon-tile"), "truth-see", LAW, /names the role icon-tile/)
    assert.deepEqual(judged(changed(LAW, "role: card", "role: root")), [])
    only(changed(LAW, "owner: grammar/role/card", "owner: grammar/role/gone"), "truth-see", LAW, /names its owner grammar\/role\/gone/)
})

void test("a flow, a hook and the head of a folder name in their words only what is there", () => {
    only(changed(HARNESS, "do: write it", 'do: "write it, as `lane/land/gone` says"'), "truth-see", HARNESS, /names lane\/land\/gone/)
    only(changed(HARNESS, "know: how a lane lands", 'know: "how a lane lands (`lane/gone`)"'), "truth-see", HARNESS, /names lane\/gone/)
    only(changed(HOOK, "do: open a worktree", 'do: "open one: `lane/open`"'), "truth-see", HOOK, /names lane\/open/)
    only(changed(HOOK, "stopped: leave the worktree", 'stopped: "leave it (`flows/gone`)"'), "truth-see", HOOK, /names flows\/gone/)
    only(changed(HARNESS, "do: write it", 'do: "close it as `hooks/gone.yaml` says"'), "truth-see", HARNESS, /names hooks\/gone\.yaml/)
    only({ "contexts/lane/about.yaml": 'holds: "lanes, first `lane/gone`"\ntype: law\n' }, "truth-see", "contexts/lane/about.yaml", /names lane\/gone/)
    only(changed(HARNESS, "do: write it", 'do: "look in `grammar/<family>/gone`"'), "truth-see", HARNESS, /names grammar\/<family>\/gone/)
    for (const there of ["lane/land/landing", "lane/land", "grammar/<family>/look", "grammar/<family>/look/button.kind", "flows/harness", "hooks/worktree.yaml", "hooks/swr", "release/candidate-<version>"]) assert.deepEqual(judged(changed(HARNESS, "do: write it", `do: "write it (\`${there}\`)"`)), [], there)
})

void test("a file outside contexts/ names only what is there", () => {
    const outside = (files: Files): string[] => judged(files).map((one) => `${one.kind} ${one.file} ${one.detail}`)
    assert.deepEqual(outside({ "AGENTS.md": "Read contexts/authority/lanes.md.\n" }), ["truth-see ../AGENTS.md names contexts/authority/lanes.md, which is not there"])
    assert.deepEqual(outside({ "packages/hfs/lint/a.mts": "// contexts/ui/gone.yaml\n" }), ["truth-see ../packages/hfs/lint/a.mts names contexts/ui/gone.yaml, which is not there"])
    assert.deepEqual(outside({ "skills/x/SKILL.md": "Follow [the flow](../../flows/gone.yaml), not .github/workflows/ci.yaml.\n" }), ["truth-see ../skills/x/SKILL.md names flows/gone.yaml, which is not there"])
    assert.deepEqual(outside({ "skills/x/SKILL.md": "Follow [the hook](../../hooks/worktree.yaml).\n" }), [])
    assert.deepEqual(outside({ "packages/hfs/lint/a.spec.mts": "// contexts/ui/gone.yaml\n", "skills/x/SKILL.md": `See ${DEPTH}.\n` }), [])
})

void test("a page outside contexts/index/ is written by hand", () => {
    only({ "contexts/ui/think.md": "# Think\n" }, "page-by-hand", "contexts/ui/think.md", /outside contexts\/index\//)
    assert.deepEqual(judged({ "contexts/index/main.md": "# Where\n" }), [])
})

void test("every family has a `dna.yaml`, and all of them ask the same `when`s in the same order", () => {
    const pop = "contexts/grammar/offset-pop/dna.yaml"
    only({ [pop]: "" }, "family-dna", pop, /is not there/)
    only(changed(pop, "it is worked on", "it is pressed"), "family-dna", pop, /same `when`s in the same order/)
    only({ [pop]: `${DNA}rows:\n  - { when: anything else, then: the subject's own }\n  - { when: it is worked on, then: an outlined object }\n` }, "family-dna", pop, /same order/)
})

void test("a family may draw a thing the other family does not", () => {
    assert.deepEqual(judged({ "contexts/grammar/core/look/tabs.yaml": "ask: How do tabs look?\nanswer: A line.\n" }), [])
})

void test("a picture of `taste` holds the picture, the verdict, the words and the reason", () => {
    const file = "contexts/grammar/core/taste/alike.yaml"
    const ask = "ask: What did the owner say of this picture?\n"
    assert.deepEqual(judged({ [file]: `${ask}data: { picture: alike.webp, verdict: "no", words: look the same, reason: tidied }\n` }), [])
    assert.deepEqual(judged({ [file]: `${ask}data: { picture: a.webp, verdict: "no", words: the same, reason: tidied }\n`, "contexts/grammar/core/taste/logos.yaml": `${ask}data: { picture: b.webp, verdict: "no", words: too big, reason: louder than the work }\n` }), [])
    only({ [file]: `${ask}answer: No.\n` }, "truth-form", file, /data/)
})

void test("a flow says when it is used, what must be known and the steps, a hook what opens and closes it, what is left when it stops and when it is done", () => {
    const without = (file: string, field: string): Files => ({ [file]: (GREEN[file] ?? "").replace(new RegExp(`^${field}:.*\\n(?: .*\\n)*`, "m"), "") })
    for (const [file, fields] of [[HARNESS, ["when", "guideline", "steps"]], [HOOK, ["when", "start", "end", "stopped", "done"]]] as const) {
        for (const field of fields) assert.match(judged(without(file, field)).find((one) => posix.join("contexts", one.file) === file && one.kind === "flow")?.detail ?? "", new RegExp(`^${field}: `), `${file} ${field}`)
    }
    only(changed(HARNESS, "missing: stop, cli", "missing: guess, cli"), "flow", HARNESS, /missing/, [])
    only(changed(HARNESS, "steps:", "end: worktree\nsteps:"), "flow", HARNESS, /end/, [])
    for (const file of ["flows/end/x.yaml", "hooks/end/x.yaml"]) only({ [file]: "when: x\n" }, "flow", file, /no place of a flow/)
    only({ "hooks/README.md": "# Hooks\n" }, "page-by-hand", "hooks/README.md", /is a yaml file/)
    only(changed(HARNESS, "  - do: write it\n", Array.from({ length: 60 }, (_, at) => `  - do: write ${String(at)}\n`).join("")), "flow", HARNESS, /may have 60/)
})

void test("a flow or a hook sends its reader only to what is there: a folder with truths, another flow", () => {
    for (const where of ["lane/gone", "app", "lane/land/landing", "<domain>/land"]) only(changed(HARNESS, "where: lane/land", `where: ${where}`), "flow", HARNESS, /holds no truth/)
    assert.deepEqual(judged(changed(HARNESS, "where: lane/land", "where: lane/<step>")), [])
    only(changed(HARNESS, "where: lane/land", "where: lane/gone/<step>"), "flow", HARNESS, /in lane\/gone, which holds no truth/)
    only(changed(HARNESS, "where: lane/land", "where: lane/<step>/look"), "flow", HARNESS, /nothing in lane fits/)
    for (const after of ["be", "harness"]) only(changed(HARNESS, "steps:", `after: [${after}]\nsteps:`), "flow", HARNESS, /is no other flow/)
    const design = (GREEN[HARNESS] ?? "").replace("steps:", "after: [harness]\nsteps:")
    assert.deepEqual(judged({ "flows/design.yaml": design }), [])
    only({ "flows/design.yaml": design, ...changed(HARNESS, "steps:", "after: [design]\nsteps:") }, "flow", "flows/design.yaml", /one of them comes first/)
})

void test("a guideline leads to a rule, never to a folder of type creative, whatever its domain", () => {
    only(changed(HARNESS, "where: lane/land", "where: creative"), "flow", HARNESS, /leads to a rule/)
    const free: Files = { "contexts/grammar/core/creative/about.yaml": "holds: what is left free\ntype: creative\n", "contexts/grammar/core/creative/page.yaml": "ask: How is a page made?\nanswer: Freely.\n" }
    for (const where of ["grammar/core/creative", "grammar/<family>/creative"]) only({ ...free, ...changed(HARNESS, "where: lane/land", `where: ${where}`) }, "flow", HARNESS, /leads to a rule/)
    assert.deepEqual(judged({ ...free, ...changed(HARNESS, "where: lane/land", "where: grammar/<family>") }), [])
})

void test("a step and a `cli` call only commands and flags of this build", () => {
    only(changed(HARNESS, "starci lane gate <lane>", "starci lane land"), "command-unknown", HARNESS, /no command has that name/)
    only(changed(HARNESS, "do: write it", "run: npm test && starci lane push"), "command-unknown", HARNESS, /`starci lane push`/)
    only(changed(HOOK, "--push", "--push --fast"), "command-unknown", HOOK, /has no --fast/)
    only(changed(HOOK, "`starci lane gate <lane>`", "`starci lane gate <lane> --quick`"), "command-unknown", HOOK, /has no --quick/)
    assert.deepEqual(judged(changed(HOOK, "--push", "--push --json -- --anything")), [])
})

void test("a command that changes something is called by a flow or a hook, one that reads need not be", () => {
    const patch = [GATE, verb(["npm", "patch"], "local-write")]
    only({}, "command-unnamed", "flows", /call `starci npm patch` nowhere/, patch)
    assert.deepEqual(judged({}, [GATE, verb(["npm", "view"], "read")]), [])
    assert.deepEqual(judged(changed(HOOK, "red: mend it", "`starci npm patch`, then mend it"), patch), [])
    assert.deepEqual(judged(changed(HOOK, "do: open a worktree", "run: starci npm patch"), patch), [])
    assert.deepEqual(judged(changed(HARNESS, "cli: starci lane gate <lane>", "cli: starci npm patch"), patch), [])
})

void test("a command a program calls needs no flow: a workflow, a hook, a script, the code that builds a line or starts a command; one that is only spoken of does", () => {
    const patch = [GATE, verb(["npm", "patch"], "local-write")]
    const calls: Files = {
        "packages/hfs/templates/app/github/workflows/ci.yml": "jobs:\n  a:\n    steps:\n      - run: npx --no-install starci npm patch --all\n",
        ".github/workflows/ci.yml": "jobs:\n  a:\n    steps:\n      - run: |\n          node cli/dist/main.js npm patch --all\n",
        "packages/hfs/templates/app/hooks/husky/pre-push": "starci npm patch || exit $?\n",
        "packages/hfs/templates/app/package.json": '{ "scripts": { "patch": "starci npm patch" } }\n',
        "infra/ops/nightly.sh": "cd /srv && starci-harness npm patch\n",
        "packages/hfs/managed/lines.mts": "export const line = `npx --no-install starci npm patch${extra}`\n",
        "cli/src/command/lane/a.ts": 'await start([process.execPath, script, "npm", "patch", sha])\n',
        "cli/src/command/lane/b.ts": 'const step = { id: "x", command: "npm patch", args: [] }\n',
    }
    for (const [file, text] of Object.entries(calls)) assert.deepEqual(judged({ [file]: text }, patch), [], file)
    const own = { "cli/src/command/npm/patch.ts": 'import { patch } from "../../shared/packages/patching.js"\n' }
    assert.deepEqual(judged({ ...own, "cli/src/command/lane/c.ts": 'import { other, patch } from "../../shared/packages/patching.js"\n' }, patch), [], "another command runs its function")
    const spoken: Files = {
        "packages/hfs/templates/app/github/workflows/ci.yml": "# starci npm patch\n- name: starci npm patch\n- run: echo\n",
        ".github/workflows/ci.yml": "# node cli/dist/main.js npm patch\n- run: node cli/dist/main.js npm\n",
        "packages/hfs/managed/lines.mts": "// `npx starci npm patch`\nsay(`run starci npm patch`)\n",
        "packages/hfs/managed/lines.spec.mts": "const line = `npx starci npm patch`\n",
        "cli/src/command/lane/a.ts": 'run(["npm", "patch"])\nexport const verb = { path: ["npm", "patch"] }\n',
        ...own,
        "cli/src/command/lane/c.ts": 'import { helper } from "../../shared/packages/patching.js"\n',
    }
    for (const [file, text] of Object.entries(spoken)) only({ [file]: text }, "command-unnamed", "flows", /call `starci npm patch` nowhere/, patch)
})

void test("a command of three words is named by all three", () => {
    const set = { ...verb(["host", "config"], "local-write"), path: ["host", "config", "set"] } as unknown as AnyVerb
    const calls = changed(HOOK, "red: mend it", "`starci host config set <key>`, then mend it")
    assert.deepEqual(judged(calls, [GATE, set]), [])
    only({ ...calls, ...changed(LAND, "commit the change", "\"`host config set lanes`\"") }, "command-in-truth", LAND, /`host config set`/, [GATE, set])
    only({}, "command-unnamed", "flows", /`starci host config set`/, [GATE, set])
    assert.deepEqual(judged({ "cli/src/shared/a.ts": 'run([cli, "host", "config", "set", key])\n' }, [GATE, set]), [])
})

void test("a truth names no command, in a field or in a comment, but for harness/cli/", () => {
    const verbs = [GATE, verb(["npm", "install"], "read")]
    for (const said of ["`starci lane gate x --push`", "starci lane", "`lane gate --push`", "`npx starci-harness lane gate`"]) only(changed(LAND, "commit the change", `"${said}"`), "command-in-truth", LAND, /only flows\/ and hooks\/ call a command/, verbs)
    only(changed(LAND, "commit the change", "commit the change # then lane gate, `lane gate`"), "command-in-truth", LAND, /`lane gate`/, verbs)
    only({ "contexts/lane/about.yaml": "holds: what `starci lane gate` does\ntype: law\n" }, "command-in-truth", "contexts/lane/about.yaml", /starci lane gate/, verbs)
    for (const said of ["the lane gate holds it", "`npm install`", "the starci harness", "`@starci/lane gate`"]) assert.deepEqual(judged(changed(LAND, "commit the change", `"${said}"`), verbs), [], said)
    const own = "contexts/harness/cli/groups.yaml"
    assert.deepEqual(judged({ [own]: "ask: What does a group hold?\nanswer: \"The commands of one thing, as `starci lane gate`.\"\n" }), [])
    only({ [own]: "ask: What does a group hold?\nanswer: \"The commands of one thing, as `starci lane shut`.\"\n" }, "command-unknown", own, /no command has that name/)
})

void test("a folder has one of three types, its folders below inherit it, and inside creative/ there is no other", () => {
    const head = (type: string): string => `holds: a folder\n${type === "" ? "" : `type: ${type}\n`}`
    const at = (folder: string): string => `contexts/${folder}/about.yaml`
    const typed = (folder: string, type: string, more: Files = {}): Files => ({ [at(folder)]: head(type), ...more })
    assert.deepEqual(judged(typed("ui", "law", typed("ui/state", "model", typed("grammar/core", "", typed("grammar/core/creative", "creative"))))), [])
    only(typed("ui", ""), "truth-form", at("ui"), /names no type.*law, model, creative/)
    only(typed("ui", "rule"), "truth-form", at("ui"), /type rule.*law, model, creative/)
    only(typed("ui", "law", typed("ui/state", "law")), "truth-form", at("ui/state"), /inherits/)
    only(typed("grammar/core/models", "law"), "truth-form", at("grammar/core/models"), /inherits/)
    only(typed("creative", "law"), "truth-form", at("creative"), /creative\/ is of type creative/)
    only(typed("creative/words", "model"), "truth-form", at("creative/words"), /creative\/ is of type creative/)
})
