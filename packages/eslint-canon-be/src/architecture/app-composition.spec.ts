/**
 * Tests for the app-composition rules (`be-app-options-composition`/`be-app-composition-budget`/`be-composition-untyped`).
 *
 *   node --test src/architecture/app-composition.spec.ts
 *
 * The fixture app `api` (kind api) holds `api.env.ts`, `api.options.ts`, `app.module.ts`, `main.ts` and the groups of `compose/`.
 */
import test from "node:test"
// proves: BE_COMPOSITION_UNTYPED
// proves: BE_APP_ENV_REQUIRED BE_APP_MODULE_LIST_INLINE
// proves: BE_APP_BUSINESS_ROLE
import assert from "node:assert/strict"
import { at, plainTester } from "../../fixtures/tester.ts"
import { appFileBudget, rules } from "./app-composition.ts"

const tester = plainTester()
const OPTIONS = at("apps/api/src/api.options.ts")
const ENV = at("apps/api/src/api.env.ts")
const ROOT = at("apps/api/src/app.module.ts")
const GROUP = at("apps/api/src/compose/platform.ts")
const MAIN = at("apps/api/src/main.ts")
const MODULE = at("src/modules/domain/plan/plan.module.ts")

/** A source of `count` lines. */
const lines = (count: number) => `${Array.from({ length: count }, (_, index) => `export const line${index} = ${index}`).join("\n")}\n`

test("every rule this law declares is exported as a rule", () => {
  assert.doesNotThrow(() => {
      for (const [name, rule] of Object.entries(rules)) {
          if (!rule?.meta || typeof rule.create !== "function") throw new Error(`${name} is not a rule`)
      }
  })
})

test("each composition file stays within the line budget of its app slot", () => {
  assert.doesNotThrow(() => {
      tester.run("app-file-budget", appFileBudget, {
          valid: [
              { filename: ROOT, code: lines(250) },
              { filename: OPTIONS, code: lines(200) },
              { filename: ENV, code: lines(150) },
              { filename: GROUP, code: lines(120) },
              { filename: MAIN, code: lines(80) },
              // a file outside the app slots answers to the file budget of HFS_SIZE_GROWTH only
              { filename: MODULE, code: lines(400) },
          ],
          invalid: [
              { filename: ROOT, code: lines(251), errors: [{ messageId: "over" }] },
              { filename: OPTIONS, code: lines(201), errors: [{ messageId: "over" }] },
              { filename: ENV, code: lines(151), errors: [{ messageId: "over", data: { role: "<app>.env.ts", lines: 151, max: 150, slot: "be.app.api", fix: "Keep typed, fail-fast environment parsing only here; move module composition into `compose/<area>.ts` and business code into its owning module." } }] },
              { filename: GROUP, code: lines(121), errors: [{ messageId: "over" }] },
              { filename: MAIN, code: lines(81), errors: [{ messageId: "over" }] },
          ],
      })
  })
})

/** `count` import lines: single-line imports and, every fourth, one import spread over three lines. */
const imports = (count: number) => {
  const out: string[] = []
  let index = 0
  while (out.length < count) {
    if (count - out.length >= 3 && index % 4 === 3) out.push(`import {`, `    name${index},`, `} from "./module${index}"`)
    else out.push(`import { name${index} } from "./module${index}"`)
    index += 1
  }
  return `${out.join("\n")}\n`
}

test("a slot file budget counts the lines excluding import declarations, multi-line imports included", () => {
  assert.doesNotThrow(() => {
      tester.run("app-file-budget excluding imports", appFileBudget, {
          // 160 lines, 40 of them imports: 120 counted lines, within 150
          valid: [{ filename: ENV, code: `${imports(40)}${lines(120)}` }],
          // 151 counted lines fail whatever the imports above them
          invalid: [{ filename: ENV, code: `${imports(10)}${lines(151)}`, errors: [{ messageId: "over", data: { role: "<app>.env.ts", lines: 151, max: 150, slot: "be.app.api", fix: "Keep typed, fail-fast environment parsing only here; move module composition into `compose/<area>.ts` and business code into its owning module." } }] }],
      })
  })
})
