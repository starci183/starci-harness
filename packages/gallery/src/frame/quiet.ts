// A frame keeps to itself: the clock its data fixes, light, reduced motion, and no scroll or focus that moves the page round it.

/** `Date` standing still at an instant. */
export function fixedDate(real: DateConstructor, instant: number): DateConstructor {
    return class extends real {
        constructor(...args: unknown[]) {
            if (args.length === 0) super(instant)
            else super(...(args as [number]))
        }
        static override now(): number {
            return instant
        }
    } as DateConstructor
}

/** What a browser remembers, of one frame alone: the frames of the gallery share an origin, and one would read what another left. */
export function memoryOf(kept: Readonly<Record<string, unknown>>): Storage {
    const held = new Map(Object.entries(kept).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]))
    return {
        get length() {
            return held.size
        },
        clear: () => {
            held.clear()
        },
        getItem: (key) => held.get(key) ?? null,
        key: (index) => [...held.keys()][index] ?? null,
        removeItem: (key) => {
            held.delete(key)
        },
        setItem: (key, value) => {
            held.set(key, value)
        },
    }
}

/** What a media query is forced to say; null leaves it to the browser. */
export const forced = (query: string): boolean | null => (/prefers-reduced-motion:\s*reduce/u.test(query) ? true : /prefers-color-scheme:\s*dark/u.test(query) ? false : null)

const stay = (): void => {
    // nothing changes while a frame stands still
}

export function calm(now: string | null): void {
    if (now !== null) window.Date = fixedDate(window.Date, new window.Date(now).getTime())
    const match = window.matchMedia.bind(window)
    window.matchMedia = (query: string): MediaQueryList => {
        const value = forced(query)
        if (value === null) return match(query)
        // the two older names are still called by libraries of an app
        const never = Object.fromEntries(["addEventListener", "removeEventListener", "addListener", "removeListener"].map((name) => [name, stay]))
        return { ...never, matches: value, media: query, onchange: null, dispatchEvent: () => false } as unknown as MediaQueryList
    }
    // read by name: the method is taken to be called on whatever it is asked of
    const focus: (this: HTMLElement, options?: FocusOptions) => void = Reflect.get(HTMLElement.prototype, "focus")
    HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions): void {
        focus.call(this, { ...options, preventScroll: true })
    }
    // an element is brought into view inside its own scrolling boxes only, never the frame or the page round it
    Element.prototype.scrollIntoView = function (this: Element): void {
        for (let at = this.parentElement; at !== null; at = at.parentElement) {
            if (at.scrollHeight <= at.clientHeight || !/auto|scroll/u.test(getComputedStyle(at).overflowY)) continue
            const outer = at.getBoundingClientRect()
            const inner = this.getBoundingClientRect()
            if (inner.bottom > outer.bottom) at.scrollTop += inner.bottom - outer.bottom
            else if (inner.top < outer.top) at.scrollTop -= outer.top - inner.top
        }
    }
}
