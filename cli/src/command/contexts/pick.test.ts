import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { pickFaults, readPicks } from "../../shared/pick-files.js"

const CHOICE = `ask: How is a value picked?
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
const TABS = `ask: What does the pick change?
look: [what changes]
rows:
  - { row: switch, when: the view changes, use: none, how: a link, check: judgement }
`
const KEYS = `ask: How is a question answered?
look: [the thumb]
rows:
  - { row: order, when: an order of pieces, use: PickRow, check: judgement }
`
const answer = (use: string): string => `rows:\n  - row: select\n    use: ${use}\n    check: judgement\n`
const TREE = {
    "contexts/ui/pick/go/tabs.choose.role.yaml": TABS,
    "contexts/grammar/offset-pop/pick/choose/keys.choose.role.yaml": KEYS,
    "contexts/ui/pick/choose/select.choose.role.yaml": CHOICE,
    "contexts/grammar/about.yaml": "holds: how each component looks\nfamilies: [core, offset-pop]\n",
    "contexts/grammar/core/pick/choose/select.choose.role.yaml": answer("Select"),
    "contexts/grammar/offset-pop/pick/choose/select.choose.role.yaml": answer("PickRow"),
    "packages/grammar/src/common/index.ts": 'export { RadioGroup } from "./RadioGroup"\n',
    "packages/grammar/src/core/index.ts": "export const Select = 1\n",
    "packages/grammar/src/offset-pop/index.ts": "export const PickRow = 1\n",
}

const inTree = <T>(files: Readonly<Record<string, string>>, use: (knowledge: string) => T): T => {
    const root = mkdtempSync(join(tmpdir(), "pick-"))
    try {
        for (const [path, content] of Object.entries({ ...TREE, ...files })) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        return use(join(root, "contexts"))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const faults = (files: Readonly<Record<string, string>>): string => inTree(files, (knowledge) => pickFaults(knowledge).map((fault) => fault.detail).join("\n"))
const choice = (from: string, to: string): Readonly<Record<string, string>> => {
    assert.ok(CHOICE.includes(from), from)
    return { "contexts/ui/pick/choose/select.choose.role.yaml": CHOICE.replace(from, to) }
}

void test("a right tree of pick files has no fault, and each choice is named by its file and answered by each family", () => {
    assert.equal(faults({}), "")
    inTree({}, (knowledge) => {
        const tree = readPicks(knowledge)
        assert.deepEqual(tree.choices.map(({ id, job, family }) => [id, job, family]), [["select.choose.role", "choose", undefined], ["tabs.choose.role", "go", undefined], ["keys.choose.role", "choose", "offset-pop"]])
        assert.deepEqual(tree.families.map((family) => [...(tree.answers.get(family) ?? [])].map(([ref, own]) => `${ref} ${own.row.use}`)), [["select.choose.role:select Select"], ["select.choose.role:select PickRow"]])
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
    assert.match(faults({ "contexts/ui/pick/choose/select.yaml": CHOICE }), /select is no choice: name the file/)
    assert.match(faults({ "contexts/ui/pick/go/select.choose.role.yaml": CHOICE }), /is already owned by/)
    assert.match(faults(choice("look: [how many options]", "looks: [how many options]")), /look/)
    assert.match(faults({ "contexts/ui/pick/choose/broken.choose.role.yaml": "ask: [\n" }), /is not YAML/)
    assert.match(faults({ "contexts/grammar/offset-pop/pick/choose/select.choose.role.yaml": "rows:\n  - { row: words, use: PickRow, check: judgement }\n" }), /select has no answer in offset-pop/)
})

void test("a key the form does not have is a fault", () => {
    for (const key of ["if: { options: [2, 3] }", 'say: ["chọn một"]', "code: <RadioGroup />"])
        assert.match(faults(choice("    use: RadioGroup\n", `    use: RadioGroup\n    ${key}\n`)), new RegExp(`Unrecognized key.*${key.split(":")[0] ?? ""}`))
    assert.match(faults({ "contexts/ui/pick/choose/select.choose.role.yaml": `${CHOICE}cases:\n  - { say: "chọn", is: nothing }\n` }), /Unrecognized key.*cases/)
})

const shipped = join(runtimeRoot(), "contexts")

void test("the pick files of this harness have no fault", () => {
    assert.deepEqual(pickFaults(shipped), [])
})
