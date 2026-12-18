const GRAMMAR_ROOT_SELECTOR = ".grammar-common-root"

/**
 * Find the nearest Grammar root (`.grammar-common-root`) around `el` to host a portalled overlay
 * (such as a rich-text editor bubble menu or caret-anchored picker) so family tokens and CSS still resolve.
 *
 * Nested roots resolve to the innermost one. Falls back to `el.ownerDocument.body` when no Grammar
 * root wraps `el`, or `null` when `el` is `null`.
 */
export const overlayRootOf = (el: Element | null): HTMLElement | null => {
    if (el === null) return null
    const host = el.closest(GRAMMAR_ROOT_SELECTOR)
    if (host instanceof HTMLElement) return host
    return el.ownerDocument?.body ?? null
}
