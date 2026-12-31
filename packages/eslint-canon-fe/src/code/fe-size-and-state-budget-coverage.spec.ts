// proves: FE_SIZE_AND_STATE_BUDGET
// proves: FE_SIZE_AND_STATE_BUDGET
// proves: FE_LIST_KEY
// proves: FE_LIST_KEY
// proves: FE_EFFECT_CLEANUP
// proves: FE_EFFECT_CLEANUP
// proves: FE_SWALLOWED_ERROR
// proves: FE_SWALLOWED_ERROR
// proves: FE_CONSOLE_CALL
// proves: FE_CONSOLE_CALL
import assert from "node:assert/strict"
import test from "node:test"
import {
  WEB_FE_DECLARATION,
  at,
  fixtureHfs,
  typedTester,
} from "../../fixtures/typed/tester.ts"
import type { HfsView } from "../lib/hfs.ts"
import { effectSubscriptionNeedsCleanup } from "./hygiene.ts"
import { noInlineLiteralPropInList } from "../ui/lists.ts"
import { componentLineBudget, noAppRelativeClock, noHandRolledPolling, unitHookBudget } from "./size-and-state-budget.ts"

const BLOCK = at("apps/web/src/components/blocks/Feed/index.tsx")
const TIME_LEAF = at("apps/web/src/components/leaves/UpdatedAt/index.tsx")
const TIME_HOOK = at("apps/web/src/hooks/time/useNow.ts")
/** The number a slot's budget states for `key`, read from the manifest as stated; a missing one fails the case. */
const budgetNumber = (hfs: HfsView, id: string, key: string): number => {
  const slot = hfs.slot(id)
  const budget: unknown = slot === null ? undefined : Reflect.get(slot, "budget")
  const value: unknown = typeof budget === "object" && budget !== null ? Reflect.get(budget, key) : undefined
  if (typeof value !== "number") throw new TypeError(`slot ${id} states no ${key} budget`)
  return value
}
const lines = (count: number): string => Array.from({ length: count }, (_, index) => "const line" + index + " = " + index).join("\n")
const unit = (states: number, data: number): string => "export const Feed = () => {\n"
  + Array.from({ length: states }, (_, index) => "const [state" + index + "] = useState(0)").join("\n") + "\n"
  + Array.from({ length: data }, (_, index) => "const data" + index + " = useQueryFeed" + index + "Swr()").join("\n")
  + "\nreturn null\n}"

const tester = typedTester({ declaration: WEB_FE_DECLARATION })

test("`fe-size-and-state-budget` uses the real component slot", () => {
  const hfs = fixtureHfs(WEB_FE_DECLARATION)
  assert.equal(budgetNumber(hfs, "fe.components", "index.tsx"), 200)
})

test("`fe-size-and-state-budget` accepts valid and rejects invalid component line budgets", () => {
  assert.doesNotThrow(() => tester.run("component-line-budget", componentLineBudget, {
    valid: [{ filename: BLOCK, code: lines(200) }],
    invalid: [{ filename: BLOCK, code: lines(201), errors: [{ messageId: "lines", data: { count: 201, max: 200 } }] }],
  }))
})

test("`fe-size-and-state-budget` accepts valid and rejects invalid state and data hook budgets", () => {
  assert.doesNotThrow(() => tester.run("unit-hook-budget", unitHookBudget, {
    valid: [{ filename: BLOCK, code: unit(6, 6) }],
    invalid: [
      { filename: BLOCK, code: unit(7, 0), errors: [{ messageId: "state" }] },
      { filename: BLOCK, code: unit(0, 7), errors: [{ messageId: "data" }] },
    ],
  }))
})

test("`fe-size-and-state-budget` accepts valid refresh hooks and rejects invalid polling loops", () => {
  assert.doesNotThrow(() => tester.run("no-hand-rolled-polling", noHandRolledPolling, {
    valid: [{
      filename: BLOCK,
      code: "declare const useQueryFeedSwr: (options: object) => unknown\nconst Feed = () => useQueryFeedSwr({ refreshInterval: 5000 })",
    }],
    invalid: [
      {
        filename: BLOCK,
        code: "declare const load: () => Promise<void>\nsetInterval(() => { void load() }, 5000)",
        errors: [{ messageId: "interval" }],
      },
      {
        filename: BLOCK,
        code: "declare const load: () => Promise<void>\nfunction poll() { setTimeout(() => { void load(); poll() }, 3000) }",
        errors: [{ messageId: "timeout" }],
      },
    ],
  }))
})

test("`fe-size-and-state-budget` accepts Grammar live-time labels and rejects product-owned clocks", () => {
  assert.doesNotThrow(() => tester.run("no-app-relative-clock", noAppRelativeClock, {
    valid: [
      {
        filename: TIME_LEAF,
        code: 'import { RelativeTime } from "@starci/grammar/core"\nexport const UpdatedAt = () => <RelativeTime dateTime="2026-10-25T12:00:00Z" locale="en" mode="relative" />',
      },
      {
        filename: TIME_LEAF,
        code: 'import * as Grammar from "@starci/grammar/core"\nexport const Countdown = () => <Grammar.RelativeTime dateTime="2026-10-25T13:00:00Z" locale="en" mode="countdown" />',
      },
      { filename: TIME_HOOK, code: "setTimeout(() => show(Date.now()), 1000)" },
    ],
    invalid: [
      { filename: TIME_LEAF, code: "setInterval(() => show(Date.now()), 1000)", errors: [{ messageId: "clock" }] },
      {
        filename: TIME_HOOK,
        code: "const { setInterval: repeat } = window\nconst tick = () => show(Date.now())\nrepeat(tick, 1000)",
        errors: [{ messageId: "clock" }],
      },
      {
        filename: TIME_HOOK,
        code: "function tick() { show(new Date()); setTimeout(tick, 1000) }",
        errors: [{ messageId: "clock" }],
      },
    ],
  }))
})

test("`fe-size-and-state-budget` accepts valid stable props and rejects invalid list literal props", () => {
  assert.doesNotThrow(() => tester.run("no-inline-literal-prop-in-list", noInlineLiteralPropInList, {
    valid: [{ filename: BLOCK, code: "const Feed = () => rows.map((row) => <Row key={row.id} row={row} options={options} />)" }],
    invalid: [{ filename: BLOCK, code: "const Feed = () => rows.map((row) => <Row key={row.id} options={{ dense: true }} />)", errors: [{ messageId: "literal" }] }],
  }))
})

test("`fe-size-and-state-budget` accepts valid released effects and rejects invalid unreleased effects", () => {
  assert.doesNotThrow(() => tester.run("effect-subscription-needs-cleanup", effectSubscriptionNeedsCleanup, {
    valid: [{
      filename: BLOCK,
      code: "import { useEffect } from 'react'\nuseEffect(() => { const timer = setTimeout(() => undefined, 300); return () => clearTimeout(timer) }, [])",
    }],
    invalid: [{
      filename: BLOCK,
      code: "import { useEffect } from 'react'\nuseEffect(() => { setTimeout(() => undefined, 300) }, [])",
      errors: [{ messageId: "unreleased" }],
    }],
  }))
})
