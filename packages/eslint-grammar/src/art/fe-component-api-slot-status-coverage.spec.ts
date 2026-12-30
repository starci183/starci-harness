/** Proofs for StarCi's closed slot-status recipe. */
// proves: FE_COMPONENT_API
import assert from "node:assert/strict"
import test from "node:test"
import { typedTester, at } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { rules as drawing } from "./drawing.ts"

const BLOCK = at("apps/web/src/components/blocks/sales/HandoffBlock/component.tsx")
test(`\`fe-component-api\` uses the family slot-status recipe`, () => {
  const tester = typedTester()
  const rule = drawing["slot-status-through-slotview"]
  assert.ok(rule)
  tester.run("slot-status-through-slotview", rule, {
    valid: [{filename: BLOCK, code: 'export const X = (props: P) => <SlotView slot={props.props.order}>{(o) => <p>{o.code}</p>}</SlotView>'}],
    invalid: [{filename: BLOCK, code: 'export const X = (props: P) => (props.props.isLoading ? <Spinner /> : <p />)', errors: [{messageId: "branch"}]}],
  })
})
