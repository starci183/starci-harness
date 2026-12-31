/**
 * Twin tests for the split rule.
 *
 *   node --test src/boundary/the-split.spec.ts
 *
 * The scope is a slot role, so the cases that matter are the ones just outside it: the connected
 * half is SUPPOSED to reach for the world, and a rule that widened to every file in a surface
 * folder would forbid the thing it exists to relocate.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { connectedBlockHasPresentationalTwin, rules } from "./the-split.ts"

const tester = plainTester()
const CONNECTED = at("apps/web/src/components/blocks/dashboard/SummaryCard/index.tsx")
const NOT_A_BLOCK = at("apps/web/src/modules/components/blocks/SummaryCard/index.tsx")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/fe.md: a connected block renders only its exact pure twin", () => {
  assert.doesNotThrow(() => tester.run("connected-block-has-presentational-twin", connectedBlockHasPresentationalTwin, {
    valid: [
      {
        filename: CONNECTED,
        code: `
          import { useTranslations } from "next-intl"
          import { SummaryCardBase } from "./component"
          export const SummaryCard = () => {
            const t = useTranslations("quest")
            return <SummaryCardBase state="pending" props={{ label: t("label") }} />
          }
        `,
      },
      {
        filename: CONNECTED,
        code: "export const SummaryCard = ({ props }) => <QuestRows props={props} />",
      },
      // an `index.tsx` that no block owns is not a connected block, whatever its folder is called
      { filename: NOT_A_BLOCK, code: "import { useTranslations } from \"next-intl\"; export const SummaryCard = () => <StatRow label={useTranslations(\"q\")(\"l\")} />" },
      { filename: at("apps/web/src/features/pages/Home/index.tsx"), code: "export const Home = () => <StatRow label={useTranslations(\"q\")(\"l\")} />" },
    ],
    invalid: [
      {
        filename: CONNECTED,
        code: `
          import { useTranslations } from "next-intl"
          export const SummaryCard = () => <StatRow props={{ label: useTranslations("quest")("label") }} />
        `,
        errors: [{ messageId: "missing" }],
      },
      {
        filename: CONNECTED,
        code: `
          import { useTranslations } from "next-intl"
          import { SummaryCardBase } from "./component"
          export const SummaryCard = () => {
            const t = useTranslations("quest")
            return t("empty") ? <EmptyNotice /> : <SummaryCardBase state="ready" props={{ label: t("label") }} />
          }
        `,
        errors: [{ messageId: "bypass" }],
      },
      {
        filename: CONNECTED,
        code: `
          import { useTranslations } from "next-intl"
          import { SummaryCardBase } from "./component"
          export const SummaryCard = () => {
            const t = useTranslations("quest")
            return t("empty")
          }
        `,
        errors: [{ messageId: "unused" }],
      },
      {
        filename: CONNECTED,
        code: `
          import { useTranslations } from "next-intl"
          import { SummaryCardBase } from "./component"
          export const SummaryCard = () => {
            useTranslations("quest")
            return <SummaryCardBase state="pending" props={{ label: "" }} />
          }
          export const SummaryCardMobile = () => SummaryCardBase({ state: "pending", props: { label: "" } })
        `,
        errors: [{ messageId: "called" }],
      },
    ],
  }))
})
