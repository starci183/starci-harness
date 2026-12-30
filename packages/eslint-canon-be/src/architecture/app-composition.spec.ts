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
import tsParser from "@typescript-eslint/parser"
import type { RuleTester } from "eslint"
import { appDeclaration } from "../../fixtures/app.ts"
import { at, BE_DECLARATION, ruleTester, TYPED_ROOT, typedTester } from "../../fixtures/typed/tester.ts"
import type { CanonTests } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import type { RuleModule } from "../lib/rule.ts"
import { appEnvRequired, appFileBudget, rules } from "./app-composition.ts"

const tester = typedTester()
const OPTIONS = at("apps/api/src/api.options.ts")
const ENV = at("apps/api/src/api.env.ts")
const ROOT = at("apps/api/src/app.module.ts")
const GROUP = at("apps/api/src/compose/platform.ts")
const MAIN = at("apps/api/src/main.ts")
const MODULE = at("src/modules/domain/plan/plan.module.ts")

/** Env-role cases replace an imported file; each case must start from the on-disk fixture graph. */
const isolated = <Case extends RuleTester.ValidTestCase>(fixture: Case): Case => ({ ...fixture, before: () => tsParser.clearCaches() })
const isolatedCases = (cases: { readonly valid: readonly RuleTester.ValidTestCase[]; readonly invalid: readonly RuleTester.InvalidTestCase[] }): CanonTests =>
    ({ valid: cases.valid.map(isolated), invalid: cases.invalid.map(isolated) })

/** A source of `count` lines. */
const lines = (count: number) => `${Array.from({ length: count }, (_, index) => `export const line${index} = ${index}`).join("\n")}\n`

test("every rule this law declares is exported as a rule", () => {
  assert.doesNotThrow(() => {
      for (const [name, rule] of Object.entries(rules)) {
          if (!rule?.meta || typeof rule.create !== "function") throw new Error(`${name} is not a rule`)
      }
  })
})

test("composition findings carry machine-code prefixes for the HFS lint runner", () => {
    const expected: ReadonlyArray<readonly [RuleModule, Readonly<Record<string, string>>]> = [
        [appEnvRequired, { inline: "BE_APP_ENV_REQUIRED", delegate: "BE_APP_ENV_REQUIRED" }],
    ]
    for (const [rule, codes] of expected) {
        for (const [message, code] of Object.entries(codes)) assert.ok(rule.meta.messages[message]?.startsWith(`[${code}] `))
    }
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

test(`\`be-app-env-required\` requires typed env delegation`, () => {
    assert.doesNotThrow(() => {
        const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
        const typed = ruleTester({ root: TYPED_ROOT, hfs })
        const envImport = 'import { EnvSource } from "@modules/platform/config"\n'
        const mainImport = envImport + 'import { readApiEnv } from "./api.env"\n'
        const read = 'const env = EnvSource.fromProcess()\nconst options = readApiEnv(env)'
        typed.run("app-env-required", appEnvRequired, isolatedCases({
            valid: [
                { filename: MAIN, code: mainImport + read },
                { filename: MAIN, code: envImport + 'import { readApiEnv as read } from "./api.env"\nconst source = EnvSource.fromProcess()\nconst alias = source\nconst options = read(alias)' },
                { filename: MODULE, code: 'export const value = 1' },
            ],
            invalid: [
                { filename: MAIN, code: mainImport + 'const env = EnvSource.fromProcess()\nconst port = env.int("PORT")', errors: [{ messageId: "inline" }] },
                { filename: MAIN, code: mainImport + read + '\nconst port = env["int"]("PORT")', errors: [{ messageId: "inline" }] },
                { filename: MAIN, code: mainImport + read + '\nconst reader = env.int\nconst port = reader("PORT")', errors: [{ messageId: "inline" }] },
                { filename: MAIN, code: mainImport + 'import { parsePlatformConfig } from "@modules/platform/config/platform.config"\nconst env = EnvSource.fromProcess()\nconst options = parsePlatformConfig(env)', errors: [{ messageId: "inline" }] },
                { filename: MAIN, code: mainImport + read + '\nconst again = EnvSource.fromProcess()', errors: [{ messageId: "inline" }] },
                { filename: MAIN, code: mainImport + read + '\nreadApiEnv(env)', errors: [{ messageId: "inline" }] },
                { filename: MAIN, code: mainImport + read + '\nconst port = process.env.PORT', errors: [{ messageId: "inline" }] },
                { filename: MAIN, code: envImport + 'const env = EnvSource.fromProcess()', errors: [{ messageId: "delegate" }] },
            ],
        }))
    })
  })
