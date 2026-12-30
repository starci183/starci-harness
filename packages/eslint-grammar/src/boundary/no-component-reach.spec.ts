/**
 * Twin tests for the no-component-reach law (A06): no Tailwind arbitrary variants reaching inside
 * a Grammar component (on the component or its immediate wrapper), and no size, scale, position
 * or stacking utilities on a Grammar component.
 *
 *   node --test src/boundary/no-component-reach.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { rules as pluginRules } from "../index.ts"
import { isLayoutOverrideUtility, isReachVariant, recommended, rules } from "./no-component-reach.ts"

const BLOCK = at("apps/web/src/components/blocks/Overview/component.tsx")
const SCRIPT = at("scripts/render.tsx")
const IMPORTS = "import { Avatar, Badge, Button, Footer, Fragment, Markdown, Reveal, Section, Stack, WorkspaceShell } from \"@starci/grammar/common\"\n"
const code = (body: string): string => `${IMPORTS}export const A = () => ${body}`

test("the law publishes one rule and it is an error", () => {
  assert.deepEqual(Object.keys(rules), ["no-component-reach"])
  assert.deepEqual(recommended, { "starci-grammar/no-component-reach": "error" })
  assert.ok(pluginRules["no-component-reach"], "no-component-reach is published by the plugin")
})

test("isReachVariant classifies descendant/child reach variants without false positives", () => {
  for (const variant of [
    "[&_svg]",
    "[&_*]",
    "[&>*]",
    "[&_[data-slot=icon]]",
    "[&_img]",
    "[&_h2]",
    "[&_.starci-core-footer-main]",
    "[&_.starci-core-link:hover]",
    "[&:hover_svg]",
    "[&[data-state=open]>svg]",
    "*",
    "**",
  ]) {
    assert.equal(isReachVariant(variant), true, `expected reach variant: ${variant}`)
  }
  for (const variant of [
    "md",
    "hover",
    "dark",
    "[&:hover]",
    "[&[data-active]]",
    "[&:nth-child(2)]",
    "[&[data-foo_bar]]",
    "[animation-range:entry_0px_entry_10vh]",
  ]) {
    assert.equal(isReachVariant(variant), false, `expected non-reach variant: ${variant}`)
  }
})

test("isLayoutOverrideUtility classifies size, scale, position and stacking utilities accurately", () => {
  for (const util of [
    "size-6",
    "size-[24px]",
    "!size-8",
    "w-full",
    "w-1/2",
    "w-[200px]",
    "w-full!",
    "h-full",
    "h-8",
    "h-screen",
    "aspect-square",
    "aspect-[4/3]",
    "scale-95",
    "-scale-x-100",
    "z-10",
    "-z-10",
    "z-[100]",
    "absolute",
    "!absolute",
    "fixed",
    "fixed!",
  ]) {
    assert.equal(isLayoutOverrideUtility(util), true, `expected layout override: ${util}`)
  }
  for (const util of [
    "min-h-screen",
    "max-w-md",
    "min-w-0",
    "flex",
    "flex-col",
    "items-center",
    "relative",
    "sticky",
    "static",
    "whitespace-nowrap",
    "text-sm",
  ]) {
    assert.equal(isLayoutOverrideUtility(util), false, `expected allowed utility: ${util}`)
  }
})

test("no-component-reach: valid compositions and non-Grammar elements pass", () => {
  const published = pluginRules["no-component-reach"]
  assert.ok(published)
  slotTester().run("no-component-reach", published, {
    valid: [
      // Plain Grammar components without className
      { filename: BLOCK, code: code("<Avatar name=\"Ada\" />") },
      { filename: BLOCK, code: code("<Button>Save</Button>") },
      // Safe non-override layout utilities on a Grammar component (e.g. min-h-screen, flex, min-w-0, max-w-md)
      { filename: BLOCK, code: code("<WorkspaceShell viewport=\"flow\" className=\"flex min-h-screen flex-col\" />") },
      { filename: BLOCK, code: code("<Stack className=\"min-w-0 max-w-md flex-1\" />") },
      // Self-targeting arbitrary variants (not reaching inside descendants/children)
      { filename: BLOCK, code: code("<Button className=\"[&:hover]:opacity-80 [&[data-active]]:opacity-100 [&[data-foo_bar]]:opacity-100\">Go</Button>") },
      // Wrapper div around Grammar component may carry layout/size/position utilities (no arbitrary reach variant)
      { filename: BLOCK, code: code("<div className=\"w-full h-full absolute z-10 size-10 aspect-video\"><Stack /></div>") },
      // Plain HTML not wrapping a Grammar component
      { filename: BLOCK, code: "export const A = () => <div className=\"[&_svg]:w-4 size-6 w-full absolute z-10\"><svg /></div>" },
      // Plain HTML inside Fragment (external mock) with no Grammar component wrapped
      { filename: BLOCK, code: code("<Fragment reason=\"external: ChatGPT\"><div className=\"[&_svg]:w-4 size-6 absolute\"><span /></div></Fragment>") },
      // Non-Grammar component imported from app code
      { filename: BLOCK, code: "import { Card } from \"./Card\"\nexport const A = () => <Card className=\"w-full [&_svg]:size-4\" />" },
      // Arbitrary helper call argument that happens to spell a utility name is not treated as a class string
      { filename: BLOCK, code: `${IMPORTS}declare const badgeClass: (mode: string) => string\nexport const A = () => <Badge className={badgeClass(\"fixed\")}>Ok</Badge>` },
      // Non-product source is ignored
      { filename: SCRIPT, code: code("<Avatar className=\"size-6 [&_img]:grayscale\" />") },
    ],
    invalid: [],
  })
})

test("no-component-reach: arbitrary variants reaching into Grammar components are flagged", () => {
  const published = pluginRules["no-component-reach"]
  assert.ok(published)
  slotTester().run("no-component-reach", published, {
    valid: [],
    invalid: [
      // Direct on Grammar component
      { filename: BLOCK, code: code("<Button className=\"[&_svg]:w-4\">Go</Button>"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Stack className=\"[&_*]:text-sm\" />"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Stack className=\"[&>*]:p-2\" />"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Button className=\"[&_[data-slot=icon]]:hidden\">Go</Button>"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Avatar className=\"[&_img]:grayscale\" />"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Markdown className=\"[&_h2]:text-3xl!\" source=\"# Hi\" />"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Button className=\"hover:[&_svg]:opacity-100\">Go</Button>"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Button className=\"[&:hover_svg]:opacity-50\">Go</Button>"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Button className=\"[&[data-state=open]>svg]:rotate-180\">Go</Button>"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Stack className=\"*:text-sm\" />"), errors: [{ messageId: "arbitraryVariant" }] },
      { filename: BLOCK, code: code("<Stack className=\"**:text-sm\" />"), errors: [{ messageId: "arbitraryVariant" }] },
      // Immediate wrapper around Grammar component (literal)
      { filename: BLOCK, code: code("<div className=\"[&_svg]:size-4\"><Button>Go</Button></div>"), errors: [{ messageId: "arbitraryVariant" }] },
      // Scenario 3 pattern: local const on wrapper inside Fragment (SiteMobileMenu)
      {
        filename: BLOCK,
        code: `${IMPORTS}const MENU_ROWS = "[&_.starci-core-list-row-actions]:pointer-events-none"\nexport const A = () => <Fragment reason="menu"><div className={MENU_ROWS}><Section /></div></Fragment>`,
        errors: [{ messageId: "arbitraryVariant" }],
      },
      // Scenario 5 pattern: array .join(" ") const in template literal on wrapper inside Fragment (SiteFooter)
      {
        filename: BLOCK,
        code: [
          IMPORTS,
          "const FOOTER = \"site-footer\"",
          "const GRAMMAR_PARTS = [",
          "  \"[&_.starci-core-footer-main]:!grid-cols-1\",",
          "  \"md:[&_.starci-core-footer-directory]:!grid-cols-3\",",
          "].join(\" \")",
          "export const A = () => <Fragment reason=\"footer\"><div className={`${FOOTER} ${GRAMMAR_PARTS}`}><Footer /></div></Fragment>",
        ].join("\n"),
        errors: [{ messageId: "arbitraryVariant" }],
      },
      // SiteResourcesBlogArticle pattern: [&_h2] on wrapper around Markdown inside Fragment
      {
        filename: BLOCK,
        code: `${IMPORTS}const PROSE_FORCED = "[&_h2]:text-3xl! [&_p]:text-base!"\nexport const A = () => <Fragment reason="article"><div className={\`prose \${PROSE_FORCED}\`}><Markdown source="hi" /></div></Fragment>`,
        errors: [{ messageId: "arbitraryVariant" }],
      },
      // SiteBand pattern: conditional child rendering Reveal
      {
        filename: BLOCK,
        code: `${IMPORTS}const REVEAL_SOON = "[&_.starci-core-reveal]:[animation-range:entry_0px_entry_10vh]!"\nexport const A = (p: { readonly reveal: boolean; readonly children: unknown }) => <Fragment reason="band"><div className={REVEAL_SOON}>{p.reveal ? <Reveal>{p.children}</Reveal> : p.children}</div></Fragment>`,
        errors: [{ messageId: "arbitraryVariant" }],
      },
      // Wrapper with .map() child rendering Grammar component
      {
        filename: BLOCK,
        code: `${IMPORTS}export const A = (items: string[]) => <div className="[&>*]:gap-2">{items.map((x) => <Badge key={x}>{x}</Badge>)}</div>`,
        errors: [{ messageId: "arbitraryVariant" }],
      },
      // Wrapper using cn() and local object property
      {
        filename: BLOCK,
        code: `${IMPORTS}declare const cn: (...args: string[]) => string\nconst CLS = { wrap: "[&_svg]:opacity-50" } as const\nexport const A = () => <div className={cn("flex", CLS.wrap)}><Button>Go</Button></div>`,
        errors: [{ messageId: "arbitraryVariant" }],
      },
    ],
  })
})

test("no-component-reach: size, scale, position and stacking utilities on Grammar components are flagged", () => {
  const published = pluginRules["no-component-reach"]
  assert.ok(published)
  slotTester().run("no-component-reach", published, {
    valid: [],
    invalid: [
      { filename: BLOCK, code: code("<Avatar className=\"size-6\" />"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Button className=\"w-full\">Save</Button>"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Button className=\"md:w-1/2\">Save</Button>"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Stack className=\"!h-full\" />"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Stack className=\"h-[400px]\" />"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Avatar className=\"aspect-square\" />"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Button className=\"hover:scale-105\">Go</Button>"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Button className=\"-scale-x-100\">Go</Button>"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Badge className=\"z-50\">New</Badge>"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Badge className=\"-z-10\">New</Badge>"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Badge className=\"absolute\">New</Badge>"), errors: [{ messageId: "layoutOverride" }] },
      { filename: BLOCK, code: code("<Footer className=\"md:fixed\" />"), errors: [{ messageId: "layoutOverride" }] },
      // Namespace import
      { filename: BLOCK, code: "import * as G from \"@starci/grammar/core\"\nexport const A = () => <G.Avatar className=\"size-6\" />", errors: [{ messageId: "layoutOverride" }] },
      // Local const
      { filename: BLOCK, code: `${IMPORTS}const FULL = "w-full"\nexport const A = () => <Button className={FULL}>Go</Button>`, errors: [{ messageId: "layoutOverride" }] },
      // Inside Fragment (not exempted)
      { filename: BLOCK, code: code("<Fragment reason=\"demo\"><Avatar className=\"size-6\" /></Fragment>"), errors: [{ messageId: "layoutOverride" }] },
      // Both arbitrary variant and layout override on the same Grammar component
      {
        filename: BLOCK,
        code: code("<Avatar className=\"size-6 [&_img]:grayscale\" />"),
        errors: [{ messageId: "arbitraryVariant" }, { messageId: "layoutOverride" }],
      },
    ],
  })
})
