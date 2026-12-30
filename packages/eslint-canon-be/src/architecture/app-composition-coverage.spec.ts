// proves: BE_APP_OPTIONS_COMPOSITION
// proves: BE_APP_COMPOSITION_BUDGET
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { appFileBudget } from "./app-composition.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { at, BE_DECLARATION, TYPED_ROOT } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"

const env = at("apps/api/src/api.env.ts")
const options = at("apps/api/src/api.options.ts")
const group = at("apps/api/src/compose/platform.ts")
const root = at("apps/api/src/app.module.ts")
const main = at("apps/api/src/main.ts")
const sourceLines = (count: number) => Array.from({ length: count }, () => "export {};").join("\n") + "\n"

const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
  const tester = canonRuleTester({
      languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
      settings: { starci: { hfs } },
  })

  test(`\`be-app-composition-budget\` accepts exact budgets and rejects one extra line for each app role`, () => {
      tester.run("app-file-budget", appFileBudget, {
          valid: [
              { filename: main, code: sourceLines(80) },
              { filename: env, code: sourceLines(150) },
              { filename: options, code: sourceLines(200) },
              { filename: group, code: sourceLines(120) },
              { filename: root, code: sourceLines(250) },
          ],
          invalid: [
              { filename: main, code: sourceLines(81), errors: [{ messageId: "over" }] },
              { filename: env, code: sourceLines(151), errors: [{ messageId: "over" }] },
              { filename: options, code: sourceLines(201), errors: [{ messageId: "over" }] },
              { filename: group, code: sourceLines(121), errors: [{ messageId: "over" }] },
              { filename: root, code: sourceLines(251), errors: [{ messageId: "over" }] },
          ],
      })
  })
