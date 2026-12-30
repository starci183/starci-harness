/**
 * Twin tests for `no-shared-mutable-state` (`be-module-shape`).
 *
 *   node --test src/architecture/shared-state.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { noSharedMutableState, rules } from "./shared-state.ts"

const tester = typedTester()
const SERVICE = at("src/modules/domain/order/order.service.ts")
const SPEC = at("src/modules/domain/order/order.service.spec.ts")

test("the law publishes no-shared-mutable-state", () => {
    assert.deepEqual(Object.keys(rules), ["no-shared-mutable-state"])
})

test("`be-module-shape`: a class keeps no process-wide mutable state in its static members", () => {
    assert.doesNotThrow(() => { tester.run("no-shared-mutable-state", noSharedMutableState, {
        valid: [
            { filename: SERVICE, code: "export class A { static readonly LIMIT = 5\n static readonly NAMES = ['a'] as const\n static of(x: number): A { return new A(x) }\n constructor(readonly x: number) {} }" },
            // an instance field and an instance write are per instance
            { filename: SERVICE, code: "export class A { target = 1\n set(v: number): void { this.target = v }\n bump(): void { this.target++ } }" },
            // a static method that writes no state, and a write to a local object
            { filename: SERVICE, code: "export class A { static make(): { n: number } { const o = { n: 0 }\n o.n = 1\n return o } }" },
            // a function that rebinds this inside a static method writes its own this
            { filename: SERVICE, code: "export class A { static make(): void { function f(this: { n: number }): void { this.n = 1 }\n f.call({ n: 0 }) } }" },
            // an assignment to an imported or foreign name is not judged here
            { filename: SERVICE, code: "import { Other } from './other.ts'\nexport const run = (): void => { Other.field = 1 }" },
            // a spec may build what it likes
            { filename: SPEC, code: "class A { static target = 1 }\nA.target = 2" },
        ],
        invalid: [
            { filename: SERVICE, code: "export class A { private static target: number | null = null }", errors: [{ messageId: "field" }] },
            { filename: SERVICE, code: "export class A { static count = 0 }", errors: [{ messageId: "field" }] },
            { filename: SERVICE, code: "export class A { static target: number | null = null\n static attach(v: number): void { A.target = v } }", errors: [{ messageId: "field" }, { messageId: "write" }] },
            { filename: SERVICE, code: "export class A { static readonly slot = { n: 0 }\n static attach(v: number): void { this.slot = { n: v } } }", errors: [{ messageId: "write" }] },
            { filename: SERVICE, code: "export class A { static readonly n = 0\n bump(): void { A.n++ } }", errors: [{ messageId: "write" }] },
            { filename: SERVICE, code: "export class A { static readonly n: { v: number } = { v: 0 }\n set(): void { this.constructor.n = { v: 1 } } }", errors: [{ messageId: "write" }] },
            { filename: SERVICE, code: "export class A { static readonly n = 0\n static { this.n = 1 } }", errors: [{ messageId: "write" }] },
            { filename: SERVICE, code: "class A { static readonly n = 0 }\nconst reset = (): void => { A.n = 0 }\nexport { A, reset }", errors: [{ messageId: "write" }] },
        ],
    }) })
})
