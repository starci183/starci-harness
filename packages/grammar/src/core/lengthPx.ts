/** A length a sheet wrote on an element (`16px`, `1rem`), in CSS pixels: a custom property is read as it was written, so a rem one is turned by the root's size. 0 when there is none. */
export const lengthPx = (element: Element, property: string): number => {
    const written = getComputedStyle(element).getPropertyValue(property).trim()
    const size = Number.parseFloat(written) || 0
    return written.endsWith("rem") ? size * Number.parseFloat(getComputedStyle(document.documentElement).fontSize) : size
}
