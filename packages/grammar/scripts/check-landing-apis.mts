import { readdirSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createElement, type ComponentType, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

/**
 * Contract check of the public handles an app needs where it once reached into Grammar's own classes (0.64.80), rendered from the built package and read
 * against the stylesheet. It fails when:
 *  - `Page fill="container"` (bleed and panes) leaves a window-sized fill box (it must carry the container scope and skip the fill measure), or the default changes;
 *  - the Board does not carry the attributes `boardCardOf` selects by, or `BoardCardGhost` is not the card face (a `starci-core-board-cards` list, aria-hidden, inert);
 *  - `ListRowData.actionsInert` does not mark the actions inert, or the CSS does not let a press through the chevron-only end of a pressable row;
 *  - `Footer` columns, brand placement or link tone are not stated on the footer, or have no rule;
 *  - `Reveal finishBy` is not carried as the `--grammar-reveal-finish` length, or has no entry-range rule;
 *  - `Dialog presentation="inline"` draws a backdrop, a portal or a dialog role, or `isOpen={false}` draws it.
 * Run after `npm run build`.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const load = async <Shape,>(...path: string[]): Promise<Shape> => (await import(pathToFileURL(resolve(root, "dist", "core", ...path)).href)) as Shape
type Component = ComponentType<Record<string, unknown>>
const { Page } = await load<{ Page: Component }>("frame", "Page", "index.js")
const { PaneGrid } = await load<{ PaneGrid: Component }>("frame", "PaneGrid", "index.js")
const { Board, BoardCardGhost } = await load<{ Board: Component; BoardCardGhost: Component }>("frame", "Board", "index.js")
const { boardCardOf, boardCardGhostHtml } = await load<{ boardCardOf: (root: unknown, id: string) => unknown; boardCardGhostHtml: unknown }>("frame", "Board", "cards.js")
const { ListRow } = await load<{ ListRow: Component }>("composite", "ListRow", "index.js")
const { Footer } = await load<{ Footer: Component }>("composite", "Footer", "index.js")
const { Reveal } = await load<{ Reveal: Component }>("frame", "Reveal", "index.js")
const { Dialog } = await load<{ Dialog: Component }>("frame", "Dialog", "index.js")

const commonDir = resolve(root, "src", "common")
const css = readdirSync(commonDir)
    .filter((file) => file.endsWith(".css"))
    .map((file) => readFileSync(resolve(commonDir, file), "utf8"))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")

const render = (element: ReactElement): string => renderToStaticMarkup(element)
const problems: string[] = []
const expect = (ok: boolean, what: string): void => {
    if (!ok) problems.push(what)
}
const body = createElement("p", null, "body")
const grid = createElement(PaneGrid, { label: "Panes", areas: ["a"] })

// ---------- Page fill
for (const chrome of ["bleed", "panes"] as const) {
    const child = chrome === "panes" ? grid : body
    const inContainer = render(createElement(Page, { chrome, fill: "container" }, child))
    expect(inContainer.includes('data-grammar-page-fill="container"'), `Page ${chrome} fill="container": the page does not state data-grammar-page-fill="container"`)
    expect(inContainer.includes('data-grammar-fill-scope="container"'), `Page ${chrome} fill="container": the fill box does not state data-grammar-fill-scope="container"`)
    const inViewport = render(createElement(Page, { chrome }, child))
    expect(!inViewport.includes("data-grammar-page-fill") && !inViewport.includes("data-grammar-fill-scope"), `Page ${chrome} default: it must stay a window fill, with no container attribute`)
}
expect(/\.starci-core-page\[data-grammar-page-fill="container"\]\s*\{[^}]*block-size:\s*100%/.test(css), 'no rule makes the container page 100% of its parent')
expect(/\.starci-core-page\[data-grammar-page-fill="container"\]\s*\{[^}]*--grammar-page-inset:\s*var\(--grammar-inset-open\)/.test(css), "no rule gives the container page its compact page inset (--grammar-inset-open)")
expect(/\[data-grammar-page-fill="container"\]\s*>\s*\.starci-core-page-body\.starci-core-page-fill\s*\{[^}]*min-block-size:\s*0/.test(css), "no rule lets the container fill box shrink to its parent (min-block-size: 0)")

// ---------- Board card handle and ghost
const row = { id: "lead-7", title: "Chi Lan", description: "Wants a quote", action: { label: "Call", press: () => undefined } }
const board = render(createElement(Board, { label: "Pipeline", columns: [{ id: "new", title: "New", items: [row], empty: "None" }] }))
expect(board.includes('data-grammar-board-column="new"'), "the Board column does not carry data-grammar-board-column")
expect(board.includes('data-grammar-row-id="lead-7"') && board.includes('data-grammar-board-card="card"'), "the Board card does not carry data-grammar-row-id and data-grammar-board-card=card")
expect(board.indexOf('data-grammar-board-column="new"') < board.indexOf('data-grammar-row-id="lead-7"'), "the card is not inside its column")
let selector = ""
// Node has no CSS.escape; the id here has nothing to escape.
;(globalThis as { CSS?: { escape: (value: string) => string } }).CSS ??= { escape: (value) => value }
boardCardOf({ querySelector: (value: string) => ((selector = value), null) }, "lead-7")
expect(selector.includes("[data-grammar-board-column]") && selector.includes('[data-grammar-row-id="lead-7"]'), `boardCardOf selects by "${selector}", not by the column and row-id attributes`)
expect(typeof boardCardGhostHtml === "function", "boardCardGhostHtml is not exported")
const ghost = render(createElement(BoardCardGhost, { row }))
expect(ghost.includes('class="starci-core-board-cards"') && ghost.includes('data-grammar-board-ghost="true"'), "BoardCardGhost is not drawn in a starci-core-board-cards list")
expect(ghost.includes('aria-hidden="true"') && /\binert\b/.test(ghost), "BoardCardGhost is not aria-hidden and inert")
expect(ghost.includes('data-grammar-row-id="lead-7"') && ghost.includes('data-grammar-actions-inert="true"') && ghost.includes('data-grammar-board-card="ghost"'), "BoardCardGhost does not draw the row with inert actions and data-grammar-board-card=ghost")
expect(/\.starci-core-list-row\[data-grammar-board-card="ghost"\]\s*\{[^}]*box-shadow/.test(css), "the ghost card has no self-owned lifted shadow rule")

// ---------- ListRow inert actions and the chevron end
const list = (data: Record<string, unknown>): string => render(createElement("ul", null, createElement(ListRow, { row: { id: "r", title: "Row", ...data } })))
const inert = list({ action: { label: "Open", press: () => undefined }, actionsInert: true })
expect(inert.includes('data-grammar-actions-inert="true"') && /\binert\b/.test(inert), "ListRow actionsInert does not mark the actions inert")
const live = list({ action: { label: "Open", press: () => undefined } })
expect(!live.includes("data-grammar-actions-inert") && !/\binert\b/.test(live), "ListRow actions are inert without actionsInert")
const chevron = list({ href: "/next" })
expect(chevron.includes('data-grammar-chevron-only="true"'), "a pressable row with no command does not state data-grammar-chevron-only")
expect(/data-grammar-chevron-only="true"\]\s*>\s*\.starci-core-list-row-actions[^{]*\{[^}]*pointer-events:\s*none/.test(css), "no rule lets a press through the chevron-only end of a pressable row")
expect(/data-grammar-actions-inert="true"\]\s*\{[^}]*pointer-events:\s*none/.test(css), "no rule takes the pointer off inert actions")

// ---------- Footer
const groups = [{ id: "g", label: "Group", links: [{ id: "l", label: "Link", href: "/l" }] }]
const footer = render(createElement(Footer, { label: "Footer", brand: "Brand", groups, columns: 5, brandPlacement: "last", linkTone: "muted" }))
expect(footer.includes('data-grammar-footer-columns="5"') && footer.includes('data-grammar-footer-brand-placement="last"') && footer.includes('data-grammar-footer-link-tone="muted"'), "Footer does not state columns, brand placement and link tone")
expect(footer.indexOf("starci-core-footer-brand") < footer.indexOf("starci-core-footer-directory"), "Footer brand placement changed the source order: the brand must stay first in the source")
const plainFooter = render(createElement(Footer, { label: "Footer", brand: "Brand", groups }))
expect(!plainFooter.includes("data-grammar-footer-columns") && !plainFooter.includes("data-grammar-footer-brand-placement") && !plainFooter.includes("data-grammar-footer-link-tone"), "Footer states a column, placement or tone with none passed")
for (const count of [2, 3, 4, 5, 6]) expect(css.includes(`data-grammar-footer-columns="${String(count)}"`) || count === 2, `no Footer rule for ${String(count)} columns`)
expect(/data-grammar-footer-brand-placement="last"\]\s*\.starci-core-footer-brand\s*\{[^}]*order:\s*1/.test(css), "no rule places the brand last")
expect(/data-grammar-footer-link-tone="muted"\][^{]*\.starci-core-link\s*\{[^}]*color:\s*var\(--muted\)/.test(css), "no rule draws the links muted")
expect(/\.starci-core-footer-group-label\s*\{[^}]*color:\s*var\(--foreground\)/.test(css) && /\.starci-core-footer-group-label\s*\{[^}]*font-size:\s*var\(--grammar-type-title-section-size\)/.test(css), "Footer group label has no default foreground and section-title emphasis rule")

// ---------- Reveal
const reveal = render(createElement(Reveal, { finishBy: "10vh" }, body))
expect(reveal.includes('data-grammar-reveal-finish="true"') && reveal.includes("--grammar-reveal-finish:10vh"), "Reveal finishBy is not carried as --grammar-reveal-finish")
expect(!render(createElement(Reveal, null, body)).includes("data-grammar-reveal-finish"), "Reveal states a finish with none passed")
expect(/data-grammar-reveal-finish\][^{]*\{[^}]*animation-range:\s*entry 0px entry var\(--grammar-reveal-finish\)/.test(css), "no rule sets the entry range from --grammar-reveal-finish")

// ---------- Dialog inline
const dialog = render(createElement(Dialog, { title: "Create", description: "Name it", presentation: "inline", closeLabel: "Close", footer: createElement("span", null, "Footer") }, body))
expect(dialog.includes('data-grammar-dialog-presentation="inline"') && dialog.includes("starci-core-dialog") && dialog.includes("Create") && dialog.includes("Footer"), "the inline Dialog is not drawn with its parts")
expect(!dialog.includes("starci-core-overlay-backdrop") && !dialog.includes('role="dialog"') && !dialog.includes("aria-modal"), "the inline Dialog draws a backdrop or a modal role")
expect(dialog.includes('role="group"') && dialog.includes("aria-labelledby"), "the inline Dialog is not a labelled group")
expect(render(createElement(Dialog, { title: "Create", presentation: "inline", isOpen: false }, body)) === "", "the inline Dialog draws with isOpen={false}")
expect(/data-grammar-dialog-presentation="inline"\]\s*>\s*\.starci-core-dialog\s*\{[^}]*background:\s*var\(--overlay\)/.test(css), "no rule paints the inline Dialog's panel")

if (problems.length > 0) {
    console.error(problems.join("\n"))
    process.exit(1)
}
console.log("landing apis: Page fill, Board card handle and ghost, ListRow inert actions, Footer columns/brand/tone, Reveal finishBy and Dialog inline are rendered and ruled")
