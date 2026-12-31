/** `names.ts`: what a written name stands for, told from one file. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import type { TSESTree } from "@typescript-eslint/utils"
import { at, plainTester } from "../../fixtures/plain-tester.ts"
import { calledFunction, decoratorsOf, isGlobalName, originOf, typesOf, type Origin } from "./names.ts"
import type { Context, Node, RuleModule } from "./rule.ts"

/** Ask about the one argument of `ask(...)` in a file. */
const asked = <T>(code: string, question: (context: Context, node: Node) => T): T => {
    const answers: T[] = []
    const probe: RuleModule = {
        meta: { type: "problem", schema: [], messages: {} },
        create: (context) => ({
            CallExpression(node: TSESTree.CallExpression) {
                const [argument] = node.arguments
                if (node.callee.type === "Identifier" && node.callee.name === "ask" && argument !== undefined) answers.push(question(context, argument))
            },
        }),
    }
    plainTester().run("probe", probe, { valid: [{ filename: at("src/a.ts"), code }], invalid: [] })
    const [answer] = answers
    assert.ok(answers.length === 1, code)
    return answer as T
}

const said = (origin: Origin | null): string => (origin === null ? "-" : origin.kind === "import" ? `${origin.from ?? ""}#${origin.name}` : `${origin.kind}:${origin.name}`)

test("originOf: what a name is", () => {
    const cases: readonly (readonly [string, string])[] = [
        ['import { A as B } from "m"; ask(B)', "m#A"],
        ['import B from "m"; ask(B)', "m#default"],
        ['import * as ns from "m"; ask(ns.A)', "m#A"],
        ['import * as ns from "m"; ask(ns["A"])', "m#A"],
        ['import * as ns from "m"; const { A: b } = ns; ask(b)', "m#A"],
        ['import { A } from "m"; const b = A; const c = b; ask(c)', "m#A"],
        ['import { A } from "m"; let b = A; ask(b)', "local:b"],
        ['import { A } from "m"; { const A = 1; ask(A) }', "local:A"],
        ['import { A } from "m"; ask(A.b)', "-"],
        ["ask(fetch)", "global:fetch"],
        ["class A {} ask(A)", "local:A"],
        ["ask(1)", "-"],
    ]
    for (const [code, expected] of cases) assert.equal(said(asked(code, originOf)), expected, code)
})

test("typesOf: what a value is written with", () => {
    const head = 'import { M, N } from "m";'
    const cases: readonly (readonly [string, readonly string[]])[] = [
        ["const f = (a: M) => ask(a)", ["m#M"]],
        ["const f = (a: M | null) => ask(a!)", ["m#M"]],
        ["const f = (a: Readonly<M>) => ask(a)", ["m#M"]],
        ["const f = async (a: Promise<M>) => ask(await a)", ["m#M"]],
        ["const f = (a: M = new N()) => ask(a)", ["m#M"]],
        ["const f = ({ a: b }: { a: M }) => ask(b)", ["m#M"]],
        ["type T = M; const f = (a: T) => ask(a)", ["local:T", "m#M"]],
        ["interface T { a: { b: M } } const f = (t: T) => ask(t.a.b)", ["m#M"]],
        ["interface T { a: M } const f = (t: T) => { const { a } = t; ask(a) }", ["m#M"]],
        ["const a = new M(); const b = a; ask(b)", ["m#M"]],
        ["const make = (): M => null; ask(make())", ["m#M"]],
        ["ask(x as M)", ["m#M"]],
        ["const a = (new M()) as const; ask(a)", ["m#M"]],
        ["class C { constructor(private readonly m: M) {} f() { ask(this.m) } }", ["m#M"]],
        ["class C { constructor(private readonly m: M) {} f() { const { m } = this; ask(m) } }", ["m#M"]],
        ["class C { m = new M(); f() { return () => ask(this.m) } }", ["m#M"]],
        ["class C { get m(): M { return null } f() { ask(this.m) } }", ["m#M"]],
        ["class C { m(): M { return null } f() { ask(this.m()) } }", ["m#M"]],
        ["class D { m: M } class C { constructor(private readonly d: D) {} f() { ask(this.d.m) } }", ["m#M"]],
        ['const f = (a: import("m").M) => ask(a)', ["m#M"]],
        // not known: nobody writes the type here
        ["class C extends M { f() { ask(this.m) } }", []],
        ["const a = N(); ask(a)", []],
        ["N((a) => ask(a))", []],
        ["class C { m: M; f() { function g() { ask(this.m) } } }", []],
    ]
    for (const [code, expected] of cases) assert.deepEqual(asked(head + code, typesOf).map(said), expected, code)
})

test("decoratorsOf: how a value enters its class", () => {
    const head = 'import { InjectA } from "m";'
    const of = (code: string): readonly string[] => asked(head + code, decoratorsOf).map(({ origin, args }) => `${said(origin)}(${args.length})`)
    assert.deepEqual(of('class C { constructor(@InjectA("x") private readonly a: A) {} f() { ask(this.a) } }'), ["m#InjectA(1)"])
    assert.deepEqual(of("class C { constructor(@InjectA() a: A) { ask(a) } }"), ["m#InjectA(0)"])
    assert.deepEqual(of("class C { @InjectA a: A; f() { const b = this.a; ask(b) } }"), ["m#InjectA(0)"])
    assert.deepEqual(of("class C { constructor(private readonly a: A) {} f() { ask(this.a) } }"), [])
})

test("isGlobalName and calledFunction", () => {
    assert.equal(asked("ask(fetch)", (context, node) => isGlobalName(context, node, "fetch")), true)
    assert.equal(asked('ask(globalThis["fetch"])', (context, node) => isGlobalName(context, node, "fetch")), true)
    assert.equal(asked('import { fetch } from "m"; ask(fetch)', (context, node) => isGlobalName(context, node, "fetch")), false)
    const called = (code: string): string | null => asked(code, (context, node) => (node.type === "CallExpression" ? calledFunction(context, node)?.type ?? null : null))
    assert.equal(called("const f = () => 1; ask(f())"), "ArrowFunctionExpression")
    assert.equal(called("class C { f() {} g() { ask(this.f()) } }"), "FunctionExpression")
    assert.equal(called('import { f } from "m"; ask(f())'), null)
})

test("the copy in @starci/eslint-grammar holds the same text", () => {
    const flat = (url: URL): string => readFileSync(url, "utf8").replace(/\r\n/gu, "\n").replace(/^ +/gmu, "")
    assert.equal(flat(new URL("../../../eslint-grammar/src/shared/names.ts", import.meta.url)), flat(new URL("./names.ts", import.meta.url)))
})
