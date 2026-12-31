// proves: FE_TRANSPORT_OWNER
// proves: FE_TRANSPORT_OWNER
// proves: FE_EFFECT_FETCH
// proves: FE_EFFECT_FETCH
import test from "node:test"
import { RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { clientFetchHasSignal } from "./transport.ts"
import { rules as localeRules } from "../i18n/served-locale.ts"
import { at, canonTester, fixtureHfs, WEB_FE_DECLARATION } from "../../fixtures/tester.ts"
import type { Rule } from "../lib/rule.ts"

/** The served-locale rule published under `name`; a missing one fails the spec. */
const localeRule = (name: string): Rule => {
  const found = localeRules[name]
  if (!found) throw new Error(`served-locale publishes no rule ${name}`)
  return found
}

const CLIENT = at("apps/web/src/modules/api/graphql/clients/links/http.ts")
const CHAIN = at("apps/web/src/modules/api/graphql/clients/create-apollo-client.ts")
const LOCALE = at("apps/web/src/modules/api/graphql/clients/links/locale.ts")
const HOOK = at("apps/web/src/hooks/project/useProject.ts")

test(`\`fe-transport-owner\` accepts owned transport shapes and rejects unowned requests, state or locale`, () => {
  const hfs = fixtureHfs(WEB_FE_DECLARATION)
  const tester = canonTester(new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
    settings: { starci: { hfs } },
  }))
  tester.run("client-fetch-has-signal", clientFetchHasSignal, {
    valid: [{ filename: CLIENT, code: "fetch(url, { signal: AbortSignal.timeout(8000) })" }],
    invalid: [{ filename: CLIENT, code: "fetch(url)", errors: [{ messageId: "signal" }] }],
  })
  tester.run("api-client-attaches-the-locale", localeRule("api-client-attaches-the-locale"), {
    valid: [{ filename: CHAIN, code: "export const chain = () => [createAttachLocaleLink({}), createHttpLink({})]" }],
    invalid: [{ filename: CHAIN, code: "export const chain = () => [createHttpLink({})]", errors: [{ messageId: "missing" }] }],
  })
  tester.run("locale-header-belongs-to-the-link", localeRule("locale-header-belongs-to-the-link"), {
    valid: [{ filename: LOCALE, code: 'const headers = { "Accept-Language": locale }' }],
    invalid: [{ filename: HOOK, code: 'const headers = { "Accept-Language": locale }', errors: [{ messageId: "elsewhere" }] }],
  })
})

