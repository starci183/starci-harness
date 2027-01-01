/** Specs of `no-public-frame-css-props`: a named variant passes, a CSS prop is refused. */
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { noPublicFrameCssProps } from "./css-props.ts"

const BRANCH = at("apps/web/src/components/branches/SurfaceCard/index.tsx")
const LEAF = at("packages/app-ui/src/leaves/Stack/index.tsx")

test("no-public-frame-css-props: a component offers variants, never CSS", () => {
  plainTester().run("no-public-frame-css-props", noPublicFrameCssProps, {
    valid: [
      { filename: BRANCH, code: "type SurfaceCardProps = { readonly tone: 'quiet' | 'loud' }" },
      { filename: LEAF, code: "type StackProps = { readonly gap: 'tight' | 'wide' }" },
      { filename: BRANCH, code: "type SurfaceCardProps = Pick<Base, 'tone'>" },
      { filename: BRANCH, code: "interface CardButton { readonly label: string; readonly style: 'primary' | 'danger' }" },
      { filename: at("apps/web/src/modules/site/theme.ts"), code: "type Theme = { readonly className: string }" },
    ],
    invalid: [
      { filename: BRANCH, code: "interface SurfaceCardProps { readonly titleClassName?: string }", errors: [{ messageId: "css" }] },
      { filename: BRANCH, code: "type SurfaceCardProps = { readonly gap: string }", errors: [{ messageId: "css" }] },
      { filename: LEAF, code: "type StackProps = { readonly style?: 'primary' | CSSProperties }", errors: [{ messageId: "css" }] },
      { filename: LEAF, code: "type StackProps = { readonly style?: string }", errors: [{ messageId: "css" }] },
      { filename: LEAF, code: "type StackProps = { readonly style?: CSSProperties }", errors: [{ messageId: "css" }] },
      { filename: BRANCH, code: "type SurfaceCardProps = Omit<Base, 'className' | 'tone'>", errors: [{ messageId: "css" }] },
    ],
  })
})
