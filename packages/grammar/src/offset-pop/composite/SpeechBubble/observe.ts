/** One `ResizeObserver` for every bubble on the page, so a thread of hundreds of messages costs one observer and no forced layout. */

type Paint = (width: number, height: number) => void

const painters = new WeakMap<Element, Paint>()
let observer: ResizeObserver | undefined

/** Calls `paint` with the element's border box now and whenever it changes; returns the way to stop. Nothing happens without `ResizeObserver`. */
export const observeBox = (element: HTMLElement, paint: Paint): (() => void) => {
    if (typeof ResizeObserver === "undefined") return () => {}
    observer ??= new ResizeObserver((entries) => {
        for (const entry of entries) {
            const box = entry.borderBoxSize?.[0]
            const target = entry.target as HTMLElement
            painters.get(target)?.(box?.inlineSize ?? target.offsetWidth, box?.blockSize ?? target.offsetHeight)
        }
    })
    painters.set(element, paint)
    observer.observe(element, { box: "border-box" })
    return () => {
        painters.delete(element)
        observer?.unobserve(element)
    }
}
