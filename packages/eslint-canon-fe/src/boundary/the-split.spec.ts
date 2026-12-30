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
import { at, slotTester } from "../../fixtures/typed/tester.ts"
import { connectedBlockHasPresentationalTwin, presentationalPurity, rules } from "./the-split.ts"

const tester = slotTester()

const DRAWING = at("apps/web/src/components/blocks/dashboard/SummaryCard/component.tsx")
const CONNECTED = at("apps/web/src/components/blocks/dashboard/SummaryCard/index.tsx")
const HOOK = at("apps/web/src/hooks/swr/api/graphql/queries/useQueryMySummaryCardSwr.ts")
const NOT_A_BLOCK = at("apps/web/src/modules/components/blocks/SummaryCard/index.tsx")
const NOT_A_DRAWING = at("apps/web/src/modules/components/blocks/SummaryCard/component.tsx")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/fe/function/split-unit.yaml: the drawing half receives everything and asks for nothing", () => {
  assert.doesNotThrow(() => tester.run("presentational-purity", presentationalPurity, {
    valid: [
      { filename: DRAWING, code: "const E = (input) => input.props.label" },
      // deciding how a settled situation LOOKS is exactly this file's job
      { filename: DRAWING, code: "const isLoading = input.state === \"pending\"" },
      // the connected half is supposed to reach for the world
      { filename: CONNECTED, code: "const quest = useQueryMySummaryCardSwr()" },
      { filename: CONNECTED, code: "const t = useTranslations(\"quest\")" },
      { filename: CONNECTED, code: "import type { QuestView } from \"@/hooks/quest\"" },
      // the drawing half declares its atom types itself, or reads them from modules/types
      { filename: DRAWING, code: "import type { QuestView } from \"@/modules/types\"" },
      // and so is a hook
      { filename: HOOK, code: "const data = useSWR(key, fetcher)" },
      // a call that merely looks similar is not reaching for anything
      { filename: DRAWING, code: "const rows = useMemo(() => build(input), [input])" },
      { filename: DRAWING, code: "const p = usePlatform()\nconst s = useFormStatus()" },
      // a `component.tsx` that no slot owns is not a drawing half
      { filename: NOT_A_DRAWING, code: "const q = useQueryMySummaryCardSwr()" },
      // the pure half is not the drawing role of another owner's entry
      { filename: at("apps/web/src/components/blocks/dashboard/SummaryCard/classNames.ts"), code: "const t = useTranslations(\"quest\")" },
    ],
    invalid: [
      { filename: DRAWING, code: "const q = useQueryMySummaryCardSwr()", errors: [{ messageId: "reaches" }] },
      // a hook-derived type ties the drawing half to the world as surely as the call
      { filename: DRAWING, code: "import type { useQuestView } from \"@/hooks/quest\"", errors: [{ messageId: "hookType" }] },
      { filename: DRAWING, code: "import type { QuestView } from \"@/hooks\"", errors: [{ messageId: "hookType" }] },
      { filename: DRAWING, code: "import { useQuestView } from \"@/hooks/quest\"", errors: [{ messageId: "hookType" }] },
      { filename: DRAWING, code: "const t = useTranslations(\"quest\")", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const l = useLocale()", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const r = queryResolveRoute({ request })", errors: [{ messageId: "reaches" }] },
      // the data, form, state, socket and toast hooks of the front-end stack reach for the world too
      { filename: DRAWING, code: "const m = useMutateClaimSummaryCardRewardSwr()", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const u = usePostUploadSwr()", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const form = useContactForm()", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const form = useFormContext()", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const dispatch = useAppDispatch()", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const n = useCartStore((state) => state.count)", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const chat = useCommunityChatSocketIo()", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const enroll = useEnrollWithToast()", errors: [{ messageId: "reaches" }] },
      { filename: DRAWING, code: "const { data } = useQuery(QUERY_PROJECT)", errors: [{ messageId: "reaches" }] },
      // every owner that splits has a drawing half: a feature page and a shared-package leaf too
      { filename: at("apps/web/src/features/pages/Home/component.tsx"), code: "const l = useLocale()", errors: [{ messageId: "reaches" }] },
      { filename: at("packages/app-ui/src/leaves/Badge/component.tsx"), code: "const l = useLocale()", errors: [{ messageId: "reaches" }] },
    ],
  }))
})

test("contexts/code/fe/function/connected-half.yaml: a connected block renders only its exact pure twin", () => {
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
