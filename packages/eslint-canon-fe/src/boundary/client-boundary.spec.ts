/**
 * Twin tests for the client-boundary rule (HFS `fe-client-boundary`).
 *
 *   node --test src/boundary/client-boundary.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { noServerAction, noDangerousHtml, rules } from "./client-boundary.ts"

const slots = plainTester()

const DIRECTIVE = "\"use client\"\nexport const X = () => null"

test("every rule this law declares is a rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("contexts/code/fe.md: the front end holds no Server Action", () => {
  assert.doesNotThrow(() => {
  slots.run("no-server-action", noServerAction, {
    valid: [
      { filename: at("apps/web/src/modules/api/graphql/mutations/mutation-enroll.ts"), code: "export const mutationEnroll = () => 1" },
      // a string that merely reads like the directive is not one
      { filename: at("apps/web/src/hooks/project/useProject.ts"), code: "const s = \"use server\"\nexport const useProject = () => s" },
      { filename: at("apps/web/src/hooks/project/useProject.ts"), code: "export const useProject = () => { const s = 1; \"use server\"; return s }" },
      { filename: at("apps/web/src/components/blocks/Feed/index.tsx"), code: DIRECTIVE },
    ],
    invalid: [
      { filename: at("apps/web/src/features/onboarding/actions.ts"), code: "\"use server\"\nexport const save = async () => 1", errors: [{ messageId: "action" }] },
      { filename: at("apps/web/src/modules/orders/actions.ts"), code: "\"use strict\"\n\"use server\"\nexport const save = async () => 1", errors: [{ messageId: "action" }] },
      // the function-level form, in a declaration, an expression and an arrow
      { filename: at("apps/web/src/components/blocks/Feed/index.tsx"), code: "export async function save() { \"use server\"; return 1 }", errors: [{ messageId: "action" }] },
      { filename: at("apps/web/src/features/pages/Home/index.tsx"), code: "const save = async function () { \"use server\" }", errors: [{ messageId: "action" }] },
      { filename: at("apps/web/src/app/[locale]/page.tsx"), code: "const save = async () => { \"use server\" }", errors: [{ messageId: "action" }] },
    ],
  })

  })
})

test("packages/hfs/catalog/rule/fe/fe-client-boundary.yaml: raw HTML only on a script", () => {
  assert.doesNotThrow(() => {
  slots.run("no-dangerous-html", noDangerousHtml, {
    valid: [
      { code: "const A = () => <script type=\"application/ld+json\" dangerouslySetInnerHTML={{ __html: JSON_LD }} />" },
      { code: "const A = () => <p>{text}</p>" },
    ],
    invalid: [
      { code: "const A = () => <div dangerouslySetInnerHTML={{ __html: html }} />", errors: [{ messageId: "html" }] },
      { code: "const A = () => <Article dangerouslySetInnerHTML={{ __html: html }} />", errors: [{ messageId: "html" }] },
      { code: "const A = () => <span dangerouslySetInnerHTML={{ __html: t('x') }} />", errors: [{ messageId: "html" }] },
    ],
  })

  })
})
