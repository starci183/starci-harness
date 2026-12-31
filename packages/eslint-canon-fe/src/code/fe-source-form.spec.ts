/** `fe-source-form` source authoring and source-layout proofs for the shared front-end standard. */
// proves: FE_SOURCE_FORM
// proves: FE_SOURCE_FORM
// proves: FE_SOURCE_LAYOUT_INVALID
// proves: FE_SOURCE_LAYOUT_INVALID
import test from "node:test"
import { RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { at, FE_DECLARATION, fixtureHfs, canonTester } from "../../fixtures/typed/tester.ts"
import { noEmojiInSource, noVietnameseInSource, requireExportJsdoc } from "./comments.ts"
import {
  noRuntimeNamespace,
} from "../boundary/file-layout.ts"
import { handlerOnPrefix, noDirectConstAlias, preferArrowExport } from "./naming.ts"

const LEAF = at("apps/web/src/components/leaves/Text/index.tsx")

test(`\`fe-source-form\` accepts valid source and rejects invalid authoring`, () => {
  const hfs = fixtureHfs(FE_DECLARATION)
  const tester = canonTester(new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
    settings: { starci: { hfs } },
  }))
  tester.run("require-export-jsdoc", requireExportJsdoc, {
    valid: [{ filename: LEAF, code: "/** Renders readable text. */\nexport const Text = () => null" }],
    invalid: [{ filename: LEAF, code: "export const Text = () => null", errors: [{ messageId: "jsdoc" }] }],
  })
  tester.run("no-emoji-in-source", noEmojiInSource, {
    valid: [{ filename: LEAF, code: 'const message = "Ready"' }],
    invalid: [{ filename: LEAF, code: 'const message = "\u{1f389}"', errors: [{ messageId: "emoji" }] }],
  })
  tester.run("no-vietnamese-in-source", noVietnameseInSource, {
    valid: [{ filename: LEAF, code: 'const message = "Deadline passed"' }],
    invalid: [{ filename: LEAF, code: 'const message = "h\u1ea1n cu\u1ed1i"', errors: [{ messageId: "vietnamese" }] }],
  })
  tester.run("no-runtime-namespace", noRuntimeNamespace, {
    valid: ["export const CardRoot = () => null; export const CardHeader = () => null"],
    invalid: [{ code: "export const Card = { Root: CardRoot, Header: CardHeader }", errors: [{ messageId: "namespace" }] }],
  })
  tester.run("prefer-arrow-export", preferArrowExport, {
    valid: ["export const Text = () => null"],
    invalid: [{ code: "export function Text() { return null }", errors: [{ messageId: "fn" }] }],
  })
  tester.run("handler-on-prefix", handlerOnPrefix, {
    valid: ["const onSubmit = () => submit()"],
    invalid: [{ code: "const handleSubmit = () => submit()", errors: [{ messageId: "handle" }] }],
  })
  tester.run("no-direct-const-alias", noDirectConstAlias, {
    valid: ["const value = source + 1"],
    invalid: [{ code: "const value = source", errors: [{ messageId: "alias" }] }],
  })
})

