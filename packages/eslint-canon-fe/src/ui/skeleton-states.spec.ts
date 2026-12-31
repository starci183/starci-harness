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

test("`fe-swr-default-array` no-hand-skeleton: an app draws no skeleton by hand", () => {
  assert.doesNotThrow(() => tester.run("no-hand-skeleton", rule("no-hand-skeleton"), {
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

test("`fe-swr-default-array` no-placeholder-as-data: a value in a loading region hides itself", () => {
  const G = "import { Section, SurfaceCard, Text, Heading } from '@starci/grammar/core'; const a = ({ lead, copy, isLoading, props }) => "
  assert.doesNotThrow(() => tester.run("no-placeholder-as-data", rule("no-placeholder-as-data"), {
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
