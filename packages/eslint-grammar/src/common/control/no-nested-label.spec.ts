/**
 * Twin tests for the label law (contexts/ui/screen.md): a section has one Label; nested groups use a Sublabel.
 *
 *   node --test src/control/no-nested-label.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { noNestedLabel, rules } from "./no-nested-label.ts"

const BLOCK = at("apps/web/src/components/blocks/Agent/component.tsx")
const SCRIPT = at("scripts/render.tsx")
const IMPORTS = "import { Section, SurfaceCard, Stack } from \"@starci/grammar/core\"\n"
const code = (body: string): string => `${IMPORTS}export const A = () => ${body}`

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["no-nested-label"])
})

test("contexts/ui/screen.md: groups inside a labelled section take a sublabel", () => {
  plainTester().run("no-nested-label", noNestedLabel, {
    valid: [
      // a card whose lone content is a Section is `card-is-object`'s one finding
      { filename: BLOCK, code: code("<SurfaceCard label=\"A\"><Section title=\"B\" /></SurfaceCard>") },
      // a card in a card is the Grammar's own throw
      { filename: BLOCK, code: code("<SurfaceCard label=\"A\"><SurfaceCard label=\"B\" /></SurfaceCard>") },
      { filename: BLOCK, code: code("<Section title=\"What the assistant knows\"><SurfaceCard sublabel=\"Allowed\" kind=\"select\" /><SurfaceCard sublabel=\"Ask first\" kind=\"select\" /></Section>") },
      { filename: BLOCK, code: code("<Stack><SurfaceCard label=\"A\" /><SurfaceCard label=\"B\" /></Stack>") },
      { filename: BLOCK, code: code("<Section title=\"A\" action={<SurfaceCard label=\"B\" />} />") },
      { filename: SCRIPT, code: code("<Section title=\"A\"><SurfaceCard label=\"B\" /></Section>") },
    ],
    invalid: [
      // a tile card may hold one collection, so the second label is this rule's
      { filename: BLOCK, code: code("<SurfaceCard kind=\"tile\" label=\"A\"><Section title=\"B\" /></SurfaceCard>"), errors: [{ messageId: "nested" }] },
      { filename: BLOCK, code: code("<Section title=\"A\"><SurfaceCard label=\"B\" /></Section>"), errors: [{ messageId: "nested" }] },
    ],
  })
})
