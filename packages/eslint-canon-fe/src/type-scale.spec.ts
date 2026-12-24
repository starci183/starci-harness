/**
 * Twin tests for the type-scale rule.
 *
 *   node --test src/type-scale.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../fixtures/typed/tester.ts"
import { nextFontOwner, noRawFont, rules } from "./type-scale.ts"

const tester = slotTester()
const BLOCK = at("apps/web/src/components/blocks/Feed/index.tsx")

test("every rule this law declares is a rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("contexts/ui/structure/type/rank.yaml: no raw font utility or inline font style", () => {
  assert.doesNotThrow(() => {
    tester.run("no-raw-font", noRawFont, {
      valid: [
        { filename: BLOCK, code: "const E = () => <div className=\"text-foreground text-center truncate line-clamp-2 p-4\" />" },
        { filename: BLOCK, code: "const E = () => <code className=\"font-mono\" />" },
        { filename: BLOCK, code: "const E = () => <Text>hello</Text>" },
        { filename: BLOCK, code: "const E = () => <div style={{ color: \"var(--foreground)\" }} />" },
        { filename: BLOCK, code: "const title = \"text-lg is a string outside a class list\"" },
      ],
      invalid: [
        { filename: BLOCK, code: "const E = () => <div className=\"p-4 text-lg\" />", errors: [{ messageId: "utility" }] },
        { filename: BLOCK, code: "const E = () => <div className=\"md:font-bold\" />", errors: [{ messageId: "utility" }] },
        { filename: BLOCK, code: "const E = () => <div className=\"text-[15px]\" />", errors: [{ messageId: "utility" }] },
        { filename: BLOCK, code: "const E = () => <div className={cn(\"flex\", \"uppercase\")} />", errors: [{ messageId: "utility" }] },
        { filename: BLOCK, code: "const E = () => <div style={{ fontWeight: 700 }} />", errors: [{ messageId: "style" }] },
        { filename: BLOCK, code: "const E = () => <div style={{ fontSize: \"1rem\", lineHeight: 1.5 }} />", errors: [{ messageId: "style" }, { messageId: "style" }] },
      ],
    })
  })
})

test("contexts/media/brand/typeface-name.yaml: no component or page names a font family", () => {
  assert.doesNotThrow(() => {
    tester.run("no-raw-font", noRawFont, {
      valid: [
        { filename: BLOCK, code: "const E = () => <text fontFamily=\"var(--font-sans)\" />" },
        { filename: BLOCK, code: "const chart = { fontFamily: \"inherit\" }" },
        { filename: BLOCK, code: "const chart = { fontFamily: face }" },
        { filename: BLOCK, code: "const E = () => <div className=\"font-sans\" />" },
      ],
      invalid: [
        { filename: BLOCK, code: "const E = () => <text fontFamily=\"Arial\" />", errors: [{ messageId: "family" }] },
        { filename: BLOCK, code: "const chart = { fontFamily: \"Inter, sans-serif\" }", errors: [{ messageId: "family" }] },
        { filename: BLOCK, code: "const E = () => <div style={{ fontFamily: \"Arial\" }} />", errors: [{ messageId: "style" }] },
        { filename: BLOCK, code: "const E = () => <div className=\"font-[Arial]\" />", errors: [{ messageId: "utility" }] },
        { filename: BLOCK, code: "const E = () => <div className=\"font-serif\" />", errors: [{ messageId: "utility" }] },
        { filename: BLOCK, code: "const E = () => <div className=\"font-(family-name:--face)\" />", errors: [{ messageId: "utility" }] },
        { filename: BLOCK, code: "const E = () => <div className=\"[font-family:Arial]\" />", errors: [{ messageId: "utility" }] },
      ],
    })
  })
})

test("contexts/media/brand/typeface-module.yaml: next/font is imported by the brand font module or the root layout alone", () => {
  const code = "import { Inter } from \"next/font/google\""
  assert.doesNotThrow(() => {
    tester.run("next-font-owner", nextFontOwner, {
      valid: [
        ...["apps/web/src/modules/brand/font.ts", "packages/brand/src/font.mts", "src/app/layout.jsx", "apps/web/src/app/[locale]/layout.tsx"].map((file) => ({ filename: at(file), code })),
        { filename: BLOCK, code: "import type { NextFont } from \"next/font\"" },
      ],
      invalid: [
        { filename: BLOCK, code, errors: [{ messageId: "owner" }] },
        { filename: at("apps/web/src/app/[locale]/(site)/layout.tsx"), code: "import local from \"next/font/local\"", errors: [{ messageId: "owner" }] },
        { filename: at("packages/app-ui/src/leaves/Demo/pure/phone-font.ts"), code, errors: [{ messageId: "owner" }] },
      ],
    })
  })
})
