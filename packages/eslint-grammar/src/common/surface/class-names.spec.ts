import assert from "node:assert/strict"
import test from "node:test"
import { at, fixtureHfs, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { cnArgumentsAreSingleTokens, noInlineClassName, rules } from "./class-names.ts"
import type { Context } from "../../shared/rule.ts"

/** The part of a rule context the rule reads before it returns its listeners; every real context has at least this. */
type ReadSourceContext = Pick<Context<"inline", []>, "filename" | "settings"> & {
  readonly sourceCode: { readonly ast: { readonly body: readonly unknown[] } }
}

const tester = plainTester()
const COMPONENT = at("apps/web/src/components/leaves/Badge/index.tsx")
const STYLES = at("apps/web/src/components/leaves/Badge/classNames.ts")
const PACKAGE_LEAF = at("packages/app-ui/src/leaves/Badge/index.tsx")
const NOT_A_COMPONENT = at("apps/web/src/modules/components/Badge.tsx")

test("exports every classNames rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule.meta && rule.create, `${name} is not an ESLint rule`)
})

test("reads sourceCode from the ESLint 10 rule context", () => {
  // A minimal ESLint 10 context carrying filename, settings, and sourceCode with an empty program.
  const context: ReadSourceContext = {
    filename: COMPONENT,
    settings: { starci: { hfs: fixtureHfs() } },
    sourceCode: { ast: { body: [] } },
  }
  const listeners = noInlineClassName.create(context as Context<"inline", []>)

  assert.equal(typeof listeners.JSXAttribute, "function")
})

test("component JSX consumes imported class names", () => {
  assert.doesNotThrow(() => {
  tester.run("no-inline-class-name", noInlineClassName, {
    valid: [
      // `gap-2` has to go wherever it stands: `no-spacing-utility` is the one finding
      { filename: COMPONENT, code: "const C = () => <div className=\"flex gap-2\" />" },
      { filename: COMPONENT, code: "import { badgeClassName } from './classNames'; const C = () => <div className={badgeClassName} />" },
      { filename: COMPONENT, code: "import { getBadgeClassName } from './classNames'; const C = (props) => <div className={getBadgeClassName(props.tone)} />" },
      { filename: COMPONENT, code: "import * as badgeClasses from './classNames'; const C = (props) => <div className={badgeClasses.getBadgeClassName(props.tone)} />" },
      { filename: COMPONENT, code: "import { badgeClassNames } from './classNames'; const C = (props) => <div className={badgeClassNames[props.tone]} />" },
      { filename: COMPONENT, code: "import { badgeClassName, getBadgeClassName } from './classNames'; const C = (props) => <div className={props.active ? getBadgeClassName(props.tone) : badgeClassName} />" },
      { filename: COMPONENT, code: "import { badgeClassName } from './classNames'; const C = (props) => <div className={props.active && badgeClassName} />" },
      { filename: COMPONENT, code: "import { badgeClassName } from './classNames'; const C = (props) => <div className={props.active ? badgeClassName : undefined} />" },
      // a folder named components inside a module is not a component owner
      { filename: NOT_A_COMPONENT, code: "const C = () => <div className=\"flex gap-2\" />" },
      // a file no slot owns is not judged by a folder-name rule
      { filename: at("apps/web/src/components/overlays/Modal/index.tsx"), code: "const C = () => <div className=\"flex\" />" },
      { filename: PACKAGE_LEAF, code: "import { badgeClassName } from './classNames'; const C = () => <div className={badgeClassName} />" },
    ],
    invalid: [
      { filename: COMPONENT, code: "const C = () => <div className=\"flex items-center\" />", errors: [{ messageId: "inline" }] },
      // a shared package leaf is a component layer too
      { filename: PACKAGE_LEAF, code: "const C = () => <div className=\"flex items-center\" />", errors: [{ messageId: "inline" }] },
      { filename: COMPONENT, code: "const C = () => <div className={cn(\"flex\", active && \"bg-success\")} />", errors: [{ messageId: "inline" }] },
      { filename: COMPONENT, code: "const C = () => <div className={badgeClassName} />", errors: [{ messageId: "inline" }] },
      { filename: COMPONENT, code: "import { otherClassName } from './otherStyles'; const C = () => <div className={otherClassName} />", errors: [{ messageId: "inline" }] },
      { filename: COMPONENT, code: "const C = (props) => <div className={getBadgeClassName(props.tone)} />", errors: [{ messageId: "inline" }] },
      { filename: COMPONENT, code: "import { getBadgeClassName } from './otherStyles'; const C = (props) => <div className={getBadgeClassName(props.tone)} />", errors: [{ messageId: "inline" }] },
      { filename: COMPONENT, code: "import { badgeClassName } from './classNames'; const C = (props) => <div className={props.active ? badgeClassName : 'flex'} />", errors: [{ messageId: "inline" }] },
    ],
  })

  })
})

test("a cn value of a classNames file is exported", () => {
  assert.doesNotThrow(() => {
  tester.run("cn-arguments-are-single-tokens", cnArgumentsAreSingleTokens, {
    valid: [
      // what a token is is the token rules' business: one finding each, never a second one for how it was passed
      { filename: STYLES, code: "export const badgeClassName = cn(\"flex gap-2\")" },
      { filename: STYLES, code: "export const badgeClassName = cn(\"inline-flex\", active ? \"text-success\" : undefined)" },
      { filename: STYLES, code: "export const getBadgeClassName = (active) => cn(active && \"text-success\", active ? \"font-bold\" : undefined)" },
      // a classNames.ts outside a component owner is not judged here
      { filename: at("apps/web/src/modules/components/classNames.ts"), code: "const x = cn(\"flex gap-2\")" },
    ],
    invalid: [
      { filename: STYLES, code: "const privateClassName = cn(\"flex\")", errors: [{ messageId: "unexported" }] },
    ],
  })

  })
})
