import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { judgeAnatomy } from "./anatomy-gate.js"
import { judgeDnaIds, judgeFamilyLooks, judgeRuleDocs, judgeUiFamilies } from "./knowledge-gates.js"

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

const sandbox = (): { root: string; knowledge: string; done: () => void } => {
    const root = mkdtempSync(join(tmpdir(), "knowledge-gates-"))
    return { root, knowledge: join(root, "contexts"), done: () => { rmSync(root, { recursive: true, force: true }); } }
}

void test("a rule no living page names has no doc; a generated section index does not count", () => {
    const { root, knowledge, done } = sandbox()
    try {
        put(root, "contexts/hfs/rules.yaml", "rules:\n  - id: R100\n  - id: R101\n  - id: R102\n")
        put(root, "contexts/code/fe/ui.md", "R100 is taught here.\n")
        put(root, "contexts/hfs/notes.yaml", "R101 only in data.\n")
        put(root, "contexts/project/work-sections.md", "R102 only in a generated index.\n")
        assert.deepEqual(judgeRuleDocs(knowledge).map((finding) => finding.subject), ["R101", "R102"])
    } finally {
        done()
    }
})

const LOOK = "# Look\n\n## Field\n\nText.\n\n## Chip and status\n"
const CONTRACT = "grammars: [core, offset-pop]\n"

/** A knowledge tree of two families with the given ui pages. */
const split = (pages: Record<string, string>, use: (knowledge: string, root: string) => void): void => {
    const { root, knowledge, done } = sandbox()
    try {
        const files = { "grammars/contract.yaml": CONTRACT, "grammars/core/look.md": LOOK, "grammars/offset-pop/look.md": LOOK, ...pages }
        for (const [path, content] of Object.entries(files)) put(root, `contexts/${path}`, content)
        use(knowledge, root)
    } finally {
        done()
    }
}

void test("a ui page in neutral words, with its families only inside links to their pages, is clean", () => {
    const page = [
        "A field parts from its ground ([core](../../grammars/core/look.md#field), [Offset",
        "Pop](../../grammars/offset-pop/look.md#field)). Generous white space, `white-space: nowrap`, white-space.",
        "The core of it: tone `pink` reads `--grammar-pink`, `@starci/grammar/core/ext/graph` in `src/core/ext/graph.tsx`; `DNA-OFFSET-POP-HARD-SHADOWS` judges it.",
        "```css",
        "color: white;",
        "```",
        "",
    ].join("\n")
    split({ "ui/components/field.md": page, "ui/composition-sections.md": "Core is white (generated).\n", "code/fe/ui.md": "Core is white.\n" }, (knowledge) => {
        assert.deepEqual([...judgeUiFamilies(knowledge), ...judgeFamilyLooks(knowledge)], [])
    })
})

void test("a ui page that names a family, a paint word or a family sheet is named with its line and where the sentence belongs", () => {
    const cases: [string, RegExp][] = [
        ["In Core a field has a shadow.", /ui\/field\.md:3 says "Core".*belongs in contexts\/grammars\/core\/look\.md \(/],
        ["The grammar `core` has it.", /"core"/],
        ["Offset Pop draws a line.", /"Offset Pop".*belongs in contexts\/grammars\/offset-pop\/look\.md \(/],
        ["See `offset-pop-ticket--ready`.", /"offset-pop"/],
        ["[Offset Pop](../grammars/contract.md) has it.", /"Offset Pop"/],
        ["A White card on the gray ground, grey, pink or violet.", /"White", "gray", "grey", "pink", "violet".*core\/look\.md and contexts\/grammars\/offset-pop\/look\.md/],
        ["Owner `src/core/look-fields.css`.", /"src\/core\/look-fields\.css"/],
        ["Owner `src/offset-pop/theme.css`.", /says "src\/offset-pop\/theme\.css", and/],
    ]
    for (const [sentence, says] of cases) {
        split({ "ui/field.md": `# Field\n\n${sentence}\n` }, (knowledge) => {
            const found = judgeUiFamilies(knowledge)
            assert.deepEqual(found.map((finding) => finding.subject), ["contexts/ui/field.md:3"], sentence)
            assert.match(found[0]?.detail ?? "", says)
        })
    }
})

void test("the families come from contract.yaml, and a contract that lists none is itself a finding", () => {
    const page = { "ui/field.md": "Core and Paper Cut.\n" }
    split({ ...page, "grammars/contract.yaml": "grammars: [paper-cut]\n" }, (knowledge) => {
        assert.match(judgeUiFamilies(knowledge)[0]?.detail ?? "", /says "Paper Cut", and/)
    })
    split({ ...page, "grammars/contract.yaml": "base: common\n" }, (knowledge) => {
        assert.deepEqual(judgeUiFamilies(knowledge).map((finding) => finding.subject), ["contexts/grammars/contract.yaml"])
    })
})

void test("the look pages keep the same headings in the same order", () => {
    const drift = (look: string): string[] => {
        let details: string[] = []
        split({ "ui/field.md": "# Field\n", "grammars/offset-pop/look.md": look }, (knowledge) => { details = judgeFamilyLooks(knowledge).map((finding) => finding.detail); })
        return details
    }
    assert.match(drift("## Field\n").join("\n"), /^contexts\/grammars\/offset-pop\/look\.md has no "## Chip and status", which contexts\/grammars\/core\/look\.md:7 has/)
    assert.match(drift(`${LOOK}\n## Card\n`).join("\n"), /^contexts\/grammars\/core\/look\.md has no "## Card", which contexts\/grammars\/offset-pop\/look\.md:9 has/)
    assert.match(drift("## Chip and status\n\n## Field\n").join("\n"), /look\.md:1 has "## Chip and status" where .* has "## Field".*same order/)
    assert.match(drift(`${LOOK}\n## Field\n`).join("\n"), /look\.md:9 has "## Field" where .* has none/)
})

void test("a family without a look page, and a component page linking to a heading no look page has, are findings", () => {
    split({ "grammars/contract.yaml": "grammars: [core, offset-pop, paper-cut]\n", "ui/components/chip.md": "# Chip\n\n[core](../../grammars/core/look.md#chips) [core](../../grammars/core/look.md#chip-and-status)\n" }, (knowledge) => {
        const found = judgeFamilyLooks(knowledge)
        assert.deepEqual(found.map((finding) => finding.subject), ["contexts/grammars/paper-cut/look.md", "contexts/ui/components/chip.md:3"])
        assert.match(found[1]?.detail ?? "", /look\.md#chips.*#field, #chip-and-status/)
    })
})

void test("both findings make the anatomy gate red", () => {
    split({ "ui/field.md": "In Core.\n", "grammars/offset-pop/look.md": "## Field\n", "hfs/rules.yaml": "enforcerKinds: {}\nrules: []\n", "hfs/slots.yaml": "slots: []\n", "code/be/page.md": "Text.\n", "code/fe/page.md": "Text.\n" }, (knowledge) => {
        assert.deepEqual(judgeAnatomy(knowledge).red.map((gap) => gap.code), ["ANATOMY_UI_NAMES_FAMILY", "ANATOMY_FAMILY_LOOK_HEADINGS"])
    })
})

void test("a DNA id is cited only while the contract declares it; a family of ids needs one id under its name", () => {
    split(
        {
            "grammars/contract.yaml": `${CONTRACT}mustKeep:\n  core:\n    - { id: DNA-CORE-ONE, law: "one" }\n`,
            "ui/page.md": "Held by `DNA-CORE-ONE`, `DNA-CORE-*`, `DNA-CORE-GONE` and `DNA-COMMON-*`.\n",
        },
        (knowledge) => {
            assert.deepEqual(judgeDnaIds(knowledge).map((finding) => finding.subject).sort((left, right) => left.localeCompare(right)), ["DNA-COMMON-*", "DNA-CORE-GONE"])
        },
    )
})
