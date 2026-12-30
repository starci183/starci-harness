/** Proofs for the Grammar structural-element contract. */
// proves: FE_NATIVE_FORM_CONTROL
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import tsParser from "@typescript-eslint/parser"
import { RuleTester } from "eslint"
import { appDeclaration } from "../../../eslint-canon-be/fixtures/app.ts"
import { noRawStructuralElement } from "./grammar-boundary.ts"
import { hfsFromDeclaration } from "../shared/hfs.ts"
import { why } from "../lib/why.ts"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fe", "fixtures", "typed")
const BLOCK = join(ROOT, "apps", "web", "src", "components", "blocks", "Feed", "component.tsx")

test(`\`fe-native-form-control\` Grammar accepts canonical structure and rejects raw elements`, () => {
  const declaration = appDeclaration("fe", { apps: [{ name: "web", kind: "next" }] })
  const hfs = hfsFromDeclaration({ ...declaration }, ROOT)
  const tester = new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
    settings: { starci: { hfs } },
  })
  tester.run("no-raw-structural-element", noRawStructuralElement, {
    valid: [{ filename: BLOCK, code: 'export const Feed = () => <Section title="Feed"><Text>{message}</Text></Section>' }],
    invalid: [
      { filename: BLOCK, code: "export const Feed = () => <section />", errors: [{ messageId: "raw" }] },
      { filename: BLOCK, code: "export const Feed = () => <p>{message}</p>", errors: [{ messageId: "raw" }] },
    ],
  })
  assert.equal(why["no-raw-structural-element"]?.code, "FE_NATIVE_FORM_CONTROL")
})
