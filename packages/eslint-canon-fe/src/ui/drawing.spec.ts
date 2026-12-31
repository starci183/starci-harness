/**
 * Twin tests for the drawing law.
 *
 *   node --test src/ui/drawing.spec.ts
 *
 * The scope is the pure half of a split tier. The cases that matter sit just outside it: the
 * connected half and the recipe composite are SUPPOSED to read status flags, and a layout alone
 * may take the router's children.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { noDataStatusShape, rules } from "./drawing.ts"

const tester = plainTester()

const BLOCK = at("apps/web/src/components/blocks/sales/HandoffBlock/component.tsx")
const BLOCK_INDEX = at("apps/web/src/components/blocks/sales/HandoffBlock/index.tsx")
const PAGE = at("apps/web/src/features/pages/OperatePage/component.tsx")
const OVERLAY = at("apps/web/src/features/overlays/sales/SendOverlay/component.tsx")
const FEATURE_PAGE = PAGE

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.equal(typeof rule.create, "function", name)
    assert.ok(rule.meta?.docs?.description, name)
  }
})

test("a shape union never lists a data status or open/closed", () => {
  assert.doesNotThrow(() => {
  tester.run("no-data-status-shape", noDataStatusShape, {
    valid: [
      { filename: BLOCK, code: "export type HandoffBlockShape = \"prepared\" | \"sent\" | \"returned\"" },
      { filename: OVERLAY, code: "export type SendOverlayShape = \"form\" | \"confirm\"" },
      { filename: BLOCK_INDEX, code: "export type HandoffBlockShape = \"pending\" | \"ready\"" },
      // a `component.tsx` outside every split tier names no drawn shapes
      { filename: at("packages/app-ui/src/leaves/Badge/component.tsx"), code: "export type BadgeShape = \"pending\" | \"ready\"" },
      { filename: at("apps/web/src/modules/components/blocks/Card/component.tsx"), code: "export type CardShape = \"pending\"" },
    ],
    invalid: [
      { filename: BLOCK, code: "export type ExampleBlockShape = \"pending\" | \"ready\" | \"failed\"", errors: [{ messageId: "status" }, { messageId: "status" }] },
      { filename: OVERLAY, code: "export type DrawerShape = \"closed\" | \"ready\"", errors: [{ messageId: "status" }] },
      { filename: FEATURE_PAGE, code: "export type OperatePageShape = \"view\" | \"loading\"", errors: [{ messageId: "status" }] },
    ],
  })

  })
})

test("a shape is never a status, written as an interface or an inline object", () => {
  assert.doesNotThrow(() => {
    tester.run("no-data-status-shape-forms", noDataStatusShape, {
      valid: [
        { filename: BLOCK, code: "export interface HandoffBlockShape { readonly layout: \"wide\" | \"narrow\" }" },
        { filename: BLOCK, code: "export const HandoffBlockBase = (props: { shape: \"form\" | \"confirm\"; props: { readonly isOpen: boolean } }) => <div />" },
        { filename: BLOCK, code: "export const HandoffBlockBase = (props: { shape: HandoffBlockShape; props: {} }) => <div />" },
        // the connected half may hold status: only the pure half draws shapes
        { filename: BLOCK_INDEX, code: "export interface HandoffBlockShape { readonly isLoading: boolean }" },
        // a flag member is `region-reads-through-slot`'s: a status prop on a unit, or a boolean atom
        { filename: BLOCK, code: "export interface HandoffBlockShape { readonly isRenewing: boolean }" },
        { filename: BLOCK, code: "export type PayDrawerShape = { readonly step: \"pay\" | \"done\"; readonly isOpen: boolean }" },
        { filename: BLOCK, code: "export type HandoffBlockShape = \"sent\" | { readonly expanded: boolean }" },
        { filename: BLOCK, code: "export const BillingOverviewBase = (props: { shape: { readonly isRenewing: boolean }; props: {} }) => <div />" },
      ],
      invalid: [
        { filename: BLOCK, code: "export interface HandoffBlockShape { readonly phase: \"ready\" | \"loading\" }", errors: [{ messageId: "status" }] },
        { filename: OVERLAY, code: "export const SendOverlayBase = (props: { shape: \"form\" | \"closed\"; props: {} }) => <div />", errors: [{ messageId: "status" }] },
      ],
    })
  })
})
