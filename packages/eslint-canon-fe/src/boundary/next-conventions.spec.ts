/**
 * Twin tests for the Next conventions rules (`FE_NEXT_CONVENTIONS`).
 *
 *   node --test src/boundary/next-conventions.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../fixtures/typed/tester.ts"
import {
  htmlLangFromLocale,
  noHardcodedRoute,
  noNativeAnchor,
  noNullSuspenseFallback,
  noSecondI18nStack,
  rules,
} from "./next-conventions.ts"

const tester = slotTester()

test("every rule this law declares is a rule", () => {
  for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("contexts/code/fe/i18n/stack-owner.yaml: next-intl is the only i18n stack", () => {
  assert.doesNotThrow(() => tester.run("no-second-i18n-stack", noSecondI18nStack, {
    valid: [
      { code: "import { useTranslations } from \"next-intl\"" },
      { code: "import { getTranslations } from \"next-intl/server\"" },
      { code: "import { useState } from \"react\"" },
      // an i18n stack the fe-stack catalog forbids by name is fe-stack-import's finding, judged once there
      { code: "import { useTranslation } from \"react-i18next\"" },
      { code: "import i18n from \"i18next\"" },
      { code: "import { useIntl } from \"react-intl\"" },
    ],
    invalid: [
      { code: "import { t } from \"@lingui/core\"", errors: [{ messageId: "stack" }] },
      { code: "import useTranslation from \"next-translate/useTranslation\"", errors: [{ messageId: "stack" }] },
      { code: "import { createI18n } from \"typesafe-i18n\"", errors: [{ messageId: "stack" }] },
    ],
  }))
})

test("contexts/code/fe/i18n/stack-owner.yaml: html lang comes from the locale", () => {
  assert.doesNotThrow(() => tester.run("html-lang-from-locale", htmlLangFromLocale, {
    valid: [
      { code: "const L = ({ locale }) => <html lang={locale}><body /></html>" },
      { code: "const L = () => <html><body /></html>" },
      // a lang attribute on another element is a content-language marker, not the document's
      { code: "const L = () => <span lang=\"en\">hello</span>" },
    ],
    invalid: [
      { code: "const L = () => <html lang=\"en\"><body /></html>", errors: [{ messageId: "lang" }] },
      { code: "const L = () => <html lang={\"vi\"}><body /></html>", errors: [{ messageId: "lang" }] },
      { code: "const L = () => <html lang={`vi`}><body /></html>", errors: [{ messageId: "lang" }] },
    ],
  }))
})

test("contexts/code/fe/boundaries/boundary-files.yaml: a Suspense boundary has a fallback that renders something", () => {
  assert.doesNotThrow(() => tester.run("no-null-suspense-fallback", noNullSuspenseFallback, {
    valid: [
      { code: "const A = () => <Suspense fallback={<Skeleton />}><B /></Suspense>" },
      { code: "const A = () => <React.Suspense fallback={<Skeleton />}><B /></React.Suspense>" },
      { code: "const A = () => <Boundary fallback={null}><B /></Boundary>" },
    ],
    invalid: [
      { code: "const A = () => <Suspense fallback={null}><B /></Suspense>", errors: [{ messageId: "nullFallback" }] },
      { code: "const A = () => <Suspense><B /></Suspense>", errors: [{ messageId: "nullFallback" }] },
      { code: "const A = () => <Suspense fallback={undefined}><B /></Suspense>", errors: [{ messageId: "nullFallback" }] },
      { code: "const A = () => <React.Suspense fallback={null}><B /></React.Suspense>", errors: [{ messageId: "nullFallback" }] },
    ],
  }))
})

test("contexts/code/fe/i18n/navigation.yaml: no hand-drawn anchor for an internal route", () => {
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
      { code: 'const A = () => <a href="https://example.com" target="_blank">x</a>', errors: [{ messageId: "rel" }] },
      { code: 'const A = () => <a href="/x" target="_blank">x</a>', errors: [{ messageId: "internal" }, { messageId: "rel" }] },
    ],
  }))
})

test("contexts/code/fe/i18n/navigation.yaml: a route is built by modules/routes, not written at the call", () => {
  const NAV = at("apps/web/src/components/blocks/Nav/index.tsx")
  assert.doesNotThrow(() => tester.run("no-hardcoded-route", noHardcodedRoute, {
    valid: [
      { filename: NAV, code: "const A = () => <Link href={routes.project(slug)}>x</Link>" },
      { filename: NAV, code: "router.push(routes.home())" },
      { filename: NAV, code: 'const A = () => <Link href="https://example.com">x</Link>' },
      { filename: NAV, code: 'const A = () => <Link href="/">home</Link>' },
      { filename: NAV, code: 'const A = () => <a href="mailto:hi@example.com">x</a>' },
      { filename: NAV, code: 'const a = value.replace("/x", "")' },
      { filename: NAV, code: 'stack.push("/x")' },
      { filename: at("apps/web/src/modules/routes/index.ts"), code: "export const project = (slug) => `/projects/${slug}`" },
      { filename: at("apps/web/src/modules/routes/index.tsx"), code: 'const A = () => <Link href="/projects">x</Link>' },
      { filename: at("apps/admin/src/modules/i18n/navigation.ts"), code: 'redirect("/projects")' },
    ],
    invalid: [
      { filename: NAV, code: 'const A = () => <Link href="/projects">x</Link>', errors: [{ messageId: "route" }] },
      { filename: NAV, code: "const A = () => <Link href={`/projects/${slug}`}>x</Link>", errors: [{ messageId: "route" }] },
      { filename: NAV, code: 'const A = () => <a href="/tasks">x</a>', errors: [{ messageId: "route" }] },
      { filename: NAV, code: 'router.push("/my-app/workspaces/new")', errors: [{ messageId: "route" }] },
      { filename: NAV, code: "router.replace(`/orders/${id}`)", errors: [{ messageId: "route" }] },
      { filename: at("apps/web/src/features/pages/Home/index.tsx"), code: 'redirect("/sign-in")', errors: [{ messageId: "route" }] },
      // a folder named routes that the routes slot does not own gets no exemption
      { filename: at("apps/web/src/components/blocks/routes/index.tsx"), code: 'redirect("/sign-in")', errors: [{ messageId: "route" }] },
    ],
  }))
})
