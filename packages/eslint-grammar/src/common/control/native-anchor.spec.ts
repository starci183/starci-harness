/**
 * Twin tests for the Next conventions rules (`FE_NEXT_CONVENTIONS`).
 *
 *   node --test src/boundary/next-conventions.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { noNativeAnchor, rules } from "./native-anchor.ts"

const tester = plainTester()

test("every rule this law declares is a rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("contexts/code/fe.md: no hand-drawn anchor for an internal route", () => {
  assert.doesNotThrow(() => tester.run("no-native-anchor", noNativeAnchor, {
    valid: [
      { code: 'const A = () => <a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a>' },
      { code: 'const A = () => <a href="mailto:help@example.com">x</a>' },
      { code: 'const A = () => <a href="tel:+84900000000">x</a>' },
      { code: 'const A = () => <a href="#main">skip</a>' },
      { code: "const A = () => <a href={url}>x</a>" },
      { code: 'const A = () => <Link href="/projects">x</Link>' },
    ],
    invalid: [
      { code: 'const A = () => <a href="/projects">x</a>', errors: [{ messageId: "internal" }] },
      { code: "const A = () => <a href={`/projects`}>x</a>", errors: [{ messageId: "internal" }] },
      { code: 'const A = () => <a href="/x" target="_blank">x</a>', errors: [{ messageId: "internal" }] },
    ],
  }))
})
