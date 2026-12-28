import assert from "node:assert/strict"
import test from "node:test"
import { RuleTester } from "eslint"
import { defineRule } from "./lib/rule.ts"
import { isOutcomeModule } from "./lib/scope.ts"
import { at, canonTester } from "../fixtures/typed/tester.ts"

test("the result vocabulary home follows slot data rather than a remembered slot id", () => {
  // The question is asked from a real rule context whose settings carry a slot view that answers from its own slot data.
  const outcomeHomeOf = (slot: string | null, outcomeHome: boolean): boolean | undefined => {
    let answer: boolean | undefined
    const probe = defineRule({
      meta: { type: "problem", schema: [], messages: {} },
      create(context) {
        answer = isOutcomeModule(context)
        return {}
      },
    })
    const hfs = { slotOf: () => slot, slot: (id: string) => id === slot ? { outcomeHome } : null }
    canonTester(new RuleTester({ settings: { starci: { hfs } } })).run("outcome-home", probe, {
      valid: [{ filename: at("apps/web/src/modules/custom/result.ts"), code: "" }],
      invalid: [],
    })
    return answer
  }

  assert.equal(outcomeHomeOf("fe.custom.result", true), true)
  assert.equal(outcomeHomeOf("fe.transport.outcome", false), false)
  assert.equal(outcomeHomeOf(null, true), false)
})
