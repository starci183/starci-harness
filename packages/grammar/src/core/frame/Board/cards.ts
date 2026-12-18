/*
 * The public handle on a Board card (0.64.80): how an app, a reel or a test finds a card in the DOM and draws a copy of it, without writing a Grammar class.
 * Plain DOM functions with no React and no hook, so they run in an effect or an event handler.
 */

/** What a Board's DOM carries: the Board root, one attribute per column (its id) and `data-grammar-row-id` (the row's id) on every card. */
const COLUMN_ATTRIBUTE = "data-grammar-board-column"
const CARD_ATTRIBUTE = "data-grammar-row-id"

/**
 * The element of the card whose row id is `id`, inside `root` (the Board's own node, or any ancestor of it), or `null`. Only a card of a column counts: a row of
 * another list in the same root is never returned. The element is the card's `<li>`: read its `getBoundingClientRect()` for where it stands, or hand it to
 * `boardCardGhostHtml` for a copy of it.
 */
export const boardCardOf = (root: ParentNode, id: string): HTMLElement | null =>
    root.querySelector<HTMLElement>(`[${COLUMN_ATTRIBUTE}] [${CARD_ATTRIBUTE}="${CSS.escape(id)}"]`)

/**
 * A copy of a card as markup, to draw it again somewhere else (a lifted card in flight, a ghost in a demo overlay), with the Board card look: the card inside its own
 * `starci-core-board-cards` list, aria-hidden and inert, carrying `data-grammar-board-ghost` (a soft shadow, no pointer). The drag state and the id of the original
 * are stripped, so the copy never answers a query for the card. For a card drawn from data, render `BoardCardGhost` instead.
 */
export const boardCardGhostHtml = (card: HTMLElement): string => {
    const copy = card.cloneNode(true) as HTMLElement
    for (const name of ["draggable", "data-grammar-row-origin", "data-grammar-board-carried", "data-grammar-row-id", "aria-hidden", "inert", "id", "tabindex"]) copy.removeAttribute(name)
    copy.setAttribute("data-grammar-board-card", "ghost")
    const list = card.ownerDocument.createElement("ul")
    list.className = "starci-core-board-cards"
    list.setAttribute("data-grammar-board-ghost", "true")
    list.setAttribute("aria-hidden", "true")
    list.setAttribute("inert", "")
    list.appendChild(copy)
    return list.outerHTML
}
