/**
 * Twin tests for the page frame laws: page tabs are the header's tabs (`fe-page-tabs-outside-header`), and a page owner draws one `Page` with
 * nothing beside it (`fe-route-page-outside-page`).
 *
 *   node --test src/layout/page.spec.ts
 */
import test from "node:test"
import { at, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { pageTabsInHeader } from "./page.ts"

const OWNER = at("apps/web/src/features/pages/ConnectionPage/component.tsx")
const BLOCK = at("apps/web/src/components/blocks/ConnectionTabs/component.tsx")
const SCRIPT = at("scripts/build.tsx")
const TABS = "<Tabs label=\"Connection\" items={items} selectedKey={tab} onSelect={setTab} />"
const HEADER = "header={{ title: \"Main account\" }}"

test("`fe-page-tabs-outside-header`: a Tabs at the top of a Page body is a page tab bar outside the band", () => {
  slotTester().run("page-tabs-in-header", pageTabsInHeader, {
    valid: [
      // the header's tabs
      { filename: OWNER, code: "export const A = () => <Page header={{ title: \"Main account\", tabs: { label: \"Connection\", items, selectedKey, onSelect } }}><Card /></Page>" },
      // region tabs lower in the body
      { filename: OWNER, code: `export const A = () => <Page ${HEADER}><Card />${TABS}</Page>` },
      // tabs inside a body section, not at the top of the body
      { filename: OWNER, code: `export const A = () => <Page ${HEADER}><SurfaceCard label="Usage">${TABS}</SurfaceCard></Page>` },
      // a Tabs beside other elements outside a Page is region tabs
      { filename: BLOCK, code: `export const A = () => <><Header /><Card />${TABS}</>` },
      // a script is not product source
      { filename: SCRIPT, code: `export const A = () => <Page ${HEADER}>${TABS}</Page>` },
    ],
    invalid: [
      { filename: OWNER, code: `export const A = () => <Page ${HEADER}>${TABS}<Card /></Page>`, errors: [{ messageId: "outside" }] },
      // whitespace and comments before it are not children; a namespace still names it
      { filename: OWNER, code: `export const A = () => <G.Page ${HEADER}>\n  {/* the tabs */}\n  <G.Tabs label="Connection" items={items} /></G.Page>`, errors: [{ messageId: "outside" }] },
    ],
  })
})
