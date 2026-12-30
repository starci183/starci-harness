/**
 * Twin tests for `empty-options-type` (`be-module-shape`).
 *
 *   node --test src/architecture/empty-options.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { emptyOptionsType, rules } from "./empty-options.ts"

const tester = typedTester()
const OPTIONS = at("src/modules/platform/liveness/liveness.options.ts")
const SERVICE = at("src/modules/platform/liveness/liveness.service.ts")
const IMPORT = 'import type { EmptyOptions } from "@starci/common"'

test("the law publishes empty-options-type", () => {
    assert.deepEqual(Object.keys(rules), ["empty-options-type"])
})

test("`be-module-shape`: an options type with no options is EmptyOptions of @starci/common", () => {
    assert.doesNotThrow(() => { tester.run("empty-options-type", emptyOptionsType, {
        valid: [
            { filename: OPTIONS, code: `${IMPORT}\nexport type LivenessOptions = EmptyOptions` },
            { filename: OPTIONS, code: "export interface LivenessOptions { readonly path: string }" },
            { filename: OPTIONS, code: "export type LivenessOptions = Record<string, string>" },
            { filename: OPTIONS, code: "export type LivenessOptions = Record<never, string>" },
            { filename: OPTIONS, code: "interface Local {}\nexport type LivenessOptions = Local" },
            { filename: OPTIONS, code: "export interface LivenessOptions extends Base {}\ninterface Base { readonly path: string }" },
            // not an options file
            { filename: SERVICE, code: "export type LivenessOptions = Record<string, never>" },
        ],
        invalid: [
            {
                filename: OPTIONS,
                code: "export type LivenessOptions = Record<string, never>\n",
                errors: [{ messageId: "record" }],
                output: `${IMPORT}\n\nexport type LivenessOptions = EmptyOptions\n`,
            },
            {
                filename: OPTIONS,
                code: "export type LivenessOptions = Record<never, never>\n",
                errors: [{ messageId: "record" }],
                output: `${IMPORT}\n\nexport type LivenessOptions = EmptyOptions\n`,
            },
            {
                filename: OPTIONS,
                code: "export interface LivenessOptions {}\n",
                errors: [{ messageId: "iface" }],
                output: `${IMPORT}\n\nexport type LivenessOptions = EmptyOptions\n`,
            },
            {
                // the import goes after the last import
                filename: OPTIONS,
                code: 'import type { Port } from "./port.ts"\nexport type LivenessOptions = Record<never, never>\n',
                errors: [{ messageId: "record" }],
                output: `import type { Port } from "./port.ts"\n${IMPORT}\nexport type LivenessOptions = EmptyOptions\n`,
            },
            {
                // the import is already there
                filename: OPTIONS,
                code: `${IMPORT}\nexport type LivenessOptions = Record<string, never>\n`,
                errors: [{ messageId: "record" }],
                output: `${IMPORT}\nexport type LivenessOptions = EmptyOptions\n`,
            },
            {
                // EmptyOptions names something else here: reported, never fixed
                filename: OPTIONS,
                code: "type EmptyOptions = { a: 1 }\nexport type LivenessOptions = Record<string, never>\n",
                errors: [{ messageId: "record" }],
                output: null,
            },
            {
                // a generic declaration is not a plain one: reported, never fixed
                filename: OPTIONS,
                code: "export type LivenessOptions<T> = Record<string, never>\n",
                errors: [{ messageId: "record" }],
                output: null,
            },
            {
                filename: OPTIONS,
                code: "export interface LivenessOptions<T> {}\n",
                errors: [{ messageId: "iface" }],
                output: null,
            },
        ],
    }) })
})
