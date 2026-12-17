/**
 * Twin tests for the one control size law (ONE-CONTROL-SIZE): a Grammar Button, IconButton or field never takes size="sm" or "xs".
 *
 *   node --test src/one-control-size.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../eslint-canon-fe/fixtures/typed/tester.ts"
import { oneControlSize, recommended, rules } from "./one-control-size.ts"

const BLOCK = at("apps/web/src/components/blocks/Runs/component.tsx")
const SCRIPT = at("scripts/render.tsx")
const IMPORTS = "import { Avatar, Button, IconButton, Input, NumberField, Select, Spinner } from \"@starci/grammar/core\"\n"
const code = (body: string): string => `${IMPORTS}export const A = () => ${body}`

test("the law publishes one rule and it counts at warn", () => {
  assert.deepEqual(Object.keys(rules), ["one-control-size"])
  assert.deepEqual(recommended, { "starci-grammar/one-control-size": "warn" })
})

test("ONE-CONTROL-SIZE: a control below the one size is reported and the fix drops the attribute", () => {
  slotTester().run("one-control-size", oneControlSize, {
    valid: [
      { filename: BLOCK, code: code("<Button onPress={go}>Open</Button>") },
      { filename: BLOCK, code: code("<Button size=\"md\" onPress={go}>Open</Button>") },
      { filename: BLOCK, code: code("<Button size=\"lg\" onPress={go}>Start</Button>") },
      { filename: BLOCK, code: code("<IconButton label=\"More\" glyph=\"more\" />") },
      { filename: BLOCK, code: code("<Select label=\"Status\" appearance=\"compact\" options={[]} />") },
      // a mark or a label is not a control
      { filename: BLOCK, code: code("<Avatar name=\"An\" size=\"sm\" />") },
      { filename: BLOCK, code: code("<Spinner size=\"sm\" />") },
      // a size the reader cannot see is left alone
      { filename: BLOCK, code: code("<Button size={step} onPress={go}>Open</Button>") },
      // a local Button is not Grammar's
      { filename: BLOCK, code: "const Button = (p) => p.children\nexport const A = () => <Button size=\"sm\">Open</Button>" },
      { filename: SCRIPT, code: code("<Button size=\"sm\" onPress={go}>Open</Button>") },
    ],
    invalid: [
      { filename: BLOCK, code: code("<Button size=\"sm\" onPress={go}>Open</Button>"), output: code("<Button onPress={go}>Open</Button>"), errors: [{ messageId: "small" }] },
      { filename: BLOCK, code: code("<IconButton size=\"sm\" label=\"More\" glyph=\"more\" />"), output: code("<IconButton label=\"More\" glyph=\"more\" />"), errors: [{ messageId: "small" }] },
      { filename: BLOCK, code: code("<Input label=\"Name\" size={\"sm\"} />"), output: code("<Input label=\"Name\" />"), errors: [{ messageId: "small" }] },
      { filename: BLOCK, code: code("<NumberField label=\"Qty\" size=\"xs\" />"), output: code("<NumberField label=\"Qty\" />"), errors: [{ messageId: "small" }] },
    ],
  })
})
