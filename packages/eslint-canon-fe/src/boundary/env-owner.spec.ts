/**
 * Twin tests for the rules of the environment owner (HFS `fe-env-owner`).
 *
 *   node --test src/boundary/env-owner.spec.ts
 */
// proves: FE_ENV_OWNER
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../fixtures/typed/tester.ts"
import { noHardcodedEndpointFallback, rules } from "./env-owner.ts"

const tester = slotTester()

const CONFIG = at("apps/web/src/modules/config/env.ts")
const BLOCK = at("apps/web/src/components/blocks/Feed/index.tsx")

test("every rule this law declares is a rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule?.meta && rule.create, `${name} is not a rule`)
})

test("contexts/code/fe/error/hard-stop.yaml: no URL literal or address/secret default as a fallback", () => {
  assert.doesNotThrow(() => {
  tester.run("no-hardcoded-endpoint-fallback", noHardcodedEndpointFallback, {
    valid: [
      { filename: CONFIG, code: "export const url = process.env.API_URL" },
      { filename: CONFIG, code: "export const port = process.env.PORT ?? \"3000\"" },
      { filename: CONFIG, code: "export const url = process.env.API_URL ?? \"\"" },
      { filename: BLOCK, code: "const label = props.label ?? \"\"" },
      { filename: BLOCK, code: "const path = props.path || \"/home\"" },
    ],
    invalid: [
      { filename: CONFIG, code: "export const url = process.env.API_URL ?? \"http://localhost:3068\"", errors: [{ messageId: "url" }] },
      { filename: BLOCK, code: "const url = base || \"https://api.example.com\"", errors: [{ messageId: "url" }] },
      { filename: BLOCK, code: "const url = base ?? `http://127.0.0.1:3068`", errors: [{ messageId: "url" }] },
      { filename: BLOCK, code: "const f = (base = \"http://localhost:3068\") => base", errors: [{ messageId: "url" }] },
      { filename: CONFIG, code: "export const key = process.env.SESSION_SECRET ?? \"dev-secret\"", errors: [{ messageId: "variable" }] },
      { filename: CONFIG, code: "export const host = process.env[\"DB_HOST\"] || \"db\"", errors: [{ messageId: "variable" }] },
    ],
  })

  })
})
