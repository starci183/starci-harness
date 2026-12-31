/**
 * Twin tests for the pane laws (`fe-pane-grid`): a PaneGrid holds Panes and stands in `Page chrome="panes"` or in a Pane.
 *
 *   node --test src/surface/pane.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { why } from "../lib/why.ts"
import { paneGridChildren, paneGridPage, recommended, rules } from "./pane.ts"

const BLOCK = at("apps/web/src/components/blocks/Category/component.tsx")
const SCRIPT = at("scripts/render.tsx")
const IMPORTS =
  "import { ChatFrame, Divider, Page, Pane, PaneGrid, PaneHeader, PaneSection, SearchField, SurfaceCard } from \"@starci/grammar/core\"\n" +
  "import { CategoryPane } from \"./CategoryPane\"\n"

test("the law publishes two rules, each an error, each with its failure code", () => {
  assert.deepEqual(Object.keys(rules), ["pane-grid-children", "pane-grid-page"])
  for (const name of Object.keys(rules)) assert.equal(recommended[`starci-grammar/${name}`], "error")
  assert.equal(why["pane-grid-children"]?.code, "FE_PANE_GRID_CHILD_NOT_PANE")
  assert.equal(why["pane-grid-page"]?.code, "FE_PANE_GRID_FRAME")
})

test("`fe-pane-grid`: a PaneGrid child is a Pane element", () => {
  slotTester().run("pane-grid-children", paneGridChildren, {
    valid: [
      { filename: BLOCK, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"a b\"] }}><Pane area=\"a\"><PaneSection><SearchField /></PaneSection></Pane><Pane area=\"b\" /></PaneGrid>" },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a b\"] }}><Pane area=\"a\" />{p.open ? <Pane area=\"b\" /> : null}</PaneGrid>" },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a b\"] }}><Pane area=\"a\" />{p.open && <Pane area=\"b\" />}</PaneGrid>" },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.items.map((item) => <Pane key={item.id} area=\"a\" />)}</PaneGrid>" },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.items.map((item) => { if (item.hidden) return null; return <Pane key={item.id} area=\"a\" /> })}</PaneGrid>" },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.open ? <Pane area=\"a\" /> : p.other ? <Pane area=\"a\" /> : false}</PaneGrid>" },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"a\"] }}>{/* the only pane */}<Pane area=\"a\" /></PaneGrid>" },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <G.PaneGrid areas={{ base: [\"a\"] }}><G.Pane area=\"a\" /></G.PaneGrid>" },
      // a Pane inside a Pane's own nested grid is that grid's child, judged on its own
      { filename: BLOCK, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"a\"] }}><Pane area=\"a\" inset=\"flush\"><PaneGrid areas={{ base: [\"b\"] }}><Pane area=\"b\" /></PaneGrid></Pane></PaneGrid>" },
      // a const that holds a Pane (or a conditional of Panes) renders that Pane: the grid places it by its area
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => { const side = <Pane area=\"side\" />; const detail = p.open ? <Pane area=\"detail\" /> : null; return <PaneGrid areas={{ base: [\"side detail\"] }}>{side}{detail}</PaneGrid> }" },
      // another element's children are not a grid's
      { filename: BLOCK, code: IMPORTS + "export const A = () => <div><CategoryPane /></div>" },
      { filename: SCRIPT, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"a\"] }}><CategoryPane /></PaneGrid>" },
    ],
    invalid: [
      // a variable that holds anything but a Pane, a let and a parameter prove nothing
      { filename: BLOCK, code: IMPORTS + "export const A = () => { const side = <CategoryPane area=\"side\" />; return <PaneGrid areas={{ base: [\"side\"] }}>{side}</PaneGrid> }", errors: [{ messageId: "notPane", data: { what: "An expression" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => { let side = <Pane area=\"side\" />; return <PaneGrid areas={{ base: [\"side\"] }}>{side}</PaneGrid> }", errors: [{ messageId: "notPane", data: { what: "An expression" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"side\"] }}>{p.side}</PaneGrid>", errors: [{ messageId: "notPane", data: { what: "An expression" } }] },
      // the CategoryPane wrapper PaneGrid dropped: a blank pane
      { filename: BLOCK, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"list main\"] }}><Pane area=\"list\" /><CategoryPane area=\"main\" /></PaneGrid>", errors: [{ messageId: "notPane", data: { what: "`<CategoryPane>`" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"a\"] }}><div /></PaneGrid>", errors: [{ messageId: "notPane", data: { what: "`<div>`" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"a b\"] }}><><Pane area=\"a\" /><Pane area=\"b\" /></></PaneGrid>", errors: [{ messageId: "notPane", data: { what: "A fragment" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.pane}</PaneGrid>", errors: [{ messageId: "notPane", data: { what: "An expression" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{renderPanes(p)}</PaneGrid>", errors: [{ messageId: "notPane" }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.open ? <CategoryPane /> : null}</PaneGrid>", errors: [{ messageId: "notPane" }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.open && <CategoryPane />}</PaneGrid>", errors: [{ messageId: "notPane" }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.items.map((item) => <CategoryPane key={item.id} />)}</PaneGrid>", errors: [{ messageId: "notPane" }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.items.map((item) => { return <div key={item.id} /> })}</PaneGrid>", errors: [{ messageId: "notPane" }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <PaneGrid areas={{ base: [\"a\"] }}>{p.items.map(renderPane)}</PaneGrid>", errors: [{ messageId: "notPane" }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <PaneGrid areas={{ base: [\"a\"] }}><SurfaceCard label=\"x\" /></PaneGrid>", errors: [{ messageId: "notPane", data: { what: "`<SurfaceCard>`" } }] },
    ],
  })
})

test("`fe-pane-grid`: a PaneGrid stands in Page chrome=\"panes\" or in a Pane, and Page chrome=\"panes\" holds one written PaneGrid element", () => {
  slotTester().run("pane-grid-page", paneGridPage, {
    valid: [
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
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"panes\"><div><PaneGrid areas={{ base: [\"a\"] }} /></div></Page>", errors: [{ messageId: "child", data: { found: "`<div>`, which is not a `PaneGrid` element (a component that renders one is not one)" } }] },
      // the Office shape: a component that renders the grid, which Page throws on at run time
      { filename: BLOCK, code: IMPORTS + "const OfficeWorkspace = () => <PaneGrid areas={{ base: [\"a\"] }}><Pane area=\"a\" /></PaneGrid>\nexport const A = () => <Page chrome=\"panes\" header={{ title: \"Office\" }}><OfficeWorkspace /></Page>", errors: [{ messageId: "child", data: { found: "`<OfficeWorkspace>`, which is not a `PaneGrid` element (a component that renders one is not one)" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"panes\"><><PaneGrid areas={{ base: [\"a\"] }} /></></Page>", errors: [{ messageId: "child", data: { found: "a fragment" } }] },
      { filename: BLOCK, code: IMPORTS + "const grid = <PaneGrid areas={{ base: [\"a\"] }} />\nexport const A = () => <Page chrome=\"panes\">{grid}</Page>", errors: [{ messageId: "child", data: { found: "a value it can only know at run time (a variable, a call or a condition)" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = (p: P) => <Page chrome=\"panes\">{p.open ? <PaneGrid areas={{ base: [\"a\"] }} /> : null}</Page>", errors: [{ messageId: "child", data: { found: "a value it can only know at run time (a variable, a call or a condition)" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"panes\">{/* empty */}</Page>", errors: [{ messageId: "child", data: { found: "no child" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"panes\"><PaneGrid areas={{ base: [\"a\"] }} /><PaneGrid areas={{ base: [\"b\"] }} /></Page>", errors: [{ messageId: "child", data: { found: "2 children" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Page chrome=\"panes\"><G.Pane area=\"a\" /></Page>", errors: [{ messageId: "child", data: { found: "`<Pane>`, which is not a `PaneGrid` element (a component that renders one is not one)" } }] },
      { filename: BLOCK, code: IMPORTS + "export const A = () => <SurfaceCard label=\"x\"><div><PaneGrid areas={{ base: [\"a\"] }} /></div></SurfaceCard>", errors: [{ messageId: "frame" }] },
      // a card inside a pane, around the nested grid
      { filename: BLOCK, code: IMPORTS + "export const A = () => <Pane area=\"a\"><SurfaceCard label=\"x\"><PaneGrid areas={{ base: [\"a\"] }} /></SurfaceCard></Pane>", errors: [{ messageId: "frame" }] },
    ],
  })
})
