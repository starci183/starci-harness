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

test("contexts/ui/screen.md: a waiting flag never picks between two different components", () => {
  assert.doesNotThrow(() => {
  tester.run("no-placeholder-prop", noPlaceholderProp, {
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

test("no-placeholder-prop: a placeholder is not the ready data with its lists emptied", () => {
  assert.doesNotThrow(() => tester.run("no-placeholder-prop", noPlaceholderProp, {
    valid: [
      { filename: BLOCK, code: "const a = { listPlaceholder: undefined }" },
      { filename: BLOCK, code: "const a = { listPlaceholder: { title: 'x' } }" },
      { filename: BLOCK, code: "const a = { rows: [] }" },
      // The recipe form (contexts/code/fe.md): a lowercase placeholder prop or call argument, and an upper-case constant of same-shape rows.
      { filename: BLOCK, code: "const a = () => <SlotView slot={slot} placeholder={EVENTS_PLACEHOLDER} render={(rows, isLoading) => draw(rows, isLoading)} />" },
      { filename: BLOCK, code: "const EVENTS_PLACEHOLDER = [{ id: 'a', title: ' ' }]; const b = (placeholder) => render(placeholder, true)" },
    ],
    invalid: [
      { filename: BLOCK, code: "const a = { listPlaceholder: { ...panel, conversations: [] } }", errors: [{ messageId: "object" }] },
      { filename: BLOCK, code: "const threadPlaceholder = { ...thread, items: [], typing: '' }", errors: [{ messageId: "object" }] },
    ],
  }))
})
