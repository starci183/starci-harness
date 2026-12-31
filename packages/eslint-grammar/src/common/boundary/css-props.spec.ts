/** Focused tests for named React props and component-owned styling. */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { noCssDoorTypeLaundering, noPerPartClassNameProp, noPublicFrameCssProps, rules } from "./css-props.ts"

const tester = plainTester()
const COMPONENT = at("apps/web/src/components/branches/SurfaceCard/index.tsx")
const PACKAGE_BRANCH = at("packages/app-ui/src/branches/SurfaceCard/index.tsx")
const NOT_A_COMPONENT = at("apps/web/src/modules/components/SurfaceCard.tsx")

test("every exported rule has the ESLint rule shape", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule?.meta && rule.create, `${name} is not a rule`)
})

test("styling ownership rules keep internal CSS doors closed", () => {
  assert.doesNotThrow(() => tester.run("no-per-part-classname-prop", noPerPartClassNameProp, {
    valid: [{ filename: COMPONENT, code: "type Props = { tone: 'quiet' | 'loud' }" }, { filename: NOT_A_COMPONENT, code: "type Props = { titleClassName?: string }" }],
    invalid: [{ filename: PACKAGE_BRANCH, code: "type Props = { titleClassName?: string }", errors: [{ messageId: "perPart" }] }, { filename: COMPONENT, code: "type Props = { titleClassName?: string }", errors: [{ messageId: "perPart" }] }],
  }))
  assert.doesNotThrow(() => tester.run("no-public-frame-css-props", noPublicFrameCssProps, {
    valid: [
      { filename: at("apps/web/src/components/leaves/Stack/index.tsx"), code: "type Props = { gap?: string }" },
      { filename: at("packages/app-ui/src/leaves/Stack/index.tsx"), code: "type Props = { gap?: string }" },
      { filename: NOT_A_COMPONENT, code: "type Props = { gap?: string }" },
    ],
    invalid: [{ filename: PACKAGE_BRANCH, code: "type Props = { gap?: string }", errors: [{ messageId: "css" }] }, { filename: COMPONENT, code: "type Props = { gap?: string }", errors: [{ messageId: "css" }] }],
  }))
  assert.doesNotThrow(() => tester.run("no-css-door-type-laundering", noCssDoorTypeLaundering, {
    valid: [
      { filename: COMPONENT, code: "type Props = Pick<Base, 'tone'>" },
    ],
    invalid: [{ filename: at("apps/web/src/hooks/item/useItem.ts"), code: "type Props = Omit<Base, 'style'>", errors: [{ messageId: "utility" }] }, { filename: COMPONENT, code: "type Props = Omit<Base, 'className'>", errors: [{ messageId: "utility" }] }],
  }))
})
