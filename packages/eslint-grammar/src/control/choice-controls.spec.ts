/**
 * Twin tests for the one-way-to-choose law (`fe-grouped-choice-control`): no Buttons carrying a selection state as a view switch, and primary tabs hold two to four fixed options.
 *
 *   node --test src/control/choice-controls.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { noButtonViewSwitch, recommended, rules } from "./choice-controls.ts"

const BLOCK = at("apps/web/src/components/blocks/Booking/component.tsx")
const SCRIPT = at("scripts/build.tsx")

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["no-button-view-switch"])
  assert.deepEqual(recommended, {
    "starci-grammar/no-button-view-switch": "error",
  })
})

test("`fe-grouped-choice-control`: Buttons carrying a selection state side by side are a view switch", () => {
  slotTester().run("no-button-view-switch", noButtonViewSwitch, {
    valid: [
      // one toggle on its own is a command with a state
      { filename: BLOCK, code: "export const A = () => <div><Button aria-pressed={on} onPress={t}>Mute</Button><Button onPress={s}>Save</Button></div>" },
      // buttons with no selection state
      { filename: BLOCK, code: "export const A = () => <div><Button onPress={a}>Cancel</Button><Button onPress={b}>Save</Button></div>" },
      { filename: BLOCK, code: "export const A = () => <Tabs label=\"Period\" kind=\"filter\" items={items} />" },
      { filename: SCRIPT, code: "export const A = () => <div><Button isSelected>a</Button><Button>b</Button></div>" },
    ],
    invalid: [
      { filename: BLOCK, code: "export const A = () => <div><Button aria-pressed={p === \"this\"} onPress={a}>This month</Button><Button aria-pressed={p === \"last\"} onPress={b}>Last month</Button></div>", errors: [{ messageId: "switch" }, { messageId: "switch" }] },
      { filename: BLOCK, code: "export const A = () => <div>{periods.map((p) => <Button key={p.id} isSelected={p.id === current} onPress={() => set(p.id)}>{p.label}</Button>)}</div>", errors: [{ messageId: "switch" }] },
    ],
  })
})
