import test from "node:test"
import { plainTester, at } from "../../fixtures/tester.ts"
import { rules as props } from "./props-and-slots.ts"
import { rules as drawing } from "./drawing.ts"
import { rules as split } from "../boundary/the-split.ts"
import { rules as loading } from "../data/loading.ts"
import type { Rule, Rules } from "../lib/rule.ts"

/** The rule a law publishes as `name`; a missing one fails the run. */
const ruleOf = (law: Rules, name: string): Rule => {
  const rule = law[name]
  if (rule === undefined) throw new Error(`no published rule ${name}`)
  return rule
}

// proves: FE_COMPONENT_API
// proves: FE_PURE_REACHES_DATA
// proves: FE_CONNECTED_BLOCK_RENDER_PAIR
const COMPONENT = at("apps/web/src/components/branches/SurfaceCard/index.tsx")
const BLOCK = at("apps/web/src/components/blocks/sales/HandoffBlock/component.tsx")
const INDEX = at("apps/web/src/components/blocks/sales/HandoffBlock/index.tsx")
test(`\`fe-component-api\` accepts canon component surfaces and rejects forbidden props, styling and data reads`, () => {
  const tester = plainTester()
  tester.run("no-inline-parameter-type", ruleOf(props, "no-inline-parameter-type"), {
    valid: [{ code: "const read = (props: P) => props" }],
    invalid: [{ code: "const read = (props: {label: string}) => props.label", errors: [{messageId: "inline"}] }],
  })
  tester.run("public-component-signature", ruleOf(props, "public-component-signature"), {
    valid: [{filename: COMPONENT, code: "export const SurfaceCard = (props: SurfaceCardProps) => <div>{props.children}</div>"}],
    invalid: [{filename: COMPONENT, code: "export const SurfaceCard = ({children}: SurfaceCardProps) => <div>{children}</div>", errors: [{messageId: "parameter"}]}],
  })
  tester.run("no-data-status-shape", ruleOf(drawing, "no-data-status-shape"), {
    valid: [{filename: BLOCK, code: 'export type HandoffBlockShape = "sent" | "returned"'}],
    invalid: [{filename: BLOCK, code: 'export type HandoffBlockShape = "pending"', errors: [{messageId: "status"}]}],
  })
  tester.run("presentational-purity", ruleOf(split, "presentational-purity"), {
    valid: [{filename: BLOCK, code: 'export const X = (props: P) => <div>{props.label}</div>'}],
    invalid: [{filename: BLOCK, code: 'const value = useTranslations("quest")', errors: [{messageId: "reaches"}]}],
  })
  tester.run("connected-block-has-presentational-twin", ruleOf(split, "connected-block-has-presentational-twin"), {
    valid: [{filename: INDEX, code: 'import { useTranslations } from "next-intl"; import { HandoffBlockBase } from "./component"; export const HandoffBlock = () => <HandoffBlockBase props={{label: useTranslations("q")("l")}} />'}],
    invalid: [{filename: INDEX, code: 'import { useTranslations } from "next-intl"; export const HandoffBlock = () => <div>{useTranslations("q")("l")}</div>', errors: [{messageId: "missing"}]}],
  })
  tester.run("no-placeholder-prop", ruleOf(loading, "no-placeholder-prop"), {
    valid: [{filename: BLOCK, code: 'const X = () => <Card isLoading={pending} />'}],
    invalid: [{filename: BLOCK, code: 'const X = () => <Card skeleton={<Rows />} />', errors: [{messageId: "prop"}]}],
  })
  tester.run("no-resting-branch-at-call-site", ruleOf(loading, "no-resting-branch-at-call-site"), {
    valid: [{filename: BLOCK, code: 'const X = () => isLoading ? <Row props={a} /> : <Row props={b} />'}],
    invalid: [{filename: BLOCK, code: 'const X = () => isLoading ? <RowSkeleton /> : <Row props={b} />', errors: [{messageId: "branch"}]}],
  })
})
