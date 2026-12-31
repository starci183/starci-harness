/**
 * Twin tests for the loading-state laws (`fe-swr-default-array`).
 *
 *   node --test src/ui/skeleton-states.spec.ts
 */
// proves: FE_SWR_DEFAULT_ARRAY
// proves: FE_FOREIGN_SLOT_STATUS
// proves: FE_VALIDATING_AS_LOADING
// proves: FE_PLACEHOLDER_OBJECT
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

test("`fe-swr-default-array` no-placeholder-object: a placeholder is not the ready data with its lists emptied", () => {
  assert.doesNotThrow(() => tester.run("no-placeholder-object", rule("no-placeholder-object"), {
    valid: [
      { filename: BLOCK, code: "const a = { listPlaceholder: undefined }" },
      { filename: BLOCK, code: "const a = { listPlaceholder: { title: 'x' } }" },
      { filename: BLOCK, code: "const a = { rows: [] }" },
      // The recipe form (contexts/code/fe.md): a lowercase placeholder prop or call argument, and an upper-case constant of same-shape rows.
      { filename: BLOCK, code: "const a = () => <SlotView slot={slot} placeholder={EVENTS_PLACEHOLDER} render={(rows, isLoading) => draw(rows, isLoading)} />" },
      { filename: BLOCK, code: "const EVENTS_PLACEHOLDER = [{ id: 'a', title: ' ' }]; const b = (placeholder) => render(placeholder, true)" },
    ],
    invalid: [
      { filename: BLOCK, code: "const a = { listPlaceholder: { ...panel, conversations: [] } }", errors: [{ messageId: "placeholder" }] },
      { filename: BLOCK, code: "const threadPlaceholder = { ...thread, items: [], typing: '' }", errors: [{ messageId: "placeholder" }] },
    ],
  }))
})
