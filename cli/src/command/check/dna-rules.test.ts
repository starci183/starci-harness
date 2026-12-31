// The DNA gate's contract reader and its judge, run on the contract this harness ships and on fixtures; no browser is started.
// Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import ts from "typescript"
import { judgePart, loadDnaContract, thresholdValue } from "./dna-rules.js"
import type { DnaPart } from "./dna-rules.js"

const part = (partial: Partial<DnaPart> & Pick<DnaPart, "op" | "measured" | "expected">): DnaPart => ({ metric: "m", pattern: false, tolerance: 0.5, ...partial })

/** A contract folder with one law of the given name. */
const lawTree = (t: { after: (fn: () => void) => void }, measure: string, name = "DNA-COMMON-INTERACTION"): string => {
    const folder = mkdtempSync(join(tmpdir(), "starci-dna-law-"))
    t.after(() => { rmSync(folder, { recursive: true, force: true }) })
    mkdirSync(join(folder, "law"), { recursive: true })
    mkdirSync(join(folder, "role"), { recursive: true })
    writeFileSync(join(folder, "thresholds.yaml"), "ask: Which number?\ndata: {}\n")
    writeFileSync(join(folder, "role", "button.yaml"), "ask: What is a button?\ndata: { title: Button, renderers: [Button] }\n")
    writeFileSync(join(folder, "law", `${name}.yaml`), `ask: What does a press keep?\nanswer: Its width.\ndata:\n  role: button\n  measure: ${measure}\n`)
    return folder
}

void test("the shipped contract loads: every group, every kind, every value form", (t) => {
    const contract = loadDnaContract()
    assert.deepEqual(contract.grammars, ["core", "offset-pop"])
    assert.ok(contract.entries.length >= 60)
    const kinds = new Set(contract.entries.flatMap((entry) => entry.variants.map((variant) => variant.kind)))
    for (const kind of ["style", "attr", "relation", "uniform", "count", "a11y", "tokens", "interaction", "source"]) assert.ok(kinds.has(kind as never), `no entry of kind ${kind}`)
    for (const [kind, measure] of [
        ["box", "{ kind: box, select: button, metric: height, op: '=', value: '40px' }"],
        ["seams", "{ kind: seams, select: ul, op: '=', value: 1 }"],
        ["text", "{ kind: text, select: span, op: set }"],
    ] as const) {
        const file = lawTree(t, measure)
        assert.equal(loadDnaContract(file).entries[0]?.variants[0]?.kind, kind)
    }
    const common = contract.entries.find((entry) => entry.id === "DNA-COMMON-ONE-ACCENT-FILL")
    assert.deepEqual(common?.families, ["core", "offset-pop"])
    assert.deepEqual(contract.entries.find((entry) => entry.id.startsWith("DNA-OFFSET-POP-"))?.families, ["offset-pop"])
})

void test("a threshold is read from thresholds.yaml by key, as a floor or a ceiling", () => {
    const contract = loadDnaContract()
    // the coarse-pointer hit-area law: no entry may assert it
    assert.equal(contract.entries.find((entry) => entry.id === "DNA-COMMON-TARGET-COARSE"), undefined)
    const accent = contract.entries.find((entry) => entry.id === "DNA-COMMON-ONE-ACCENT-FILL")?.variants[0]
    assert.equal(accent?.value, 1)
    assert.equal(thresholdValue({ contrast: { text: { min: 4.5 } } }, "contrast.text", ">="), 4.5)
    assert.throws(() => thresholdValue({}, "missing.key", ">="))
})

void test("a contract list of token names becomes the metrics of a tokens law", () => {
    const tokens = loadDnaContract().entries.find((entry) => entry.id === "DNA-COMMON-TOKENS-BOUND")?.variants[0]
    assert.ok((tokens?.metrics.length ?? 0) > 20)
    assert.ok(tokens?.metrics.every((name) => name.startsWith("--")))
})

void test("the public interaction then is loaded as after without a thenable key", (t) => {
    const file = lawTree(t, "{ kind: interaction, select: button, act: [click], then: { metric: [width, height, name], op: '=', value: { before: true } } }")
    const pending = loadDnaContract(file).entries[0]?.variants[0]
    assert.ok(pending)
    assert.ok(pending.after)
    assert.deepEqual(pending.after.metrics, ["width", "height", "name"])
    assert.deepEqual(pending.after.value, { before: true })
    assert.equal(Object.hasOwn(pending, "then"), false)
})

void test("an interaction refuses the internal after name in a public contract", (t) => {
    const postcondition = "{ metric: width, op: '=', value: 40 }"
    for (const extra of [`after: ${postcondition}`, `then: ${postcondition}, after: ${postcondition}`]) {
        const file = lawTree(t, `{ kind: interaction, select: button, act: [click], ${extra} }`)
        assert.throws(() => loadDnaContract(file), (error: unknown) => error instanceof Error && /unrecognized.*after/i.test(error.message))
    }
})

void test("with no family named, the laws bind the families that have a page in contexts/grammar", () => {
    const contract = loadDnaContract()
    assert.deepEqual(contract.grammars, ["core", "offset-pop"])
    assert.deepEqual(contract.entries.filter((entry) => entry.families.length === 0), [])
})

void test("the name of a law says whom it binds: every grammar, or one that is there", (t) => {
    const measure = "{ kind: text, select: span, op: set }"
    assert.deepEqual(loadDnaContract(lawTree(t, measure, "DNA-CORE-TEXT"), ["core"]).entries[0]?.families, ["core"])
    assert.throws(() => loadDnaContract(lawTree(t, measure, "DNA-GHOST-TEXT"), ["core"]), /DNA-GHOST-TEXT\.yaml: its name starts with neither/)
})

void test("a law that names a role the contract has no file for is refused", (t) => {
    const folder = lawTree(t, "{ kind: text, select: span, op: set }")
    rmSync(join(folder, "role", "button.yaml"))
    assert.throws(() => loadDnaContract(folder), /names the role button/)
})

void test("a broken law, or a folder without a contract, is refused with its file", (t) => {
    assert.throws(() => loadDnaContract(lawTree(t, "[not, a, measure]")), /DNA-COMMON-INTERACTION\.yaml/)
    const empty = mkdtempSync(join(tmpdir(), "starci-dna-empty-"))
    t.after(() => { rmSync(empty, { recursive: true, force: true }) })
    assert.throws(() => loadDnaContract(empty), /law does not exist/)
})

void test("judgePart compares numbers with their unit, text blank-normalised, and set, matches and alternatives", () => {
    assert.ok(judgePart(part({ op: "=", measured: [40], expected: [["40px"]] })).ok)
    assert.ok(!judgePart(part({ op: "=", measured: [39], expected: [["40px"]] })).ok)
    assert.ok(judgePart(part({ op: ">=", measured: [44], expected: [[44]] })).ok)
    assert.ok(judgePart(part({ op: "<", measured: [31.9], expected: [[32]] })).ok)
    assert.ok(judgePart(part({ op: "=", measured: [" a   b "], expected: [["a b"]] })).ok)
    assert.ok(judgePart(part({ op: "=", measured: [3], expected: [[2], [3]] })).ok)
    assert.ok(judgePart(part({ op: "set", measured: ["x"], expected: [] })).ok)
    assert.ok(!judgePart(part({ op: "set", measured: [""], expected: [] })).ok)
    assert.ok(judgePart(part({ op: "matches", measured: ["••••••••ab"], expected: [["^•{8}.{0,4}$"]], pattern: true })).ok)
    assert.ok(judgePart(part({ op: "matches", measured: ["Name is required"], expected: [["is required"]] })).ok)
    assert.ok(!judgePart(part({ op: "=", measured: [], expected: [[1]] })).ok, "nothing measured is never a pass")
})

void test("judgePart is one self-contained function, because the page runs its source", (t) => {
    const folder = mkdtempSync(join(tmpdir(), "starci-dna-standalone-"))
    t.after(() => { rmSync(folder, { recursive: true, force: true }) })
    const file = join(folder, "judge.mjs")
    // Check the serialized function with no module bindings or ambient Node globals, without executing source text.
    writeFileSync(file, judgePart.toString())
    const program = ts.createProgram([file], { allowJs: true, checkJs: true, noEmit: true, target: ts.ScriptTarget.ES2024, types: [], skipLibCheck: true })
    assert.deepEqual(ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")), [])
    assert.deepEqual(judgePart(part({ op: ">=", measured: [44], expected: [[44]] })), { ok: true, want: ">= 44" })
    assert.deepEqual(judgePart(part({ op: "=", measured: ["a"], expected: [["b"]] })), { ok: false, want: '= "b"' })
})

void test("the phone laws name their widths: static, judged at 320, 360 and 390, and default laws keep widths null", (t) => {
    const contract = loadDnaContract()
    const file = lawTree(t, "{ kind: box, select: button, context: { widths: [320, 360, 390] }, metric: height, op: '>=', value: '40px' }")
    const entry = loadDnaContract(file).entries[0]
    assert.ok(entry !== undefined)
    assert.ok(entry.variants.length > 0 && entry.variants.every((variant) => variant.context.widths?.join(",") === "320,360,390"))
    assert.ok(entry.variants.every((variant) => variant.context.pointer === null && variant.context.viewport === null && variant.context.state === null))
    assert.ok(entry.variants.every((variant) => variant.op === ">=" && variant.value === "40px"))
    assert.equal(contract.entries.find((candidate) => candidate.id === "DNA-COMMON-ONE-ACCENT-FILL")?.variants[0]?.context.widths, null)
})
