// proves: FE_ENV_OWNER
// proves: FE_ENV_OWNER
import test from "node:test"
import { RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { noHardcodedEndpointFallback } from "./env-owner.ts"
import { at, fixtureHfs, WEB_FE_DECLARATION, canonTester } from "../../fixtures/typed/tester.ts"

const CONFIG = at("apps/web/src/modules/config/env.ts")

test(`\`fe-env-owner\` accepts deployment values and rejects endpoint fallbacks`, () => {
  const hfs = fixtureHfs(WEB_FE_DECLARATION)
  const tester = canonTester(new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
    settings: { starci: { hfs } },
  }))
  tester.run("no-hardcoded-endpoint-fallback", noHardcodedEndpointFallback, {
    valid: [{ filename: CONFIG, code: "export const apiUrl = process.env.API_URL" }],
    invalid: [
      { filename: CONFIG, code: 'export const apiUrl = process.env.API_URL ?? "http://localhost:3068"', errors: [{ messageId: "url" }] },
      { filename: CONFIG, code: 'export const host = process.env.DB_HOST || "db"', errors: [{ messageId: "variable" }] },
    ],
  })
})
