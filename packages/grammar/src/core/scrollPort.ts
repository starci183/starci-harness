/** The element whose scroll moves `element`: its nearest ancestor that scrolls up and down, else the document. */
export const scrollPortOf = (element: Element): Element => {
    for (let at = element.parentElement; at !== null && at !== document.body; at = at.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at
    }
    return document.documentElement
}

/** The port's visible height and how far down it `element` stands while the port is not scrolled. */
export const roomInPort = (element: Element): { readonly height: number; readonly offset: number } => {
    const port = scrollPortOf(element)
    const isDocument = port === document.documentElement
    const height = isDocument ? window.innerHeight : port.clientHeight
    const offset = element.getBoundingClientRect().top - (isDocument ? 0 : port.getBoundingClientRect().top) + port.scrollTop
    return { height, offset }
}
