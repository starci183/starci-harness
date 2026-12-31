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
import { at, slotTester } from "../../fixtures/typed/tester.ts"
import { noPlaceholderProp, noRestingBranchAtCallSite, rules } from "./loading.ts"

const tester = slotTester()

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

test("contexts/ui/screen.md: a waiting flag never picks between two different components", () => {
  assert.doesNotThrow(() => {
  tester.run("no-resting-branch-at-call-site", noRestingBranchAtCallSite, {
    valid: [
      // one description, two states
      { filename: BLOCK, code: "const E = () => <Avatar props={{ name }} isLoading={isLoading} />" },
      // the same component on both sides is the honest form
      { filename: BLOCK, code: "const E = () => isLoading ? <Row props={a} /> : <Row props={b} />" },
      // contexts/ui/screen.md: a control with nowhere to go yet is drawn as nothing, on purpose
      { filename: BLOCK, code: "const E = () => isLoading ? null : <SeeMoreLink props={p} />" },
      // a flag that is not about waiting is not this rule's business
      { filename: BLOCK, code: "const E = () => isOwnRow ? <Mine /> : <Theirs />" },
    ],
    invalid: [
      {
        filename: BLOCK,
        code: "const E = () => isLoading ? <RowSkeleton /> : <Row props={p} />",
        errors: [{ messageId: "branch" }],
      },
      {
        filename: BLOCK,
        code: "const E = () => isPending ? <Placeholder /> : <Chart props={p} />",
        errors: [{ messageId: "branch" }],
      },
    ],
  })

  })
})
