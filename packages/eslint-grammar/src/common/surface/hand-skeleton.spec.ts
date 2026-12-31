/**
 * Twin tests for the hand-skeleton law.
 *
 *   node --test src/ui/skeleton-states.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { noHandSkeleton } from "./hand-skeleton.ts"

const tester = plainTester()
const BLOCK = at("apps/web/src/components/blocks/OfficeMessenger/index.tsx")

test("no-hand-skeleton: an app draws no skeleton by hand", () => {
  assert.doesNotThrow(() => tester.run("no-hand-skeleton", noHandSkeleton, {
    valid: [
      { filename: BLOCK, code: "const a = () => <Section isLoading />" },
      // The block recipe (contexts/code/fe.md): a lowercase `placeholder` prop and the ready tree drawn once with isLoading.
      { filename: BLOCK, code: "const a = () => <SlotView slot={slot} placeholder={ROWS_PLACEHOLDER_ITEMS} render={(rows, isLoading) => <DataTable rows={rows} isLoading={isLoading} />} />" },
      // the fallback of a Suspense is markup `no-null-suspense-fallback` asks for
      { filename: BLOCK, code: "const a = () => <Suspense fallback={<Skeleton />}><Rows /></Suspense>" },
      // the branch on a status flag in a block's drawing half is `region-reads-through-slot`'s one finding
      { filename: at("apps/web/src/components/blocks/OfficeMessenger/component.tsx"), code: "const a = ({ isLoading }) => <div>{isLoading ? <Skeleton /> : <Rows />}</div>" },
    ],
    invalid: [
      { filename: BLOCK, code: "const a = () => <Skeleton className='h-4' />", errors: [{ messageId: "hand" }] },
      { filename: BLOCK, code: "const a = () => <ChatBubbleSkeletons count={3} />", errors: [{ messageId: "hand" }] },
    ],
  }))
})
