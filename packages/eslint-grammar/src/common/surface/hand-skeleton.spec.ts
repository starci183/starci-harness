/**
 * Twin tests for the loading-state laws (`fe-swr-default-array`).
 *
 *   node --test src/ui/skeleton-states.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { noHandSkeleton, noPlaceholderAsData } from "./hand-skeleton.ts"

const tester = plainTester()
const BLOCK = at("apps/web/src/components/blocks/OfficeMessenger/index.tsx")

test("no-hand-skeleton: an app draws no skeleton by hand", () => {
  assert.doesNotThrow(() => tester.run("no-hand-skeleton", noHandSkeleton, {
    valid: [
      { filename: BLOCK, code: "const a = () => <Section isLoading />" },
      // The block recipe (contexts/code/fe.md): a lowercase `placeholder` prop and the ready tree drawn once with isLoading.
      { filename: BLOCK, code: "const a = () => <SlotView slot={slot} placeholder={ROWS_PLACEHOLDER_ITEMS} render={(rows, isLoading) => <DataTable rows={rows} isLoading={isLoading} />} />" },
    ],
    invalid: [
      { filename: BLOCK, code: "const a = () => <Skeleton className='h-4' />", errors: [{ messageId: "hand" }] },
      { filename: BLOCK, code: "const a = () => <ChatBubbleSkeletons count={3} />", errors: [{ messageId: "hand" }] },
    ],
  }))
})

test("no-placeholder-as-data: a value in a loading region hides itself", () => {
  const G = "import { Section, SurfaceCard, Text, Heading } from '@starci/grammar/core'; const a = ({ lead, copy, isLoading, props }) => "
  assert.doesNotThrow(() => tester.run("no-placeholder-as-data", noPlaceholderAsData, {
    valid: [
      { filename: BLOCK, code: G + "<SurfaceCard isLoading={isLoading}><Text isLoading={isLoading}>{lead.name}</Text></SurfaceCard>" },
      // copy is known before any read
      { filename: BLOCK, code: G + "<SurfaceCard isLoading={isLoading}><Text>{copy.help}</Text><Text>{props.copy.help}</Text><Text>Ghi chú</Text></SurfaceCard>" },
      // no loading region, or one that never loads
      { filename: BLOCK, code: G + "<SurfaceCard><Text>{lead.name}</Text></SurfaceCard>" },
      { filename: BLOCK, code: G + "<SurfaceCard isLoading={false}><Text>{lead.name}</Text></SurfaceCard>" },
      // the region draws its own slots
      { filename: BLOCK, code: G + "<Section isLoading={isLoading} items={[{ id: 'a', meta: <Text>{lead.name}</Text> }]} />" },
      { filename: BLOCK, code: G + "<SurfaceCard isLoading={isLoading}>{isLoading ? null : <Text>{lead.name}</Text>}</SurfaceCard>" },
      { filename: BLOCK, code: "import { Text } from './Text'; import { Section } from '@starci/grammar/core'; const a = ({ lead, isLoading }) => <Section isLoading={isLoading}><Text>{lead.name}</Text></Section>" },
    ],
    invalid: [
      { filename: BLOCK, code: G + "<SurfaceCard isLoading={isLoading}><Text>{lead.name}</Text></SurfaceCard>", errors: [{ messageId: "value" }] },
      { filename: BLOCK, code: G + "<Section isLoading><div>{lead.items.map((item) => <Text key={item.id}>{item.label}</Text>)}</div></Section>", errors: [{ messageId: "value" }] },
      { filename: BLOCK, code: G + "<Section isLoading={isLoading}><Heading level={3}>{`Khách ${lead.name}`}</Heading></Section>", errors: [{ messageId: "value" }] },
      { filename: BLOCK, code: G + "<Section isLoading={isLoading}><Text>{lead.note ?? copy.none}</Text></Section>", errors: [{ messageId: "value" }] },
    ],
  }))
})
