/**
 * Twin tests for the link placement law (LINK-PLACEMENT): `variant="link"` only in a tight spot; a page header action or a dialog footer is refused.
 *
 *   node --test src/link-placement.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../eslint-canon-fe/fixtures/typed/tester.ts"
import { linkPlacement, recommended, rules } from "./link-placement.ts"

const BLOCK = at("apps/web/src/components/blocks/Brain/component.tsx")
const SCRIPT = at("scripts/render.tsx")
const IMPORTS = "import { Button, Dialog, Drawer, IconButton, Page, PageHeader, Section } from \"@starci/grammar/core\"\n"
const code = (body: string): string => `${IMPORTS}export const A = () => ${body}`

test("the law publishes one rule and it is a hint at warn", () => {
  assert.deepEqual(Object.keys(rules), ["link-placement"])
  assert.deepEqual(recommended, { "starci-grammar/link-placement": "warn" })
})

test("LINK-PLACEMENT: link in a tight spot passes; in a page header or a dialog footer it is reported", () => {
  slotTester().run("link-placement", linkPlacement, {
    valid: [
      { filename: BLOCK, code: code("<IconButton variant=\"link\" glyph=\"upload\" label=\"Upload\" />") },
      { filename: BLOCK, code: code("<Section title=\"Files\" action={<IconButton variant=\"link\" glyph=\"more\" label=\"More\" />}>x</Section>") },
      { filename: BLOCK, code: code("<PageHeader title=\"Brain\" actions={<Button variant=\"border\" onPress={go}>Import</Button>} />") },
      { filename: BLOCK, code: code("<Dialog title=\"Rename\" footer={<Button variant=\"primary\" onPress={save}>Save</Button>}>x</Dialog>") },
      { filename: BLOCK, code: code("<Page header={{ title: \"Brain\", actions: <Button onPress={go}>Import</Button> }}>x</Page>") },
      // the header's other keys are not the actions
      { filename: BLOCK, code: code("<Page header={{ title: \"Brain\", toolbar: <IconButton variant=\"link\" glyph=\"upload\" label=\"Upload\" /> }}>x</Page>") },
      { filename: BLOCK, code: code("<PageHeader title=\"Brain\" actions={<Button variant={look} onPress={go}>Import</Button>} />") },
      { filename: SCRIPT, code: code("<PageHeader title=\"Brain\" actions={<Button variant=\"link\" onPress={go}>Import</Button>} />") },
    ],
    invalid: [
      { filename: BLOCK, code: code("<PageHeader title=\"Brain\" actions={<Button variant=\"link\" onPress={go}>Import</Button>} />"), errors: [{ messageId: "misplaced" }] },
      { filename: BLOCK, code: code("<Page header={{ title: \"Brain\", actions: <IconButton variant=\"link\" glyph=\"upload\" label=\"Upload\" /> }}>x</Page>"), errors: [{ messageId: "misplaced" }] },
      { filename: BLOCK, code: code("<Dialog title=\"Rename\" footer={<><Button variant=\"link\" onPress={close}>Cancel</Button><Button variant=\"primary\" onPress={save}>Save</Button></>}>x</Dialog>"), errors: [{ messageId: "misplaced" }] },
      { filename: BLOCK, code: code("<Drawer title=\"Import\" footer={(close) => <Button variant=\"link\" onPress={close}>Close</Button>}>x</Drawer>"), errors: [{ messageId: "misplaced" }] },
    ],
  })
})
