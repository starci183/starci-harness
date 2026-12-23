import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import type { VerbContext } from "../../shared/verb.js"
import { runtimeRoot } from "../state/ledger.js"
import { gapsOf, meet, sameFacts } from "./pick-facts.js"
import { pickFaults, readPicks } from "./pick-files.js"
import { pickRanker } from "./pick-rank.js"
import { contextsPickVerb } from "./pick-verb.js"
import { pickBook } from "./pick.js"
import { chunksOf } from "./search-corpus.js"

const CHOICE = `id: select.choose.role
ask: How is a value picked?
look: [how many options]
rows:
  - row: words
    when: one value, 2 or 3 short options
    if: { values: 1, options: [2, 3], label: [0, 16] }
    use: RadioGroup
    say: ["chọn một trong hai công cụ", "pick one of two tools"]
    check: judgement
  - row: select
    when: one value, more options
    if: [{ values: 1, options: [4, null] }, { values: 1, options: [2, 3], label: [17, null] }]
    use: by-grammar
    say: ["chọn khung giờ", "pick a time slot"]
cases:
  - { say: "chọn một trong hai ngôn ngữ", facts: { values: 1, options: 2, label: 10 }, is: words }
  - { say: "chọn khung giờ giao hàng", facts: { values: 1, options: 9, label: 5 }, is: select }
`
const answer = (use: string, why = ""): string => `answers: select.choose.role\nrows:\n  - row: select\n    use: ${use}\n    check: judgement\n${why}`
const TREE = {
    "contexts/ui/pick/index.yaml": 'jobs:\n  - { job: choose, reader: "picks a value" }\n',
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

void test("a right tree of pick files has no fault, and each family gets its own answer", () => {
    assert.equal(faults({}), "")
    inTree({}, (_root, knowledge) => {
        const book = pickBook(readPicks(knowledge))
        assert.deepEqual(book.families.map((family) => book.answer("select.choose.role:select", family)?.use), ["Select", "PickRow"])
        assert.deepEqual(book.families.map((family) => book.answer("select.choose.role:words", family)?.use), ["RadioGroup", "RadioGroup"])
        assert.equal(book.has("select.choose.role:words"), true)
        assert.equal(book.has("select.choose.role:word"), false)
        assert.ok(book.near("select.choose.role:word").includes("select.choose.role:words"))
    })
})

void test("a broken pick file is a fault that names what to write", () => {
    assert.match(faults(choice("    use: RadioGroup\n", "    use: RadioGroup or Select\n")), /ONE exported component/)
    assert.match(faults(choice("    use: RadioGroup\n", "    use: RadioGruop\n")), /RadioGruop, which core does not have/)
    assert.match(faults(choice("    use: RadioGroup\n", "")), /or the choice that answers it/)
    assert.match(faults(choice('say: ["chọn khung giờ", "pick a time slot"]', 'say: ["pick a slot", "pick a time slot"]')), /one phrase in Vietnamese/)
    assert.match(faults(choice("when: one value, more options", `when: ${"x".repeat(141)}`)), /when/)
    assert.match(faults(choice("  - row: select\n", "  - row: words\n")), /two rows words/)
    assert.match(faults(choice("id: select.choose.role", "id: select.choose.kind")), /choose\/select\.kind\.yaml/)
    assert.match(faults({ "contexts/ui/pick/choose/broken.role.yaml": "id: [\n" }), /is not YAML/)
    assert.match(faults({ "contexts/grammars/offset-pop/pick/choose/select.role.yaml": "answers: select.choose.role\nrows:\n  - { row: words, use: PickRow, check: judgement }\n" }), /select has no answer in offset-pop/)
})

void test("counted rows never meet and leave no gap, and the facts of a case lead to its row", () => {
    assert.match(faults(choice("options: [4, null]", "options: [3, null]")), /both match one set of facts/)
    assert.match(faults(choice("options: [4, null]", "options: [6, null]")), /no counted row answers options 4 to 5/)
    assert.match(faults(choice("options: 9, label: 5 }, is: select", "options: 2, label: 5 }, is: select")), /lead to words, not to select/)
    assert.match(faults(choice('  - { say: "chọn khung giờ giao hàng", facts: { values: 1, options: 9, label: 5 }, is: select }\n', "")), /no case leads to select/)
    assert.equal(sameFacts({ options: [2, 3] }, { options: 3, label: 40 }), true)
    assert.equal(sameFacts({ options: [2, 3] }, { label: 4 }), false)
    assert.equal(meet({ a: 1, b: [1, 4] }, { b: [4, null] }), true)
    assert.deepEqual(gapsOf([{ n: [1, 2] }, { n: [3, null] }]), [])
})

void test("what is counted in the code leads to a suggestion only where the component answers a counted row", () => {
    inTree({}, (_root, knowledge) => {
        const book = pickBook(readPicks(knowledge))
        assert.equal(book.suggest("Select", { values: 1, options: 2, label: 11 }, "core")?.use, "RadioGroup")
        assert.equal(book.suggest("PickRow", { values: 1, options: 2, label: 11 }, "offset-pop")?.use, "RadioGroup")
        assert.equal(book.suggest("Select", { values: 1, options: 9, label: 11 }, "core"), undefined)
        assert.equal(book.suggest("Select", { options: 2 }, "core"), undefined)
        assert.equal(book.suggest("Tabs", { values: 1, options: 7 }, "core"), undefined)
    })
})

void test("a pick file is searched by its ids, and its cases are not", () => {
    const chunks = chunksOf("contexts/ui/pick/choose/select.role.yaml", CHOICE)
    assert.deepEqual(chunks.map((chunk) => chunk.anchor), ["select.choose.role", "select.choose.role:words", "select.choose.role:select"])
    assert.match(chunks[1]?.text ?? "", /chọn một trong hai công cụ/)
    assert.ok(chunks.every((chunk) => !chunk.text.includes("ngôn ngữ")))
    const own = chunksOf("contexts/grammars/core/pick/choose/select.role.yaml", answer("Select"))
    assert.deepEqual(own.map((chunk) => chunk.anchor), ["contexts/grammars/core/pick/choose/select.role.yaml#top", "contexts/grammars/core/pick/choose/select.role.yaml#select"])
})

const ask = async (root: string, flags: { readonly question?: string; readonly grammar?: string }, cwd = root): Promise<string> =>
    (await contextsPickVerb.run({ cwd, json: false } as VerbContext, { question: flags.question, grammar: flags.grammar, limit: undefined, cwd: root })).message

void test("contexts pick answers for one family: the flag's, the app's, or the one it says it assumed", async () => {
    const root = mkdtempSync(join(tmpdir(), "pick-verb-"))
    try {
        for (const [path, content] of Object.entries({ ...TREE, "app/hfs.json": '{ "sides": { "fe": { "grammar": "offset-pop" } } }' })) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        const question = "chọn khung giờ"
        assert.match(await ask(root, { question }), /^core \(assumed[\s\S]*1\. Select {2}select\.choose\.role:select/)
        assert.match(await ask(root, { question }, join(root, "app")), /^offset-pop \(hfs\.json\)[\s\S]*1\. PickRow/)
        assert.match(await ask(root, { question, grammar: "offset-pop" }), /^offset-pop \(--grammar\)[\s\S]*1\. PickRow/)
        assert.doesNotMatch(await ask(root, { question, grammar: "offset-pop" }), /1\. Select/)
        assert.match(await ask(root, { question: "zzz qqq" }), /Nothing fits[\s\S]*contexts\/ui\/pick\/choose\//)
        await assert.rejects(async () => await ask(root, { question, grammar: "cubist" }), /no Grammar family/)
        await assert.rejects(async () => await ask(root, {}), /needs the request/)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

const shipped = join(runtimeRoot(), "contexts")

void test("the pick files of this harness have no fault", () => {
    assert.deepEqual(pickFaults(shipped), [])
})

void test("every case of every choice is among the first three of contexts pick, in each family", () => {
    const tree = readPicks(shipped)
    const book = pickBook(tree)
    const missed = tree.families.flatMap((family) => {
        const rank = pickRanker(tree, book, family)
        return tree.choices
            .filter((one) => one.family === undefined || one.family === family)
            .flatMap((one) => one.cases.filter((given) => !rank(given.say, 3).some((hit) => [hit.ref, ...hit.answers.map((own) => own.ref)].includes(`${one.id}:${given.is}`))).map((given) => `${family} ${one.id}:${given.is}: ${given.say}`))
    })
    assert.deepEqual(missed, [])
})
