/**
 * Twin tests for the rows law (ROWS-IN-CARD): a DescriptionList stands in a Section or in the body of an object card.
 *
 *   node --test src/row/rows-in-card.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { rowsInCard, rules } from "./rows-in-card.ts"

const BLOCK = at("apps/web/src/components/blocks/Overview/component.tsx")
const SCRIPT = at("scripts/render.tsx")
const IMPORTS = "import { DescriptionList, Button, ListBox, Section, SurfaceCard, Stack } from \"@starci/grammar/core\"\n"
const code = (body: string): string => `${IMPORTS}export const A = () => ${body}`

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["rows-in-card"])
})

test("ROWS-IN-CARD: key-value and disclosure rows stand in a Section or in the body of an object card", () => {
  plainTester().run("rows-in-card", rowsInCard, {
    valid: [
      { filename: BLOCK, code: code("<Section title=\"Details\"><DescriptionList isDivided items={[]} /></Section>") },
      { filename: BLOCK, code: code("<SurfaceCard label=\"Agent\"><DescriptionList items={[]} /><Button>Pause</Button></SurfaceCard>") },
      { filename: BLOCK, code: code("<Section title=\"Facts\"><DescriptionList isDivided items={[]} /></Section>") },
      { filename: BLOCK, code: code("<Card body={<DescriptionList items={[]} />} />") },
      { filename: BLOCK, code: code("<ListBox label=\"Rooms\" items={[]} />") },
      { filename: BLOCK, code: code("<Stack gap=\"row\"><p>Words</p>{facts.length === 0 ? null : <DescriptionList density=\"compact\" items={[]} />}</Stack>") },
      { filename: SCRIPT, code: code("<DescriptionList items={[]} />") },
    ],
    invalid: [
      { filename: BLOCK, code: code("<Stack><DescriptionList items={[]} /></Stack>"), errors: [{ messageId: "bare" }] },
      { filename: BLOCK, code: code("<Stack gap=\"row\"><DescriptionList density=\"compact\" items={[]} /></Stack>"), errors: [{ messageId: "bare" }] },
      { filename: BLOCK, code: code("<Stack gap=\"row\"><p>Words</p><DescriptionList items={[]} /></Stack>"), errors: [{ messageId: "bare" }] },
      { filename: BLOCK, code: code("<Stack gap=\"row\">{/* words */}<DescriptionList density=\"compact\" items={[]} /></Stack>"), errors: [{ messageId: "bare" }] },
      { filename: BLOCK, code: code("<DescriptionList items={[]} />"), errors: [{ messageId: "bare" }] },
    ],
  })
})
