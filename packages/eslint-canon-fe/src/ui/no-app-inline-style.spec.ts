/**
 * Discipline 5 (A06-02): no inline JSX `style`, no imperative DOM style mutation, and no raw colour
 * literals in app TS/TSX — active everywhere, including inside `<Fragment>`.
 *
 *   node --test src/ui/no-app-inline-style.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../fixtures/typed/tester.ts"
import { recommended as publishedRecommended, rules as publishedRules } from "../index.ts"
import { noAppInlineStyle, recommended, rules } from "./no-app-inline-style.ts"

const tester = slotTester()
const BLOCK = at("apps/landing/src/components/blocks/SiteDemoChatGpt/index.tsx")
const CLASS_NAMES = at("apps/landing/src/components/blocks/SiteDemoChatGpt/classNames.ts")
const OVERLAY = at("packages/app-ui/src/branches/LandingSiteHomeToolReelOverlays/component.tsx")
const GRAMMAR = 'import { Fragment, PageContainer, Badge } from "@starci/grammar/common"\n'

test("no-app-inline-style is published at error level and not exempted inside Fragment", () => {
  assert.equal(typeof rules["no-app-inline-style"]?.create, "function")
  assert.equal(recommended["starci-fe/no-app-inline-style"], "error")
  assert.equal(publishedRecommended["starci-fe/no-app-inline-style"], "error")
  assert.equal(publishedRules["no-app-inline-style"], noAppInlineStyle)
})

test("A06-02: bans JSX style={...} everywhere (including coordinates and inside <Fragment>)", () => {
  assert.doesNotThrow(() =>
    tester.run("no-app-inline-style", publishedRules["no-app-inline-style"]!, {
      valid: [
        { filename: BLOCK, code: `${GRAMMAR}export const A = () => <div data-step="typing" className="site-demo-chatgpt" />` },
        { filename: BLOCK, code: `${GRAMMAR}export const A = () => <Badge tone="success">Done</Badge>` },
        {
          filename: BLOCK,
          code: `${GRAMMAR}export const A = () => <Fragment reason="external: ChatGPT"><div data-step="typing" className="site-demo-chatgpt" /></Fragment>`,
        },
        // Intl.NumberFormat / plain JS objects with a `style` key are NOT JSX attributes
        {
          filename: BLOCK,
          code: 'export const fmt = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n)',
        },
      ],
      invalid: [
        // Plain HTML element inline style
        {
          filename: BLOCK,
          code: 'export const A = () => <div style={{ display: "flex" }} />',
          errors: [{ messageId: "jsxStyle" }],
        },
        // Coordinate inline style (Discipline 5: no coordinate exceptions)
        {
          filename: BLOCK,
          code: 'export const A = () => <div style={{ position: "absolute", left: 10, top: 20, width: 300, height: 200 }} />',
          errors: [{ messageId: "jsxStyle" }],
        },
        // Scenario 4: overriding Grammar CSS variable via style on a frame
        {
          filename: BLOCK,
          code: `${GRAMMAR}const INSET = { "--grammar-page-inset": "1.5rem" }\nexport const A = () => <PageContainer style={INSET} />`,
          errors: [{ messageId: "jsxStyle" }],
        },
        // Inside <Fragment> — MUST STILL FAIL (Discipline 5)
        {
          filename: BLOCK,
          code: `${GRAMMAR}export const A = () => <Fragment reason="external: ChatGPT"><div style={{ transform: "scale(0.8)" }} /></Fragment>`,
          errors: [{ messageId: "jsxStyle" }],
        },
        // Spread object carrying `style`
        {
          filename: BLOCK,
          code: 'export const A = () => <div {...{ style: { opacity: 0.5 } }} />',
          errors: [{ messageId: "jsxStyle" }],
        },
      ],
    }),
  )
})

test("A06-02: bans imperative DOM style mutation (Scenario 10)", () => {
  assert.doesNotThrow(() =>
    tester.run("no-app-inline-style", publishedRules["no-app-inline-style"]!, {
      valid: [
        // Reading style or computed style is not a mutation
        { filename: OVERLAY, code: "export const read = (el: HTMLElement) => el.style.visibility" },
        { filename: OVERLAY, code: "export const read2 = (el: HTMLElement) => getComputedStyle(el).color" },
        // Driving state via data-* attributes is the sanctioned pattern
        { filename: OVERLAY, code: 'export const mark = (el: HTMLElement) => { el.setAttribute("data-step", "lift"); el.dataset.carried = "true" }' },
        // Plain object property named `style` (not `el.style.<prop>`)
        { filename: OVERLAY, code: 'export const cfg = () => { const opts = { style: "currency" }; opts.style = "percent"; return opts }' },
      ],
      invalid: [
        // Scenario 10 exact pattern
        {
          filename: OVERLAY,
          code: 'export const hide = (card: HTMLElement) => { card.style.visibility = "hidden" }',
          errors: [{ messageId: "domStyleMutation" }],
        },
        // Computed property mutation
        {
          filename: OVERLAY,
          code: 'export const set = (el: HTMLElement) => { el.style["opacity"] = "0" }',
          errors: [{ messageId: "domStyleMutation" }],
        },
        // Non-null assertion / type assertion wrapper
        {
          filename: OVERLAY,
          code: 'export const move = (ref: { current: HTMLElement | null }) => { ref.current!.style.transform = "translateY(4px)" }',
          errors: [{ messageId: "domStyleMutation" }],
        },
        // cssText mutation
        {
          filename: OVERLAY,
          code: 'export const raw = (el: HTMLElement) => { el.style.cssText = "display: none" }',
          errors: [{ messageId: "domStyleMutation" }],
        },
        // setProperty / removeProperty
        {
          filename: OVERLAY,
          code: 'export const prop = (el: HTMLElement) => { el.style.setProperty("--x", "1") }',
          errors: [{ messageId: "domStyleMethod" }],
        },
        {
          filename: OVERLAY,
          code: 'export const rm = (el: HTMLElement) => { el.style.removeProperty("visibility") }',
          errors: [{ messageId: "domStyleMethod" }],
        },
        // setAttribute("style", ...)
        {
          filename: OVERLAY,
          code: 'export const attr = (el: HTMLElement) => { el.setAttribute("style", "visibility: hidden") }',
          errors: [{ messageId: "domStyleMethod" }],
        },
        // Object.assign(el.style, ...)
        {
          filename: OVERLAY,
          code: 'export const assign = (el: HTMLElement) => { Object.assign(el.style, { visibility: "hidden" }) }',
          errors: [{ messageId: "domStyleMethod" }],
        },
      ],
    }),
  )
})

test("A06-02: bans raw colour literals and Tailwind arbitrary hex utilities everywhere (including inside <Fragment>)", () => {
  assert.doesNotThrow(() =>
    tester.run("no-app-inline-style", publishedRules["no-app-inline-style"]!, {
      valid: [
        // Semantic tokens and classes
        { filename: BLOCK, code: 'export const CLS = "text-muted bg-surface-secondary border-separator"' },
        { filename: BLOCK, code: 'export const TOKEN = "var(--accent)"' },
        // URL fragments and IDs (including hex-like words like #cafe, #feed, #add)
        { filename: BLOCK, code: 'export const A = () => <a href="#cafe">Cafe</a>' },
        { filename: BLOCK, code: 'export const A = () => <section id="#feed" aria-labelledby="#add" />' },
        { filename: BLOCK, code: 'export const LINK = "https://example.com/docs#dead"' },
        { filename: BLOCK, code: 'export const PATH = "/docs/#beef"' },
        // data: URI
        { filename: BLOCK, code: 'export const ICON = "data:image/svg+xml,<svg fill=\'#fff\'/>"' },
        // Longer hash or non-hex identifier
        { filename: BLOCK, code: 'export const HASH = "#pricing-section"' },
        { filename: BLOCK, code: 'export const LONG = "#1234567890ab"' },
      ],
      invalid: [
        // Scenario 8: hex constants in TSX
        {
          filename: BLOCK,
          code: 'const INK = "#0d0d0d"',
          errors: [{ messageId: "rawColor" }],
        },
        // 3-digit, 4-digit, 8-digit hex
        {
          filename: BLOCK,
          code: 'const SHORT = "#fff"',
          errors: [{ messageId: "rawColor" }],
        },
        {
          filename: BLOCK,
          code: 'const ALPHA4 = "#fff8"',
          errors: [{ messageId: "rawColor" }],
        },
        {
          filename: BLOCK,
          code: 'const ALPHA8 = "#11223344"',
          errors: [{ messageId: "rawColor" }],
        },
        // Functional colour notations: rgb, rgba, oklch
        {
          filename: BLOCK,
          code: 'const C = "rgb(255, 0, 0)"',
          errors: [{ messageId: "rawColor" }],
        },
        {
          filename: BLOCK,
          code: 'const C = "oklch(0.65 0.2 25)"',
          errors: [{ messageId: "rawColor" }],
        },
        // Scenario 7: template literal rgba(...)
        {
          filename: BLOCK,
          code: 'export const bg = (look: number) => `rgba(23,23,23,${String(0.4 * look)})`',
          errors: [{ messageId: "rawColor" }],
        },
        // Scenario 8 trap: Tailwind arbitrary hex utility inside <Fragment>
        {
          filename: BLOCK,
          code: `${GRAMMAR}export const A = () => <Fragment reason="external: ChatGPT"><div className="text-[#0d0d0d]" /></Fragment>`,
          errors: [{ messageId: "arbitraryColor" }],
        },
        {
          filename: CLASS_NAMES,
          code: 'export const BG = "bg-[#fff] border-[#e5e5e5]/50"',
          errors: [{ messageId: "arbitraryColor" }],
        },
      ],
    }),
  )
})
