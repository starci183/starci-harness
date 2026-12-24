import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import type { VerbContext } from "../../shared/verb.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { regenerateContexts } from "../../core/contexts/anatomy.js"
import { BEGIN_MARKER, END_MARKER } from "../../core/contexts/anatomy-render.js"
import { pickFaults, readPicks } from "./pick-files.js"
import { pickIndexes } from "./pick-index.js"
import { contextsPickVerb } from "./pick.js"
import { familyChoices } from "./pick-choices.js"
import { chunksOf, corpusFiles } from "../../core/contexts/search-corpus.js"

const CHOICE = `id: select.choose.role
ask: How is a value picked?
vi: "chọn một trong hai công cụ"
look: [how many options]
rows:
  - row: words
    when: one value, a few short names seen at a glance
    use: RadioGroup
    not: { Select: "hides two answers behind a press" }
  - row: select
    when: one value, more options
    use: by-grammar
  - row: view
    when: the choice swaps the view
    see: tabs.choose.role
`
const TABS = `id: tabs.choose.role
ask: What does the pick change?
vi: "chuyển chế độ xem"
look: [what changes]
rows:
  - { row: switch, when: the view changes, use: none, how: a link, check: judgement }
`
const KEYS = `id: keys.choose.role
ask: How is a question answered?
vi: "trả lời câu hỏi"
look: [the thumb]
rows:
  - { row: order, when: an order of pieces, use: PickRow, check: judgement }
`
const answer = (use: string): string => `answers: select.choose.role\nrows:\n  - row: select\n    use: ${use}\n    check: judgement\n`
const TREE = {
    "contexts/ui/pick/index.yaml": 'jobs:\n  - { job: go, reader: "moves on" }\n  - { job: choose, reader: "picks a value" }\n',
    "contexts/ui/pick/go/tabs.role.yaml": TABS,
    "contexts/grammars/offset-pop/pick/choose/keys.role.yaml": KEYS,
    "contexts/ui/pick/choose/select.role.yaml": CHOICE,
    "contexts/grammars/contract.yaml": "grammars: [core, offset-pop]\n",
    "contexts/grammars/core/pick/choose/select.role.yaml": answer("Select"),
    "contexts/grammars/offset-pop/pick/choose/select.role.yaml": answer("PickRow"),
    "packages/grammar/src/common/index.ts": 'export { RadioGroup } from "./RadioGroup"\n',
    "packages/grammar/src/core/index.ts": "export const Select = 1\n",
    "packages/grammar/src/offset-pop/index.ts": "export const PickRow = 1\n",
}

const inTree = <T>(files: Readonly<Record<string, string>>, use: (root: string, knowledge: string) => T): T => {
    const root = mkdtempSync(join(tmpdir(), "pick-"))
    try {
        for (const [path, content] of Object.entries({ ...TREE, ...files })) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        return use(root, join(root, "contexts"))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const faults = (files: Readonly<Record<string, string>>): string => inTree(files, (_root, knowledge) => pickFaults(knowledge).map((fault) => fault.detail).join("\n"))
const choice = (from: string, to: string): Readonly<Record<string, string>> => {
    assert.ok(CHOICE.includes(from), from)
    return { "contexts/ui/pick/choose/select.role.yaml": CHOICE.replace(from, to) }
}

void test("a right tree of pick files has no fault, and each family gets its own answers first and never another's", () => {
    assert.equal(faults({}), "")
    inTree({}, (_root, knowledge) => {
        const tree = readPicks(knowledge)
        const rows = (family: string): readonly string[] => familyChoices(tree, family).find((one) => one.id === "select.choose.role")?.rows.map((row) => `${row.row} ${row.use ?? row.see.join()}`) ?? []
        assert.deepEqual(rows("core"), ["select Select", "words RadioGroup", "view tabs.choose.role"])
        assert.deepEqual(rows("offset-pop"), ["select PickRow", "words RadioGroup", "view tabs.choose.role"])
        assert.deepEqual(tree.families.map((family) => familyChoices(tree, family).map((one) => one.id)), [["tabs.choose.role", "select.choose.role"], ["tabs.choose.role", "select.choose.role", "keys.choose.role"]])
    })
})

void test("a broken pick file is a fault that names what to write", () => {
    assert.match(faults(choice("    use: RadioGroup\n", "    use: RadioGroup or Select\n")), /ONE exported component/)
    assert.match(faults(choice("    use: RadioGroup\n", "    use: RadioGruop\n")), /RadioGruop, which core does not have/)
    assert.match(faults(choice("    use: RadioGroup\n", "    use: Select\n")), /Select, which offset-pop does not have.*by-grammar/)
    assert.match(faults(choice("    use: RadioGroup\n", "")), /or the choice that answers it/)
    assert.match(faults(choice("    see: tabs.choose.role", "    see: tabs.choose.rule")), /names tabs\.choose\.rule/)
    assert.match(faults(choice("when: one value, more options", `when: ${"x".repeat(141)}`)), /when/)
    assert.match(faults(choice("  - row: select\n", "  - row: words\n")), /two rows words/)
    assert.match(faults(choice("id: select.choose.role", "id: select.choose.kind")), /choose\/select\.kind\.yaml/)
    assert.match(faults(choice("look: [how many options]", "looks: [how many options]")), /look/)
    assert.match(faults(choice('vi: "chọn một trong hai công cụ"', "vi: pick one of two tools")), /needs `vi`/)
    assert.match(faults({ "contexts/ui/pick/choose/broken.role.yaml": "id: [\n" }), /is not YAML/)
    assert.match(faults({ "contexts/grammars/offset-pop/pick/choose/select.role.yaml": "answers: select.choose.role\nrows:\n  - { row: words, use: PickRow, check: judgement }\n" }), /select has no answer in offset-pop/)
})

void test("a key the form does not have is a fault", () => {
    for (const key of ["if: { options: [2, 3] }", 'say: ["chọn một"]', "code: <RadioGroup />"])
        assert.match(faults(choice("    use: RadioGroup\n", `    use: RadioGroup\n    ${key}\n`)), new RegExp(`Unrecognized key.*${key.split(":")[0] ?? ""}`))
    assert.match(faults({ "contexts/ui/pick/choose/select.role.yaml": `${CHOICE}cases:\n  - { say: "chọn", is: nothing }\n` }), /Unrecognized key.*cases/)
})

void test("the index of a family has one line a choice, by job, with the components of that family alone", () => {
    inTree({}, (_root, knowledge) => {
        const [core = "", pop = ""] = pickIndexes(knowledge).map((one) => one.text)
        const lines = (text: string): string[] => text.split("\n").filter((line) => /^(?:##|-) /.test(line))
        const shared = ["## go: moves on", "- tabs.choose.role: What does the pick change? no component", "## choose: picks a value"]
        assert.deepEqual(lines(core), [...shared, "- select.choose.role: How is a value picked? Select, RadioGroup"])
        assert.deepEqual(lines(pop), [...shared, "- select.choose.role: How is a value picked? PickRow, RadioGroup", "- keys.choose.role: How is a question answered? PickRow"])
    })
})

void test("the generator writes the index of each family, and neither the contexts index nor the search corpus repeats it", () => {
    const harness = {
        "contexts/hfs/slots.yaml": "slots: []\n",
        "contexts/hfs/rules.yaml": "enforcerKinds:\n  hfs: a check of the hfs CLI\nrules: []\n",
        "contexts/code/be/.keep": "",
        "contexts/code/fe/.keep": "",
        "contexts/project/anatomy.md": `# Anatomy\n\n${BEGIN_MARKER}\nstale\n${END_MARKER}\n`,
    }
    inTree(harness, (root, knowledge) => {
        const written = regenerateContexts(knowledge)
        for (const file of ["contexts/grammars/core/pick.md", "contexts/grammars/offset-pop/pick.md"]) {
            assert.ok(written.includes(file), file)
            assert.ok(!corpusFiles(root).includes(file), file)
        }
        assert.ok(!readFileSync(join(knowledge, "project", "index.md"), "utf8").includes("pick.md"))
        assert.deepEqual(regenerateContexts(knowledge), [], "a second run changes nothing")
    })
})

void test("a pick file is searched by its ids, and its choice in Vietnamese too", () => {
    const chunks = chunksOf("contexts/ui/pick/choose/select.role.yaml", CHOICE)
    assert.deepEqual(chunks.map((chunk) => chunk.anchor), ["select.choose.role", "select.choose.role:words", "select.choose.role:select", "select.choose.role:view"])
    assert.match(chunks[0]?.text ?? "", /chọn một trong hai công cụ/)
    assert.match(chunks[1]?.text ?? "", /a few short names/)
    const own = chunksOf("contexts/grammars/core/pick/choose/select.role.yaml", answer("Select"))
    assert.deepEqual(own.map((chunk) => chunk.anchor), ["contexts/grammars/core/pick/choose/select.role.yaml#top", "contexts/grammars/core/pick/choose/select.role.yaml#select"])
})

const ask = async (root: string, flags: { readonly id?: string; readonly grammar?: string }, cwd = root): Promise<string> =>
    (await contextsPickVerb.run({ cwd, json: false } as VerbContext, { id: flags.id, grammar: flags.grammar, cwd: root })).message

void test("contexts pick prints the index or one choice, for the flag's family, the app's, or the one it says it assumed; it guesses nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "pick-verb-"))
    try {
        for (const [path, content] of Object.entries({ ...TREE, "app/hfs.json": '{ "sides": { "fe": { "grammar": "offset-pop" } } }' })) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        const id = "select.choose.role"
        assert.match(await ask(root, {}), /^core \(assumed[\s\S]*# Choices of core[\s\S]*- select\.choose\.role: How is a value picked\? Select, RadioGroup$/)
        assert.match(await ask(root, { id }), /^core \(assumed[\s\S]*itself:\n- select: [\s\S]*→ Select\n[\s\S]*every family:\n- words: [\s\S]*not Select: hides/)
        assert.match(await ask(root, { id }, join(root, "app")), /^offset-pop \(hfs\.json\)[\s\S]*→ PickRow/)
        assert.match(await ask(root, { id, grammar: "offset-pop" }), /^offset-pop \(--grammar\)[\s\S]*→ PickRow/)
        const one = await ask(root, { id: `${id}:words` })
        assert.match(one, /- words:/)
        assert.doesNotMatch(one, /- select:/)
        await assert.rejects(async () => await ask(root, { id: "chọn khung giờ" }), /never the words of a request/)
        await assert.rejects(async () => await ask(root, { id: "select.choose.kind" }), /near: select\.choose\.role/)
        await assert.rejects(async () => await ask(root, { id: `${id}:word` }), /its rows: select, words, view/)
        await assert.rejects(async () => await ask(root, { id: "keys.choose.role" }), /of offset-pop alone/)
        await assert.rejects(async () => await ask(root, { id, grammar: "cubist" }), /no Grammar family/)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

const shipped = join(runtimeRoot(), "contexts")

void test("the pick files of this harness have no fault", () => {
    assert.deepEqual(pickFaults(shipped), [])
})

// An agent reads the whole index of its family before it draws, so it stays under 2,000 tokens; these pages hold about 4.15 characters a token (o200k).
const INDEX_CHARS = 8300

void test("the index of each family stays short enough to be read whole", () => {
    for (const { file, text } of pickIndexes(shipped)) assert.ok(text.length <= INDEX_CHARS, `${file} has ${String(text.length)} characters, over ${String(INDEX_CHARS)}: shorten the questions (\`ask\`)`)
})
