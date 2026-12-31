/**
 * Twin tests for the loading-state laws (`fe-swr-default-array`).
 *
 *   node --test src/ui/skeleton-states.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { rules } from "./skeleton-states.ts"

const tester = plainTester()
const HOOK = at("apps/web/src/hooks/office/useOfficeTeam.ts")
const BLOCK = at("apps/web/src/components/blocks/OfficeMessenger/index.tsx")

const rule = (name: keyof typeof rules) => rules[name]

test("`fe-swr-default-array` no-validating-as-loading: a refresh never drives a loading flag or a status", () => {
  assert.doesNotThrow(() => tester.run("no-validating-as-loading", rule("no-validating-as-loading"), {
    valid: [
      { filename: HOOK, code: "export const useRange = () => { const r = useRead(); return { isLoading: r.isLoading, isRefreshing: r.isValidating } }" },
      { filename: BLOCK, code: "const suffix = range.isValidating ? 'loading' : ''" },
      { filename: BLOCK, code: "const busy = read.isLoading /* isValidating */; const state = { loading: busy }" },
      { filename: BLOCK, code: "const busy = read.isValidating; function draw(busy) { return { loading: busy } }" },
    ],
    invalid: [
      { filename: BLOCK, code: "const busy = read.isValidating; const state = { loading: busy }", errors: [{ messageId: "validating" }] },
      { filename: BLOCK, code: "const { isValidating: busy } = read; const state = { loading: busy }", errors: [{ messageId: "validating" }] },
      { filename: HOOK, code: "export const useRange = () => { const r = useRead(); return { isLoading: r.isLoading || r.isValidating } }", errors: [{ messageId: "validating" }] },
      { filename: HOOK, code: "export const useRange = (r) => { const isLoading = r.isValidating; return isLoading }", errors: [{ messageId: "validating" }] },
      { filename: HOOK, code: "export const useRange = (r) => ({ status: r.isValidating ? 'loading' : 'ready' })", errors: [{ messageId: "validating" }] },
    ],
  }))
})
