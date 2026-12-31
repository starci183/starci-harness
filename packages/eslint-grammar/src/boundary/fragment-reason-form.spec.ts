/**
 * Positive and negative specs for `fragment-reason-form` (Discipline 6 / Law 8).
 *
 *   node --test src/boundary/fragment-reason-form.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import {
  FRAGMENT_REASON,
  fragmentReasonForm,
  isValidFragmentReason,
  recommended,
  rules as fragmentReasonFormRules,
} from "./fragment-reason-form.ts"

const BLOCK = at("apps/landing/src/components/blocks/SiteDemoChatGpt/index.tsx")
const SCRIPT = at("scripts/render.tsx")
const CORE_IMPORT = "import { Fragment } from \"@starci/grammar/core\"\n"
const COMMON_IMPORT = "import { Fragment } from \"@starci/grammar/common\"\n"
const ALIAS_IMPORT = "import { Fragment as GrammarFragment } from \"@starci/grammar/common\"\n"
const NS_IMPORT = "import * as G from \"@starci/grammar/core\"\n"

test("fragment-reason-form is recommended at error level", () => {
  assert.deepEqual(Object.keys(fragmentReasonFormRules), ["fragment-reason-form"])
  assert.deepEqual(recommended, { "starci-grammar/fragment-reason-form": "error" })
})

test("isValidFragmentReason accepts only `external: <product>` and `own: <thing>` strings", () => {
  for (const ok of [
    "external: ChatGPT",
    "external: Claude",
    "external: Claude and ChatGPT",
    "external: Zalo",
    "external: phone OS",
    "external: phone apps",
    "external: phone CRM app",
    "external: phone finance app",
    "external: third-party tools",
    "external: Tiptap",
    "external: Monaco",
    "external: Monaco DiffEditor",
    "own: seat map of the hall",
  ]) {
    assert.equal(isValidFragmentReason(ok), true, ok)
    assert.match(ok, FRAGMENT_REASON)
  }

  for (const bad of [
    "",
    "   ",
    "external:",
    "external: ",
    "external:  ChatGPT",
    "external: ChatGPT ",
    " external: ChatGPT",
    "external: x",
    "external: -ChatGPT",
    "External: ChatGPT",
    "own:",
    "own: x",
    "Own: seat map",
    "own: chart; needs Grammar: Chart",
    "needs Grammar: VideoPlayer",
    "external: ChatGPT; needs Grammar: ProductFrame",
    "demo phone app screen drawn inside a Remotion reel",
    "workflow graph editor",
  ]) {
    assert.equal(isValidFragmentReason(bad), false, bad)
  }
})

test("fragment-reason-form: positive and negative JSX cases (including aliased and namespace imports)", () => {
  const published = fragmentReasonFormRules["fragment-reason-form"]
  assert.ok(published)

  slotTester().run("fragment-reason-form", published, {
    valid: [
      // Standard imports from @starci/grammar/core and @starci/grammar/common
      { filename: BLOCK, code: CORE_IMPORT + "export const A = () => <Fragment reason=\"external: ChatGPT\"><div /></Fragment>" },
      { filename: BLOCK, code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"external: Claude\"><div /></Fragment>" },
      { filename: BLOCK, code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"external: Zalo\"><div /></Fragment>" },
      { filename: BLOCK, code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"external: phone apps\"><div /></Fragment>" },
      // Expression container with static string literal or static template literal
      { filename: BLOCK, code: CORE_IMPORT + "export const A = () => <Fragment reason={\"external: Tiptap\"}><div /></Fragment>" },
      { filename: BLOCK, code: CORE_IMPORT + "export const A = () => <Fragment reason={`external: Monaco DiffEditor`}><div /></Fragment>" },
      // Aliased import (`GrammarFragment`) and namespace import (`G.Fragment`)
      { filename: BLOCK, code: ALIAS_IMPORT + "export const A = () => <GrammarFragment reason=\"external: Claude and ChatGPT\"><div /></GrammarFragment>" },
      { filename: BLOCK, code: NS_IMPORT + "export const A = () => <G.Fragment reason=\"external: phone OS\"><div /></G.Fragment>" },
      { filename: BLOCK, code: CORE_IMPORT + "export const A = () => <Fragment reason=\"own: seat map of the hall\"><div /></Fragment>" },
      // React Fragment, shorthand <>, and non-Grammar local Fragment are not judged
      { filename: BLOCK, code: "import { Fragment } from \"react\"\nexport const A = () => <Fragment><div /></Fragment>" },
      { filename: BLOCK, code: "export const A = () => <><div /></>" },
      { filename: BLOCK, code: "const Fragment = (p: { readonly reason?: string }) => null\nexport const A = () => <Fragment reason=\"needs Grammar: Foo\" />" },
      // Non-product script is out of scope
      { filename: SCRIPT, code: CORE_IMPORT + "export const A = () => <Fragment reason=\"needs Grammar: Foo\" />" },
    ],
    invalid: [
      // Forbidden "needs Grammar" reasons (direct, aliased, namespace, sneaky external+needs Grammar)
      {
        filename: BLOCK,
        code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"needs Grammar: VideoPlayer\"><div /></Fragment>",
        errors: [{ messageId: "needsGrammar" }],
      },
      {
        filename: BLOCK,
        code: ALIAS_IMPORT + "export const A = () => <GrammarFragment reason=\"a chain of stages; needs Grammar: Chain\"><div /></GrammarFragment>",
        errors: [{ messageId: "needsGrammar" }],
      },
      {
        filename: BLOCK,
        code: NS_IMPORT + "export const A = () => <G.Fragment reason=\"external: ChatGPT; needs Grammar: ProductFrame\"><div /></G.Fragment>",
        errors: [{ messageId: "needsGrammar" }],
      },
      // Non-external prose reasons (demos, layout, tap targets, empty)
      {
        filename: BLOCK,
        code: CORE_IMPORT + "export const A = () => <Fragment reason=\"demo\"><div /></Fragment>",
        errors: [{ messageId: "invalidForm" }],
      },
      {
        filename: BLOCK,
        code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"\"><div /></Fragment>",
        errors: [{ messageId: "invalidForm" }],
      },
      {
        filename: BLOCK,
        code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"   \"><div /></Fragment>",
        errors: [{ messageId: "invalidForm" }],
      },
      {
        filename: BLOCK,
        code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"external:\"><div /></Fragment>",
        errors: [{ messageId: "invalidForm" }],
      },
      {
        filename: BLOCK,
        code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"external:  \"><div /></Fragment>",
        errors: [{ messageId: "invalidForm" }],
      },
      {
        filename: BLOCK,
        code: ALIAS_IMPORT + "export const A = () => <GrammarFragment reason=\"a step of the landing demo run graph\"><div /></GrammarFragment>",
        errors: [{ messageId: "invalidForm" }],
      },
      // Missing, dynamic, interpolated, or spread reason
      {
        filename: BLOCK,
        code: CORE_IMPORT + "export const A = () => <Fragment><div /></Fragment>",
        errors: [{ messageId: "nonLiteral" }],
      },
      {
        filename: BLOCK,
        code: CORE_IMPORT + "export const A = (p: { readonly why: string }) => <Fragment reason={p.why}><div /></Fragment>",
        errors: [{ messageId: "nonLiteral" }],
      },
      {
        filename: BLOCK,
        code: CORE_IMPORT + "export const A = (name: string) => <Fragment reason={`external: ${name}`}><div /></Fragment>",
        errors: [{ messageId: "nonLiteral" }],
      },
      {
        filename: BLOCK,
        code: CORE_IMPORT + "export const A = (p: { readonly reason: string }) => <Fragment {...p}><div /></Fragment>",
        errors: [{ messageId: "nonLiteral" }],
      },
      {
        filename: BLOCK,
        code: ALIAS_IMPORT + "export const A = () => <GrammarFragment><div /></GrammarFragment>",
        errors: [{ messageId: "nonLiteral" }],
      },
      // Nested Fragment inside a valid external Fragment is STILL judged (never silenced by outer Fragment)
      {
        filename: BLOCK,
        code: COMMON_IMPORT + "export const A = () => <Fragment reason=\"external: ChatGPT\"><Fragment reason=\"needs Grammar: Badge\"><span /></Fragment></Fragment>",
        errors: [{ messageId: "needsGrammar" }],
      },
    ],
  })

  // Direct export sanity check matches published rule
  assert.equal(published, fragmentReasonForm)
})
