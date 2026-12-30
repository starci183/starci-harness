/**
 * Twin tests for imports first (`imports-first`): every import of a module comes before its other statements, and the fix only moves imports up.
 *
 *   node --test src/code/imports-first.spec.ts
 */
// proves: HFS_IMPORTS_FIRST
import assert from "node:assert/strict"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { RuleTester } from "eslint"
import { canonTester } from "../../fixtures/typed/tester.ts"
import { why } from "../lib/why.ts"
import { importsFirst, recommended } from "./imports-first.ts"

const tester = canonTester(new RuleTester({ languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } } }))

test("`imports-first`: the rule carries its finding code and is published at error", () => {
  assert.equal(why["imports-first"].code, "HFS_IMPORTS_FIRST")
  assert.deepEqual(recommended, { "starci-fe/imports-first": "error" })
})

test("`imports-first`: imports first, then code; a const above an import is reported and the import moves up", () => {
  assert.doesNotThrow(() =>
    tester.run("imports-first", importsFirst, {
      valid: [
        { code: '"use client"\nimport { a } from "./a"\nimport type { B } from "./b"\nexport const c: B = a' },
        { code: 'import "./global.css"\nimport { a } from "./a"\nexport const Page = () => <main>{a}</main>' },
        { code: "export const only = 1" },
        { code: 'import { a } from "./a"\nexport const load = async () => import("./lazy")\nexport { a }' },
      ],
      invalid: [
        {
          code: 'const testClock = new SystemClockService()\nimport { SystemClockService } from "./clock"\nexport { testClock }\n',
          output: 'import { SystemClockService } from "./clock"\n\nconst testClock = new SystemClockService()\nexport { testClock }\n',
          errors: [{ messageId: "first", data: { line: "1" } }],
        },
        {
          code: '"use client"\nimport { a } from "./a"\n\n/** The page. */\nexport const Page = () => <main>{a}</main>\nimport { b } from "./b"\nexport const c = b\n',
          output: '"use client"\nimport { a } from "./a"\nimport { b } from "./b"\n\n/** The page. */\nexport const Page = () => <main>{a}</main>\nexport const c = b\n',
          errors: [{ messageId: "first", data: { line: "5" } }],
        },
        {
          code: 'type Id = string\nimport { a } from "./a"\nexport const id: Id = a\n',
          output: 'import { a } from "./a"\n\ntype Id = string\nexport const id: Id = a\n',
          errors: [{ messageId: "first", data: { line: "1" } }],
        },
        {
          code: 'const a = 1\nimport { b } from "./b"\nconst c = 2\nimport { d } from "./d"\nexport { a, b, c, d }\n',
          output: 'import { b } from "./b"\nimport { d } from "./d"\n\nconst a = 1\nconst c = 2\nexport { a, b, c, d }\n',
          errors: [{ messageId: "first", data: { line: "1" } }, { messageId: "first", data: { line: "1" } }],
        },
      ],
    }),
  )
})
