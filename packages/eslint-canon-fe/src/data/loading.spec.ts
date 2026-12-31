/**
 * Twin tests for the loading rules.
 *
 *   node --test src/data/loading.spec.ts
 *
 * The case that decides whether these rules are liveable is the `null` arm. A control that has
 * nowhere to go YET is drawn as nothing on purpose - contexts/ui/screen.md - and a rule that read that as a
 * second tree would fire on the correct shape, which is how a rule earns a blanket disable.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { noPlaceholderProp, rules } from "./loading.ts"

const tester = plainTester()

const BLOCK = at("apps/web/src/components/blocks/SummaryCard/component.tsx")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/ui/screen.md: a ready-made resting shape is not handed", () => {
  assert.doesNotThrow(() => {
  tester.run("no-placeholder-prop", noPlaceholderProp, {
    valid: [
      { filename: BLOCK, code: "const E = () => <Card isLoading={pending} />" },
      // the leaf a component rests WITH is not a twin of one
      { filename: BLOCK, code: "import { Skeleton } from \"./Skeleton\"" },
      { filename: at("apps/web/src/features/pages/OrdersPage/index.tsx"), code: "const E = () => <Suspense fallback={<LoadingNotice label={t('wait')} />}><Orders /></Suspense>" },
      // a string fallback is not a tree
      { filename: BLOCK, code: "const E = () => <Card fallback=\"none yet\" />" },
    ],
    invalid: [
      {
        filename: BLOCK,
        code: "const E = () => <Card skeleton={<Rows />} />",
        errors: [{ messageId: "prop" }],
      },
      {
        filename: BLOCK,
        code: "import { SummaryCardSkeleton } from \"./SummaryCardSkeleton\"",
        errors: [{ messageId: "import" }],
      },
    ],
  })

  })
})

test("no-placeholder-prop: a branch on a status flag is `region-reads-through-slot`'s one finding", () => {
  assert.doesNotThrow(() => tester.run("no-placeholder-prop", noPlaceholderProp, {
    valid: [{ filename: BLOCK, code: "const E = (props) => props.isLoading ? <Skeleton /> : <SurfaceCard />" }],
    invalid: [],
  }))
})
