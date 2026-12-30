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
import ts from "typescript"
import tsParser from "@typescript-eslint/parser"
import { RuleTester } from "eslint"
import { projectFixture } from "../../../eslint-canon-be/fixtures/project/tester.ts"
import { canonTester } from "../../fixtures/typed/tester.ts"
import { at, slotTester } from "../../fixtures/typed/tester.ts"
import { why } from "../lib/why.ts"
import { recommended, rules } from "./skeleton-states.ts"

const tester = slotTester()
const HOOK = at("apps/web/src/hooks/office/useOfficeTeam.ts")
const SWR_HOOK = at("apps/web/src/hooks/swr/useTeamRead.ts")
const BLOCK = at("apps/web/src/components/blocks/OfficeMessenger/index.tsx")

const rule = (name: keyof typeof rules) => rules[name]

test("`fe-swr-default-array`: the rules carry their finding codes and all five are published at error", () => {
  assert.equal(why["no-swr-default-array"].code, "FE_SWR_DEFAULT_ARRAY")
  assert.equal(why["no-foreign-slot-status"].code, "FE_FOREIGN_SLOT_STATUS")
  assert.equal(why["no-validating-as-loading"].code, "FE_VALIDATING_AS_LOADING")
  assert.equal(why["no-placeholder-object"].code, "FE_PLACEHOLDER_OBJECT")
  assert.equal(why["no-hand-skeleton"].code, "FE_HAND_SKELETON")
  assert.deepEqual(Object.keys(recommended).sort(), ["no-foreign-slot-status", "no-hand-skeleton", "no-placeholder-as-data", "no-placeholder-object", "no-swr-default-array", "no-validating-as-loading"].map((name) => `starci-fe/${name}`))
})

test("`fe-swr-default-array` no-swr-default-array: a hook that folds a read to [] returns that read's status", () => {
  assert.doesNotThrow(() => tester.run("no-swr-default-array", rule("no-swr-default-array"), {
    valid: [
      { filename: HOOK, code: "export const useTeam = () => { const read = useRead(); return { members: read.data ?? [], isLoading: read.isLoading } }" },
      { filename: HOOK, code: "export const useTeam = () => { const { data, isLoading } = useRead(); return { members: data ?? [], isLoading } }" },
      { filename: HOOK, code: "export const useTeam = () => { const read = useRead(); const { isLoading: waiting } = read; return { members: read.data ?? [], isLoading: waiting } }" },
      { filename: SWR_HOOK, code: "export const useTeamRead = () => { const read = useRead(); return { members: read.data ?? [] } }" },
      { filename: HOOK, code: "export const useTeam = (x) => x.name ?? 'none'" },
      { filename: HOOK, code: "import { useState } from 'react'; export const useTeam = () => { const [state] = useState(null); return { members: state?.draft.members ?? [] } }" },
      { filename: HOOK, code: "import { useMemo as remember } from 'react'; export const useTeam = () => { const copies = remember(() => data?.items, [data]); return { members: copies ?? [] } }" },
      { filename: HOOK, code: "import { useMemo } from 'react'; export const useTeam = () => { const read = useRead(); const copies = useMemo(() => read.data?.items, [read.data]); return { members: copies ?? [], isLoading: read.isLoading, error: read.error } }" },
      { filename: HOOK, code: "import { slotOfReads } from '../slot'; export const useTeam = () => { const read = useRead(); const members = read.data ?? []; const slot = slotOfReads([read], () => members); return { slot } }" },
      { filename: HOOK, code: "import { slotOfReads } from '../slot'; export const useTeam = () => { const read = useRead(); const slot = slotOfReads([read], () => read.data?.items ?? []); return { slot } }" },
      { filename: HOOK, code: "import { useMemo } from 'react'; export const useTeam = () => { const read = useRead(); const members = useMemo(() => read.data?.items ?? [], [read.data]); return { members, isLoading: read.isLoading } }" },
    ],
    invalid: [
      { filename: HOOK, code: "export const useTeam = () => { const read = useRead(); return { members: read.data ?? [], error: read.error } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "export const useTeam = () => { const read = useRead(); const busy = read.isLoading; return { members: read.data ?? [] } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "export const useTeam = () => { const {data} = useRead(); const {isLoading} = useOther(); return { members: data ?? [], isLoading } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "export const useTeam = () => { const read = useRead(); return { members: read.data ?? [] } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "export const useTeam = () => { const { data } = useRead(); return data?.items?.map((i) => i.id) ?? [] }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "export const useTeam = () => { const a = useRead(); const b = useOther(); return { x: a.data ?? [], y: b.data ?? [], isLoading: a.isLoading } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "import { slotOfReads } from '../slot'; export const useTeam = () => { const a = useRead(); const b = useOther(); const members = a.data ?? []; const slot = slotOfReads([b], () => members); return { slot } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "import { slotOfReads } from '../slot'; export const useTeam = () => { const a = useRead(); const b = useOther(); const slot = slotOfReads([b], () => a.data?.items ?? []); return { slot } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "import { useMemo } from 'react'; export const useTeam = () => { const read = useRead(); const members = useMemo(() => read.data?.items ?? [], [read.data]); return { members } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "import { slotOfReads } from '../slot'; export const useTeam = () => { const read = useRead(); const members = read.data ?? []; const slot = slotOfReads([read], () => []); return { slot, members } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "import { slotOfReads } from '../slot'; export const useTeam = () => { const read = useRead(); const members = read.data ?? []; const unused = slotOfReads([read], () => members); return { members } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "const slotOfReads = (reads, project) => project(); export const useTeam = () => { const read = useRead(); const members = read.data ?? []; return { slot: slotOfReads([read], () => members) } }", errors: [{ messageId: "fold" }] },
      { filename: HOOK, code: "import { useMemo as remember } from 'react'; export const useTeam = () => { const read = useRead(); const copies = remember(() => read.data?.items, [read.data]); return { members: copies ?? [] } }", errors: [{ messageId: "fold" }] },
    ],
  }))
})

test("`fe-swr-default-array` composite data keeps the exact provenance of every exported underlying read through the returned slot", t => {
  const view = (reads: string, returned = "slot") => `import { useBoard } from './useBoard'; import { slotOfReads } from '../slot'; export const useView = () => { const board = useBoard(); const cards = board.data?.cards ?? []; const shown = cards.filter(card => card.enabled); const slot = slotOfReads([${reads}], () => ({ shown })); return { ${returned} }; }`
  const files = {
    "apps/web/src/hooks/slot/index.ts": "export const slotOfReads = <T>(reads: unknown[], render: () => T) => ({ items: render() });",
    "apps/web/src/hooks/board/useBoard.ts": [
      "const useOverview = () => ({ data: { cards: [{ enabled: true }] }, isLoading: false, error: undefined });",
      "const useAccounts = () => ({ data: [{ id: 'a' }], isLoading: false, error: undefined });",
      "export const useBoard = () => {",
      "  const overview = useOverview(); const accounts = useAccounts();",
      "  const data = overview.data === undefined || accounts.data === undefined ? undefined : { ...overview.data, accounts: accounts.data };",
      "  return { reads: { overview, accounts }, data };",
      "};",
    ].join("\n"),
    "apps/web/src/hooks/board/useProtected.ts": view("board.reads.overview, board.reads.accounts"),
    "apps/web/src/hooks/board/useMissingRead.ts": view("board.reads.accounts"),
    "apps/web/src/hooks/board/useUnrelated.ts": view("unrelated"),
    "apps/web/src/hooks/board/useUnreturned.ts": view("board.reads.overview, board.reads.accounts", "shown"),
  }
  const fixture = projectFixture({ profile: "fe", files })
  t.after(fixture.cleanup)
  const program = ts.createProgram(Object.keys(files).map(fixture.at), { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true })
  const typed = canonTester(new RuleTester({ languageOptions: { parser: tsParser, parserOptions: { programs: [program] } } }))
  const source = (rel: keyof typeof files) => ({ filename: fixture.at(rel), code: files[rel] })
  typed.run("no-swr-default-array", rule("no-swr-default-array"), {
    valid: [source("apps/web/src/hooks/board/useProtected.ts")],
    invalid: ["apps/web/src/hooks/board/useMissingRead.ts", "apps/web/src/hooks/board/useUnrelated.ts", "apps/web/src/hooks/board/useUnreturned.ts"].map(rel => ({ ...source(rel as keyof typeof files), errors: [{ messageId: "fold" }] })),
  })
})

test("`fe-swr-default-array` no-foreign-slot-status: a slot never copies another slot's loading or error", () => {
  assert.doesNotThrow(() => tester.run("no-foreign-slot-status", rule("no-foreign-slot-status"), {
    valid: [
      { filename: BLOCK, code: "const a = (reads) => slotOfReads(reads)" },
      { filename: BLOCK, code: "const a = (read) => ({ isLoading: read.isLoading, isError: read.isError })" },
      { filename: BLOCK, code: "const { isLoading } = office.slot" },
    ],
    invalid: [
      { filename: BLOCK, code: "const list = { items, isLoading: office.slot.isLoading }", errors: [{ messageId: "foreign" }] },
      { filename: BLOCK, code: "const list = (slot) => ({ items, isError: slot.isError, error: slot.error })", errors: [{ messageId: "foreign" }, { messageId: "foreign" }] },
    ],
  }))
})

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
      // The recipe form (contexts/code/fe/status/loading.yaml): a lowercase placeholder prop or call argument, and an upper-case constant of same-shape rows.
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
      // The block recipe (contexts/code/fe/status/loading.yaml): a lowercase `placeholder` prop and the ready tree drawn once with isLoading.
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
