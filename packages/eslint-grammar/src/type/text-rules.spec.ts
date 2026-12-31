/**
 * Twin tests for the text and emphasis laws (`fe-text-block` text-inline-only, `fe-text-heading` no-text-heading, `fe-button-intent` one-highlight-per-render).
 *
 *   node --test src/type/text-rules.spec.ts
 */
// proves: FE_TEXT_BLOCK
// proves: FE_TEXT_HEADING
// proves: FE_ONE_HIGHLIGHT
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../eslint-canon-fe/fixtures/tester.ts"
import { rules } from "./text-rules.ts"

const FILE = at("apps/web/src/components/blocks/Profile/component.tsx")
const IMPORT = 'import { Text, Stack, Section, SurfaceCard, Badge, MessageBubble } from "@starci/grammar/core"\n'
const rule = (name: string) => {
  const found = rules[name]
  if (found === undefined) throw new Error(`no rule ${name}`)
  return found
}

test("the law publishes two rules", () => {
  assert.deepEqual(Object.keys(rules), ["no-text-heading", "one-highlight-per-render"])
})

test("`fe-text-heading` no-text-heading: a strong Text that only titles blocks is refused", () => {
  assert.doesNotThrow(() => plainTester().run("no-text-heading", rule("no-text-heading"), {
    valid: [
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><Text>Plain</Text><Stack /></Stack>" },
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><Text isStrong>Name</Text><Text>detail</Text></Stack>" },
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><Text isStrong>Only</Text></Stack>" },
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><Text isStrong>Name</Text><Stack /><Text>after</Text></Stack>" },
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><Text isStrong={flag}>Name</Text><Stack /></Stack>" },
    ],
    invalid: [
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><Text isStrong>Members</Text><Stack /><SurfaceCard label=\"a\" /></Stack>", errors: [{ messageId: "heading" }] },
      { filename: FILE, code: IMPORT + "export const A = () => <><Text isStrong>Members</Text><Section title=\"x\" /></>", errors: [{ messageId: "heading" }] },
    ],
  }))
})

test("`fe-button-intent` one-highlight-per-render: a second isHighlight in one render is refused", () => {
  assert.doesNotThrow(() => plainTester().run("one-highlight-per-render", rule("one-highlight-per-render"), {
    valid: [
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><MessageBubble body=\"a\" isHighlight /><SurfaceCard label=\"b\" /></Stack>" },
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><MessageBubble body=\"a\" isHighlight={false} /><MessageBubble body=\"b\" isHighlight /></Stack>" },
      { filename: FILE, code: IMPORT + "export const A = ({ rows }) => <Stack>{rows.map((row) => <MessageBubble key={row.id} isHighlight={row.mine} />)}<MessageBubble body=\"x\" isHighlight /></Stack>" },
      { filename: FILE, code: IMPORT + "const A = () => <MessageBubble body=\"a\" isHighlight />\nconst B = () => <MessageBubble body=\"b\" isHighlight />" },
      { filename: FILE, code: 'import { SurfaceCard } from "./card"\nexport const A = () => <><SurfaceCard isHighlight /><SurfaceCard isHighlight /></>' },
    ],
    invalid: [
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><MessageBubble body=\"a\" isHighlight /><MessageBubble body=\"b\" isHighlight /></Stack>", errors: [{ messageId: "second" }] },
      { filename: FILE, code: IMPORT + "export const A = () => <Stack><MessageBubble body=\"a\" isHighlight /><MessageBubble isHighlight /><MessageBubble body=\"c\" isHighlight /></Stack>", errors: [{ messageId: "second" }, { messageId: "second" }] },
    ],
  }))
})
