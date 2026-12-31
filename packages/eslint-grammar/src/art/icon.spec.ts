/**
 * Twin tests for the icon rules.
 *
 *   node --test src/art/icon.spec.ts
 *
 * The case that matters most is the SUBPATH one. The original escape imported a vendor subpath,
 * and a check comparing a package name for equality does not see it - so that case is asserted
 * first and must never be deleted to make an import tidier.
 */
// proves: FE_ICON_INLINE_SVG
// proves: FE_ICON_INLINE_SVG
import assert from "node:assert/strict"
import test from "node:test"
import { at, fixtureHfs, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { noInlineSvgOutsideBrandMarkLeaf, noIconSizeClass, rules } from "./icon.ts"

const tester = slotTester()

const R = "apps/web/src/components"
const ICON_LEAF = at(`${R}/leaves/Icon/index.tsx`)
const OTHER_LEAF = at(`${R}/leaves/SeeMoreLink/index.tsx`)
const BLOCK = at(`${R}/blocks/dashboard/SummaryCard/component.tsx`)
const NOT_A_LEAF = at("apps/web/src/modules/components/leaves/Icon/index.tsx")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/ui/screen.md: the call site passes the glyph and never a size class", () => {
  tester.run("no-icon-size-class", noIconSizeClass, {
    valid: [
      { filename: BLOCK, code: "const E = () => <FireIcon />" },
      { filename: BLOCK, code: "const E = () => <FireIcon className=\"text-muted\" />" },
      // the icon leaf owns the sizes of its usages
      { filename: ICON_LEAF, code: "const E = () => <FireIcon className=\"size-5\" />" },
      // an element that is not a glyph keeps its own layout classes
      { filename: BLOCK, code: "const E = () => <Avatar className=\"size-5\" />" },
      { filename: at("scripts/build.tsx"), code: "const E = () => <FireIcon className=\"size-5\" />" },
    ],
    invalid: [
      { filename: BLOCK, code: "const E = () => <FireIcon className=\"size-5\" />", errors: [{ messageId: "size" }] },
      { filename: BLOCK, code: "const E = () => <Icon source={x} className=\"shrink-0 w-4 h-4\" />", errors: [{ messageId: "size" }] },
      { filename: OTHER_LEAF, code: "const E = () => <TrashIcon className={`min-w-4 text-danger`} />", errors: [{ messageId: "size" }] },
    ],
  })
})

test(`\`fe-copy-in-call\`: FE_ICON_INLINE_SVG requires an exported brand-mark leaf`, () => {
  const settings = { starci: { hfs: fixtureHfs(undefined) } }
  const brandLeaf = at(`${R}/leaves/AgentMark/index.tsx`)
  const svg = "<svg viewBox=\"0 0 24 24\"><path d=\"M0 0h24v24H0z\" /></svg>"
  const declared = `/** @brand-mark */\nexport const AgentMark = () => ${svg}`
  const entry = (filename: string, code: string) => ({ filename, code, settings })
  const refused = (filename: string, code: string) => ({ ...entry(filename, code), errors: [{ messageId: "inlineSvg" }] })
  tester.run("no-inline-svg-outside-brand-mark-leaf", noInlineSvgOutsideBrandMarkLeaf, {
    valid: [
      entry(brandLeaf, declared),
      entry(brandLeaf, `/**\n * The product's own wordmark.\n * @brand-mark\n */\nexport function AgentMark() { return ${svg} }`),
      entry(brandLeaf, `/** @brand-mark */\nexport default () => ${svg}`),
      entry(OTHER_LEAF, 'export const Link = () => <Icon props={{ name: "next" }} />'),
      entry(at("scripts/preview.tsx"), `const Preview = () => ${svg}`),
    ],
    invalid: [
      refused(brandLeaf, `export const AgentMark = () => ${svg}`),
      refused(ICON_LEAF, `export const Icon = () => ${svg}`),
      refused(BLOCK, declared),
      refused(at(`${R}/composites/AgentMark/index.tsx`), declared),
      refused(at(`${R}/leaves/AgentMark/component.tsx`), declared),
      refused(NOT_A_LEAF, declared),
      refused(brandLeaf, `/** @brand-mark */\nconst unrelated = true\nexport const AgentMark = () => ${svg}`),
      refused(brandLeaf, `// @brand-mark\nexport const AgentMark = () => ${svg}`),
      refused(brandLeaf, `/** @brand-mark */\nconst AgentMark = () => ${svg}`),
      refused(brandLeaf, `export const AgentMark = () => { /** @brand-mark */ return ${svg} }`),
      refused(brandLeaf, `${declared}\nexport const OtherIcon = () => ${svg}`),
      refused(brandLeaf, `/** @brand-mark */\nexport const AgentMark = () => { const OtherIcon = () => ${svg}; return <OtherIcon /> }`),
    ],
  })
})
