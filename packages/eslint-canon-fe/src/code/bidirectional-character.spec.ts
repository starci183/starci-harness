/** `no-bidirectional-character` (Sonar text:S6389), proven on every control it names. */
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { RuleTester } from "eslint"
import { canonTester } from "../../fixtures/typed/tester.ts"
import { noBidirectionalCharacter } from "./bidirectional-character.ts"

const tester = canonTester(new RuleTester({ languageOptions: { parser: tsParser } }))

test("a raw bidirectional control character is refused anywhere, its escape is not", (t) => {
  const controls = [0x202a, 0x202e, 0x2066, 0x2069].map((code) => String.fromCodePoint(code))
  t.assert.doesNotThrow(() => tester.run("no-bidirectional-character", noBidirectionalCharacter, {
    valid: ["const a = '\\u202E'", "// the escape \\u2066 written as text\nexport const b = 1"],
    invalid: [
        ...controls.map((control) => ({ code: `const a = 'x${control}y'`, errors: [{ messageId: "raw" }] })),
        { filename: "src/a.service.spec.ts", code: `/* ${String.fromCodePoint(0x202e)} */ export const d = 1`, errors: [{ messageId: "raw" }] },
    ],
  }))
})
