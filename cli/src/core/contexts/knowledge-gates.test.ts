import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { judgeAnatomy } from "./anatomy-gate.js"
import { judgeDnaIds, judgeRuleDocs, judgeUiFamilies } from "./knowledge-gates.js"

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

const sandbox = (): { root: string; knowledge: string; done: () => void } => {
    const root = mkdtempSync(join(tmpdir(), "knowledge-gates-"))
    return { root, knowledge: join(root, "contexts"), done: () => { rmSync(root, { recursive: true, force: true }); } }
}

void test("a rule no truth of any domain names has no doc; the catalog itself and the index do not count", () => {
    const { root, knowledge, done } = sandbox()
    try {
        put(root, "contexts/hfs/rules.yaml", "rules:\n  - id: R100\n  - id: R101\n  - id: R102\n  - id: R103\n")
        put(root, "contexts/code/fe/ui.yaml", "held: [R100]\n")
        put(root, "contexts/lane/check/fast.yaml", "held: [R101]\n")
        put(root, "contexts/hfs/slot/app/page.yaml", "held: [R102]\n")
        put(root, "contexts/index/part/hfs.md", "R103\n")
        assert.deepEqual(judgeRuleDocs(knowledge).map((finding) => finding.subject), ["R102", "R103"])
    } finally {
        done()
    }
})

const INDEX = "holds: how each component looks\nfamilies: [core, offset-pop]\n"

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
        "see: [grammar/core/look/field, grammar/offset-pop/look/field]",
        "",
    ].join("\n")
    split({ "ui/use/field/ground.yaml": page, "code/fe/ui.yaml": "answer: Core is white.\n" }, (knowledge) => {
        assert.deepEqual(judgeUiFamilies(knowledge), [])
    })
})

void test("a ui truth that names a family, a paint word or a family sheet is named with its line and where the sentence belongs", () => {
    const cases: [string, RegExp][] = [
        ["In Core a field has a shadow.", /ui\/field\.yaml:3 says "Core".*belongs in contexts\/grammar\/core\/look\/ \(/],
        ["The grammar `core` has it.", /"core"/],
        ["Offset Pop draws a line.", /"Offset Pop".*belongs in contexts\/grammar\/offset-pop\/look\/ \(/],
        ["See `offset-pop-ticket--ready`.", /"offset-pop"/],
        ["A White card on the gray ground, grey, pink or violet.", /"White", "gray", "grey", "pink", "violet".*core\/look\/ and contexts\/grammar\/offset-pop\/look\//],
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
    split({ "ui/about.yaml": "holds: a screen\n", "ui/field.yaml": "ask: How does it look?\nanswer: As in Core.\n", "hfs/rules.yaml": "enforcerKinds: {}\nrules: []\n", "hfs/slots.yaml": "slots: []\n" }, (knowledge) => {
        assert.deepEqual(judgeAnatomy(knowledge).red.map((gap) => gap.code), ["ANATOMY_UI_NAMES_FAMILY"])
    })
})

void test("a DNA id is cited only while a law has it; a family of ids needs one id under its name", () => {
    split(
        {
            "grammar/law/DNA-CORE-ONE.yaml": "ask: Which?\nanswer: one\ndata: { role: root, measure: { kind: source }, owner: fixture }\n",
            "ui/page.yaml": "why: Held by `DNA-CORE-ONE`, `DNA-CORE-*`, `DNA-CORE-GONE` and `DNA-COMMON-*`.\n",
        },
        (knowledge) => {
            assert.deepEqual(judgeDnaIds(knowledge).map((finding) => finding.subject).sort((left, right) => left.localeCompare(right)), ["DNA-COMMON-*", "DNA-CORE-GONE"])
        },
    )
})
