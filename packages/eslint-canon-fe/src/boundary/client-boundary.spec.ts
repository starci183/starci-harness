/**
 * Twin tests for the client-boundary rule (HFS `fe-client-boundary`).
 *
 *   node --test src/boundary/client-boundary.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester, typedTester } from "../../fixtures/typed/tester.ts"
import {
  clientNoServerImport,
  noServerAction,
  noDangerousHtml,
  responseCookieAttributes,
  rules,
} from "./client-boundary.ts"


const slots = slotTester()

const DIRECTIVE = "\"use client\"\nexport const X = () => null"
const OVERLAY = '"use client"\nexport const Confirm = () => null'
const OVERLAY_HOST = 'import { Confirm } from "../../overlays/Confirm"\nexport const Home = () => <Confirm />'

test("every rule this law declares is a rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("contexts/code/fe/boundaries/client-files.yaml: a client component imports nothing that exists only on the server", () => {
  assert.doesNotThrow(() => {
  const CLIENT = at("apps/web/src/components/blocks/Feed/index.tsx")
  slots.run("client-no-server-import", clientNoServerImport, {
    valid: [
      { filename: CLIENT, code: '"use client"\nimport { useState } from "react"' },
      { filename: CLIENT, code: '"use client"\nimport useSWR from "swr"\nimport { useQueryProjectsSwr } from "@/hooks/swr"' },
      // an operation of modules/api runs in the browser through its SWR hook
      { filename: CLIENT, code: '"use client"\nimport { queryProjects } from "@/modules/api/graphql/queries/query-projects"' },
      { filename: CLIENT, code: '"use client"\nimport type { Headers } from "next/headers"' },
      // a server component may import all of it
      { filename: at("apps/web/src/features/pages/Home/index.tsx"), code: 'import { headers } from "next/headers"\nimport { getTranslations } from "next-intl/server"' },
      { filename: at("apps/web/src/features/pages/Home/index.tsx"), code: 'import "server-only"' },
      { filename: at("apps/web/src/features/pages/Home/index.tsx"), code: `${OVERLAY_HOST}\nimport { getTranslations } from "next-intl/server"` },
      { filename: at("apps/web/src/features/layouts/Shell/index.tsx"), code: OVERLAY_HOST.replace("Home", "Shell") },
      { filename: at("apps/web/src/features/overlays/Confirm/index.tsx"), code: OVERLAY },
      // a file named like a reader is not server code by its name
      { filename: CLIENT, code: '"use client"\nimport { readLocal } from "@/modules/storage/read-local"' },
    ],
    invalid: [
      { filename: CLIENT, code: '"use client"\nimport "server-only"', errors: [{ messageId: "server" }] },
      { filename: CLIENT, code: '"use client"\nimport { cookies } from "next/headers"', errors: [{ messageId: "server" }] },
      { filename: CLIENT, code: '"use client"\nimport fs from "node:fs"', errors: [{ messageId: "server" }] },
      { filename: CLIENT, code: '"use client"\nimport { getTranslations } from "next-intl/server"', errors: [{ messageId: "server" }] },
      { filename: CLIENT, code: '"use client"\nimport { NextResponse } from "next/server"', errors: [{ messageId: "server" }] },
      { filename: CLIENT, code: '"use client"\nimport { join } from "path"', errors: [{ messageId: "server" }] },
      { filename: at("apps/web/src/features/overlays/Confirm/index.tsx"), code: `${OVERLAY}\nimport { cookies } from "next/headers"`, errors: [{ messageId: "server" }] },
    ],
  })

  })
})

test("contexts/code/fe/architecture/no-api.yaml: the front end holds no Server Action", () => {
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

test("contexts/hfs/rule/fe/fe-client-boundary.yaml: raw HTML only on a script", () => {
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

const cookieTester = typedTester()
const ROUTE = at("apps/web/src/app/health/live/route.ts")
const SESSION = [
  'import { NextResponse } from "next/server"',
  'import { cookies } from "next/headers"',
  "declare const secureFlag: boolean",
  'export const SESSION_OPTIONS = { httpOnly: true, sameSite: "lax", path: "/", secure: secureFlag } as const',
  "",
].join("\n")

test("contexts/code/fe/boundaries/cookie.yaml: a written cookie states httpOnly and is secure and same-site", () => {
  assert.doesNotThrow(() => {
  cookieTester.run("response-cookie-attributes", responseCookieAttributes, {
    valid: [
      { filename: ROUTE, code: `${SESSION}const response = NextResponse.json({ ok: true })\nresponse.cookies.set("app-session", "t", SESSION_OPTIONS)` },
      // clearing keeps the attributes through a spread of the as-const constant
      { filename: ROUTE, code: `${SESSION}const response = NextResponse.json({ ok: true })\nresponse.cookies.set("app-session", "", { ...SESSION_OPTIONS, maxAge: 0 })` },
      // the object form, and a function writing through cookies()
      { filename: ROUTE, code: `${SESSION}const response = NextResponse.json({ ok: true })\nresponse.cookies.set({ name: "app-session", value: "t", ...SESSION_OPTIONS })` },
      { filename: ROUTE, code: `${SESSION}export const signOut = async () => { (await cookies()).set("app-session", "", { ...SESSION_OPTIONS, maxAge: 0 }) }` },
      // a preference page script must read states httpOnly false on purpose
      { filename: ROUTE, code: `${SESSION}NextResponse.json({ ok: true }).cookies.set("display", "compact", { httpOnly: false, sameSite: "lax", secure: secureFlag, path: "/" })` },
      // deleting is not writing, and a set on another type is not a cookie write
      { filename: ROUTE, code: `${SESSION}NextResponse.json({ ok: true }).cookies.delete("app-session")` },
      { filename: ROUTE, code: `${SESSION}const store = new Map<string, string>()\nstore.set("app-session", "t")` },
    ],
    invalid: [
      { filename: ROUTE, code: `${SESSION}NextResponse.json({ ok: true }).cookies.set("app-session", "t")`, errors: [{ messageId: "attributes" }] },
      { filename: ROUTE, code: `${SESSION}NextResponse.json({ ok: true }).cookies.set("app-session", "t", { secure: true, sameSite: "lax" })`, errors: [{ messageId: "attributes", data: { missing: "`httpOnly` stated as `true` or `false`" } }] },
      { filename: ROUTE, code: `${SESSION}NextResponse.json({ ok: true }).cookies.set("app-session", "t", { httpOnly: true, sameSite: "none", secure: true })`, errors: [{ messageId: "attributes", data: { missing: '`sameSite: "lax"` or `"strict"`' } }] },
      { filename: ROUTE, code: `${SESSION}NextResponse.json({ ok: true }).cookies.set("app-session", "t", { httpOnly: true, sameSite: "strict", secure: false })`, errors: [{ messageId: "attributes", data: { missing: "`secure`" } }] },
      // a flag that is only a boolean is not provably httpOnly
      { filename: ROUTE, code: `${SESSION}declare const flag: boolean\nNextResponse.json({ ok: true }).cookies.set("app-session", "t", { ...SESSION_OPTIONS, httpOnly: flag })`, errors: [{ messageId: "attributes" }] },
      { filename: ROUTE, code: `${SESSION}export const signIn = async () => { (await cookies()).set({ name: "app-session", value: "t" }) }`, errors: [{ messageId: "attributes" }] },
    ],
  })

  })
})
