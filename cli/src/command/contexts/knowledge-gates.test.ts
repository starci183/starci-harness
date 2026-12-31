import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { putHfs } from "../../shared/hfs-fixture.js"
import { judgeAnatomy } from "./anatomy-gate.js"
import { regenerateContexts } from "./anatomy.js"
import { judgeContract, judgeDnaIds, judgeLookPlaces, judgeUiFamilies } from "./knowledge-gates.js"

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

const sandbox = (): { root: string; knowledge: string; done: () => void } => {
    const root = mkdtempSync(join(tmpdir(), "knowledge-gates-"))
    return { root, knowledge: join(root, "contexts"), done: () => { rmSync(root, { recursive: true, force: true }); } }
}

const INDEX = "holds: how each component looks\ntype: law\nfamilies: [core, offset-pop]\n"

/** A knowledge tree of two families with the given ui pages. */
const split = (pages: Record<string, string>, use: (knowledge: string, root: string) => void): void => {
    const { root, knowledge, done } = sandbox()
    try {
        const files = { "grammar/about.yaml": INDEX, ...pages }
        for (const [path, content] of Object.entries(files)) put(root, `contexts/${path}`, content)
        use(knowledge, root)
    } finally {
        done()
    }
}

void test("a ui truth in neutral words, with its families only in the paths of their files, is clean", () => {
    const page = [
        "ask: How does a field part from its ground?",
        "answer: As the family draws it. Generous white space, `white-space: nowrap`, white-space.",
        "why: The core of it, tone `pink` reads `--grammar-pink`, `@starci/grammar/core/ext/graph` in `src/core/ext/graph.tsx`.",
        "held: [DNA-OFFSET-POP-HARD-SHADOWS]",
        "see: [grammar/core/dna, grammar/offset-pop/dna]",
        "",
    ].join("\n")
    split({ "ui/use/field/ground.yaml": page, "code/fe/ui.yaml": "answer: Core is white.\n" }, (knowledge) => {
        assert.deepEqual(judgeUiFamilies(knowledge), [])
    })
})

void test("a ui truth that names a family, a paint word or a family sheet is named with its line and where the sentence belongs", () => {
    const cases: [string, RegExp][] = [
        ["In Core a field has a shadow.", /ui\/field\.yaml:3 says "Core".*belongs in contexts\/grammar\/core\/dna\.yaml/],
        ["The grammar `core` has it.", /"core"/],
        ["Offset Pop draws a line.", /"Offset Pop".*belongs in contexts\/grammar\/offset-pop\/dna\.yaml/],
        ["See `offset-pop-ticket--ready`.", /"offset-pop"/],
        ["A White card on the gray ground, grey, pink or violet.", /"White", "gray", "grey", "pink", "violet".*core\/dna\.yaml and contexts\/grammar\/offset-pop\/dna\.yaml/],
        ["Owner `src/core/look-fields.css`.", /"src\/core\/look-fields\.css"/],
        ["Owner `src/offset-pop/theme.css`.", /says "src\/offset-pop\/theme\.css", and/],
    ]
    for (const [sentence, says] of cases) {
        split({ "ui/field.yaml": `ask: How does it look?\nanswer: >-\n  ${sentence}\n` }, (knowledge) => {
            const found = judgeUiFamilies(knowledge)
            assert.deepEqual(found.map((finding) => finding.subject), ["contexts/ui/field.yaml:3"], sentence)
            assert.match(found[0]?.detail ?? "", says)
        })
    }
})

void test("a ui truth cites the dna of a family by its path, which names no family", () => {
    split({ "ui/field.yaml": "ask: How does it look?\nanswer: As grammar/core/dna and grammar/offset-pop/dna say.\n" }, (knowledge) => {
        assert.deepEqual(judgeUiFamilies(knowledge), [])
    })
})

void test("the families come from the about.yaml of the Grammar, and one that lists none is itself a finding", () => {
    const page = { "ui/field.yaml": "answer: Core and Paper Cut.\n" }
    split({ ...page, "grammar/about.yaml": "holds: x\nfamilies: [paper-cut]\n" }, (knowledge) => {
        assert.match(judgeUiFamilies(knowledge)[0]?.detail ?? "", /says "Paper Cut", and/)
    })
    split({ ...page, "grammar/about.yaml": "holds: x\n" }, (knowledge) => {
        assert.deepEqual(judgeUiFamilies(knowledge).map((finding) => finding.subject), ["contexts/grammar/about.yaml"])
    })
})

void test("a ui truth that names a family makes the anatomy gate red", () => {
    split({ "ui/about.yaml": "holds: a screen\ntype: law\n", "ui/words/about.yaml": "holds: the words\n", "ui/words/write.yaml": "ask: How does it look?\nanswer: As in Core.\n", "grammar/about.yaml": "holds: how a family thinks\ntype: law\nfamilies: [core]\n", "grammar/core/about.yaml": "holds: core\n", "grammar/core/dna.yaml": "ask: How does this family think?\nrows:\n  - { when: anything, then: yours }\n" }, (knowledge, root) => {
        putHfs(root)
        regenerateContexts(knowledge)
        assert.deepEqual(judgeAnatomy(knowledge).red.map((gap) => gap.code), ["ANATOMY_UI_NAMES_FAMILY"])
    })
})

void test("a DNA id is cited only while a law has it; a family of ids needs one id under its name", () => {
    split(
        {
            "../packages/grammar/contract/law/DNA-CORE-ONE.yaml": "ask: Which?\nanswer: one\ndata: { role: root, measure: { kind: source }, owner: fixture }\n",
            "ui/page.yaml": "why: Held by `DNA-CORE-ONE`, `DNA-CORE-*`, `DNA-CORE-GONE` and `DNA-COMMON-*`.\n",
        },
        (knowledge) => {
            assert.deepEqual(judgeDnaIds(knowledge).map((finding) => finding.subject).sort((left, right) => left.localeCompare(right)), ["DNA-COMMON-*", "DNA-CORE-GONE"])
        },
    )
})

void test("the contract is red for a file that is not its form and a law that names a role it lacks", () => {
    split(
        {
            "../packages/grammar/contract/law/DNA-CORE-ONE.yaml": "ask: Which?\nanswer: one\ndata: { role: card, measure: { kind: source }, owner: fixture }\n",
            "../packages/grammar/contract/role/odd.yaml": "ask: What?\nanswer: A line.\n",
        },
        (knowledge) => {
            assert.deepEqual(judgeContract(knowledge).map((finding) => finding.subject), ["packages/grammar/contract/role/odd.yaml", "packages/grammar/contract/law/DNA-CORE-ONE.yaml"])
        },
    )
})

void test("contexts/ui and contexts/grammar and contexts/update/grammar hold their files and no other, and ui/lines stays short", () => {
    const kept = ["ui/about.yaml", "ui/words/about.yaml", "ui/words/write.yaml", "grammar/core/about.yaml", "grammar/core/dna.yaml", "grammar/offset-pop/about.yaml", "grammar/offset-pop/dna.yaml", "update/grammar/about.yaml", "update/grammar/change.yaml", "update/grammar/release.yaml"]
    split(Object.fromEntries([...kept.map((path) => [path, "x\n"]), ["ui/lines.yaml", "x\n".repeat(10)]]), (knowledge) => {
        assert.deepEqual(judgeLookPlaces(knowledge), [])
    })
    const stray = ["grammar/core/kit/a.html", "grammar/core/models/a.yaml", "grammar/rule/a.yaml", "ui/first-look.yaml", "ui/pick/a/b.yaml", "ui/words/right-and-wrong.yaml", "update/grammar/change-look.yaml"]
    split(Object.fromEntries([...stray.map((path) => [path, "x\n"]), ["ui/lines.yaml", "x\n".repeat(11)]]), (knowledge) => {
        const found = judgeLookPlaces(knowledge)
        assert.deepEqual(found.map((finding) => finding.subject), [...stray.map((path) => `contexts/${path}`), "contexts/ui/lines.yaml"])
        assert.match(found[0]?.detail ?? "", /how a component is used stands in its JSDoc; how a family thinks in its dna/)
    })
})
