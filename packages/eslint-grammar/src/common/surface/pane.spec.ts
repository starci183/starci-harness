/**
 * Twin tests for the pane laws (`fe-pane-grid`): a PaneGrid stands in `Page chrome="panes"` or in a Pane.
 *
 *   node --test src/surface/pane.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { why } from "../../lib/why.ts"
import { paneGridPage, rules } from "./pane.ts"

const BLOCK = at("apps/web/src/components/blocks/Category/component.tsx")
const IMPORTS =
  "import { ChatFrame, Divider, Page, Pane, PaneGrid, PaneHeader, PaneSection, SearchField, SurfaceCard } from \"@starci/grammar/core\"\n" +
  "import { CategoryPane } from \"./CategoryPane\"\n"

test("the law publishes one rule, an error, with its failure code", () => {
  assert.deepEqual(Object.keys(rules), ["pane-grid-page"])
  assert.equal(why["pane-grid-page"]?.code, "FE_PANE_GRID_FRAME")
})

test("`fe-pane-grid`: a PaneGrid stands in Page chrome=\"panes\" or in a Pane", () => {
  plainTester().run("pane-grid-page", paneGridPage, {
    valid: [
      // what a panes page holds is the Grammar's own throw (PAGE_PANES_CHILD_NOT_PANE_GRID)
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"panes\"><OfficeWorkspace /></Page>" },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"panes\" header={{ title: \"x\" }}><PaneGrid areas={{ base: [\"a\"] }}><Pane area=\"a\" /></PaneGrid></Page>" },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome={'panes'}><PaneGrid areas={{ base: [\"a\"] }} /></Page>" },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome={`panes`}>{<PaneGrid areas={{ base: [\"a\"] }} />}</Page>" },
      // a grid nested in a pane, directly or inside its sections
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Pane area=\"main\" inset=\"flush\"><PaneGrid areas={{ base: [\"a\"] }}><Pane area=\"a\" /></PaneGrid></Pane>" },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Pane area=\"main\"><PaneSection><div><PaneGrid areas={{ base: [\"a\"] }} /></div></PaneSection></Pane>" },
      // the frame lives in another file: not judged here
      { filename: BLOCK, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"a\"] }}><Pane area=\"a\" /></PaneGrid>" },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <div><PaneGrid areas={{ base: [\"a\"] }} /></div>" },
      // a chrome computed at run time is not judged
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <Page chrome={p.chrome}><PaneGrid areas={{ base: [\"a\"] }} /></Page>" },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <Page {...p}><PaneGrid areas={{ base: [\"a\"] }} /></Page>" },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"panes\">{<PaneGrid areas={{ base: [\"a\"] }} /> as JSX.Element}</Page>" },
    ],
    invalid: [
      // the hand-built shape: a PaneGrid inside a SurfaceCard
      { filename: BLOCK, code: IMPORTS + "export const A = () => <SurfaceCard composition=\"joined\" label=\"x\"><PaneGrid areas={{ base: [\"a\"] }}><Pane area=\"a\" /></PaneGrid></SurfaceCard>", errors: [{ messageId: "frame", data: { where: "a `SurfaceCard`" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"bleed\"><PaneGrid areas={{ base: [\"a\"] }} /></Page>", errors: [{ messageId: "frame", data: { where: "a `Page chrome=\"bleed\"`" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page header={{ title: \"x\" }}><PaneGrid areas={{ base: [\"a\"] }} /></Page>", errors: [{ messageId: "frame", data: { where: "a `Page` without `chrome=\"panes\"`" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <SurfaceCard label=\"x\"><div><PaneGrid areas={{ base: [\"a\"] }} /></div></SurfaceCard>", errors: [{ messageId: "frame" }] },
      // a card inside a pane, around the nested grid
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Pane area=\"a\"><SurfaceCard label=\"x\"><PaneGrid areas={{ base: [\"a\"] }} /></SurfaceCard></Pane>", errors: [{ messageId: "frame" }] },
    ],
  })
})
