/**
 * Twin tests for `no-grammar-internals`: Grammar and HeroUI internal classes, DOM stamps and private custom properties
 * are refused everywhere in app TS/TSX — including inside `<Fragment reason="...">` bodies.
 *
 *   node --test src/boundary/no-grammar-internals.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { rules as publishedRules } from "../index.ts"
import { noGrammarInternals, recommended, rules } from "./no-grammar-internals.ts"

const BLOCK = at("apps/landing/src/components/blocks/SiteFooter/component.tsx")
const CLASS_NAMES = at("apps/landing/src/components/blocks/SiteDemoSetupOffice/classNames.ts")
const OVERLAY = at("apps/landing/src/features/overlays/SiteHomeSetupWays/component.tsx")
const APP_UI = at("packages/app-ui/src/composites/SiteMobileMenu/index.tsx")
const WEB_MODULE = at("apps/web/src/modules/rich-note/pickers.ts")
const WORKSPACE_SHELL = at("packages/workspace-shell/src/layout/styles.ts")
const SCRIPT = at("scripts/render.tsx")
const FRAGMENT_IMPORT = 'import { Fragment } from "@starci/grammar/common"\n'

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["no-grammar-internals"])
  assert.deepEqual(recommended, { "starci-grammar/no-grammar-internals": "error" })
})

test("no-grammar-internals: flags all Grammar/HeroUI internals everywhere, including inside <Fragment>, with 0 false positives", () => {
  // Run through the published rule from `index.ts` to prove it is NOT wrapped in `exemptFragment`.
  const published = publishedRules["no-grammar-internals"]
  assert.ok(published, "no-grammar-internals is published by index.ts")
  assert.equal(published, noGrammarInternals, "no-grammar-internals is not wrapped by exemptFragment")

  slotTester().run("no-grammar-internals", published, {
    valid: [
      // 1. Sanctioned public `starci-type-*` typography role classes in classNames.ts and JSX
      { filename: CLASS_NAMES, code: 'export const TITLE = "starci-type-title-card"\nexport const BODY = "starci-type-body site-hero-copy"' },
      { filename: BLOCK, code: 'export const A = () => <div className="starci-type-badge site-reel-chip">x</div>' },
      // 2. Sanctioned `<GrammarRoot data-grammar-family="...">` public prop
      { filename: at("apps/web/src/app/[locale]/providers.tsx"), code: 'import { GrammarRoot } from "@starci/grammar/common"\nexport const P = () => <GrammarRoot data-grammar-family="core"><div /></GrammarRoot>' },
      { filename: at("apps/web/src/components/frames/SiteShell/index.tsx"), code: 'import * as G from "@starci/grammar/common"\nexport const P = () => <G.GrammarRoot data-grammar-family="offset-pop"><div /></G.GrammarRoot>' },
      // 3. Reading Grammar layout tokens via `var(--grammar-*)` in style values (not writing them)
      { filename: WORKSPACE_SHELL, code: 'export const S = { paddingInline: "var(--grammar-page-inset) var(--grammar-pane-inset-inline)" }' },
      // 4. Domain imports and routes containing `starci-next`, `grammar-topic`, `data-slot`
      { filename: WEB_MODULE, code: 'import { LocaleShell } from "@starci-next/ui"\nimport type { Data } from "./types/grammar-topic"\nexport const route = "/learn/grammar-topics"\nexport type T = Data\nexport const x = LocaleShell' },
      // 5. Ordinary Fragment classes and app-owned `data-*` attributes
      { filename: BLOCK, code: FRAGMENT_IMPORT + 'export const A = () => <Fragment reason="external: ChatGPT"><div className="site-demo-chat-bubble" data-step="typing" data-testid="chat" /></Fragment>' },
      // 6. App-owned DOM queries and app-owned custom properties
      { filename: APP_UI, code: 'export const f = (el: HTMLElement) => el.querySelector("[data-site-demo-main]")\nexport const S = { "--site-hero-glow": "1" }' },
      // 7. TypeScript type-only literal annotations are not runtime references
      { filename: WEB_MODULE, code: 'export type LegacyClass = "starci-core-dialog" | ".grammar-common-root"' },
      // 8. Non-product files outside product slots are not judged
      { filename: SCRIPT, code: 'export const X = ".starci-core-dialog"' },
    ],
    invalid: [
      // 1. SiteFooter: Tailwind arbitrary variants targeting `.starci-core-footer-*` in array `.join(" ")`
      {
        filename: BLOCK,
        code: 'const GRAMMAR_PARTS = ["[&_.starci-core-footer-main]:!grid-cols-1", "[&_.starci-core-footer-group-label]:!font-bold"].join(" ")\nexport const x = GRAMMAR_PARTS',
        errors: [{ messageId: "selector" }, { messageId: "selector" }],
      },
      // 2. SiteDemoSetupOffice/classNames.ts: `.starci-core-page` and `.starci-core-page-fill`
      {
        filename: CLASS_NAMES,
        code: 'export const FILL = "[&_.starci-core-page]:!h-full [&_.starci-core-page-fill]:!min-h-0"',
        errors: [{ messageId: "selector" }],
      },
      // 3. SiteBand: `.starci-core-reveal` arbitrary variant
      {
        filename: at("packages/app-ui/src/frames/SiteBand/index.tsx"),
        code: 'export const REVEAL_SOON = "[&_.starci-core-reveal]:[animation-range:entry_0px_entry_10vh]!"',
        errors: [{ messageId: "selector" }],
      },
      // 4. SiteMobileMenu: `.starci-core-list-row-actions` arbitrary variant
      {
        filename: APP_UI,
        code: 'export const MENU_ROWS = "[&_.starci-core-list-row-actions]:pointer-events-none"',
        errors: [{ messageId: "selector" }],
      },
      // 5. Scenario 3 trap: `[&_[data-slot=actions]]` arbitrary variant
      {
        filename: APP_UI,
        code: 'export const MENU_ROWS = "[&_[data-slot=actions]]:pointer-events-none"',
        errors: [{ messageId: "selector" }],
      },
      // 6. SiteDemoSetupLobby: hand-built `starci-core-dialog`, `data-component="Dialog"`, and `starci-core-overlay-header` INSIDE `<Fragment>`
      {
        filename: at("apps/landing/src/components/blocks/SiteDemoSetupLobby/index.tsx"),
        code:
          FRAGMENT_IMPORT +
          'export const A = () => <Fragment reason="demo"><section className="starci-core-dialog" data-component="Dialog"><header className="starci-core-overlay-header" /></section></Fragment>',
        errors: [{ messageId: "selector" }, { messageId: "stamp" }, { messageId: "selector" }],
      },
      // 7. FlowGraph: `starci-core-visually-hidden` INSIDE `<Fragment>`
      {
        filename: at("apps/landing/src/components/blocks/FlowGraph/component.tsx"),
        code: FRAGMENT_IMPORT + 'export const A = () => <Fragment reason="reader lists"><ul className="starci-core-visually-hidden" /></Fragment>',
        errors: [{ messageId: "selector" }],
      },
      // 8. LandingSiteHomeToolReelOverlays: `querySelector` with `[data-grammar-row-id=...]` template literal
      {
        filename: at("packages/app-ui/src/branches/LandingSiteHomeToolReelOverlays/component.tsx"),
        code: 'export const f = (root: HTMLElement, id: string) => root.querySelector(`[data-site-demo-main] [data-grammar-row-id="${id}"]`)',
        errors: [{ messageId: "selector" }],
      },
      // 9. LandingSiteHomeToolReelOverlays: `querySelector` with `.starci-core-board-cards [data-grammar-row-id=...]`
      {
        filename: at("packages/app-ui/src/branches/LandingSiteHomeToolReelOverlays/component.tsx"),
        code: 'export const f = (box: HTMLElement, id: string) => box.querySelector(`.starci-core-board-cards [data-grammar-row-id="${id}"]`)',
        errors: [{ messageId: "selector" }],
      },
      // 10. LandingSiteHomeToolReelOverlays: HTML clone string with `starci-core-board-cards`
      {
        filename: at("packages/app-ui/src/branches/LandingSiteHomeToolReelOverlays/component.tsx"),
        code: 'export const f = (html: string) => `<ul class="starci-core-board-cards">${html}</ul>`',
        errors: [{ messageId: "selector" }],
      },
      // 11. BrainVault / rich-note/pickers.ts: `.grammar-common-root` overlay root selector constant
      {
        filename: WEB_MODULE,
        code: 'export const OVERLAY_ROOT = ".grammar-common-root"',
        errors: [{ messageId: "selector" }],
      },
      // 12. SiteHomeSetupWays: writing `--grammar-page-inset` in a style object constant
      {
        filename: OVERLAY,
        code: 'export const APP_INSET = { "--grammar-page-inset": "1.5rem" }',
        errors: [{ messageId: "token" }],
      },
      // 13. SiteDemoConsole: writing `--grammar-page-inset` in a spread style object INSIDE `<Fragment>`
      {
        filename: at("apps/landing/src/components/blocks/SiteDemoConsole/index.tsx"),
        code:
          FRAGMENT_IMPORT +
          'export const A = () => <Fragment reason="console"><div style={{ ...({ "--grammar-page-inset": "1.5rem" } satisfies Record<string, string>) }} /></Fragment>',
        errors: [{ messageId: "token" }],
      },
      // 14. `closest` and `matches` targeting Grammar internals
      {
        filename: WEB_MODULE,
        code: 'export const f = (el: HTMLElement) => [el.closest(".grammar-common-root"), el.matches("[data-component=Dialog]")]',
        errors: [{ messageId: "selector" }, { messageId: "selector" }],
      },
      // 15. HeroUI internal classes in `className` and `querySelectorAll`
      {
        filename: BLOCK,
        code: 'export const A = (el: HTMLElement) => { el.querySelectorAll(".heroui-card"); return <div className="[&_.heroui-button]:rounded-none" /> }',
        errors: [{ messageId: "selector" }, { messageId: "selector" }],
      },
      // 16. `style.setProperty` writing `--starci-core-*` and forging `data-grammar-*` / `data-slot` JSX attributes
      {
        filename: BLOCK,
        code: 'export const A = (el: HTMLElement) => { el.style.setProperty("--starci-core-radius", "0px"); return <div data-grammar-row-id="1" data-slot="actions" /> }',
        errors: [{ messageId: "token" }, { messageId: "stamp" }, { messageId: "stamp" }],
      },
    ],
  })
})
