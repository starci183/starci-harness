// The public files of the frame's own app. Most lie at the site's root, where the app asks for them; one the root lacks or holds of another app is asked for in the app's folder.

/** The address an app's public file has in the site: `moved` are the ones that lie under `base`. Everything else is given back as it is. */
export function addressesOf(base: string, moved: readonly string[], origin: string): (address: string) => string {
    const known = new Set(moved)
    return (address) => {
        if (known.size === 0 || !/^(?:\/(?!\/)|https?:)/u.test(address)) return address
        const url = new URL(address, origin)
        let file = url.pathname
        try {
            file = decodeURIComponent(file)
        } catch {
            // a name that is not encoded is looked for as it is written
        }
        return url.origin === origin && known.has(file) ? `${base}${url.pathname}${url.search}${url.hash}` : address
    }
}

/** Every address of a stylesheet's `url(...)`, changed. */
export const inStyle = (css: string, change: (address: string) => string): string => css.replaceAll(/url\(\s*(["']?)([^"')]*[^"')\s])\1\s*\)/gu, (_all, quote: string, address: string) => `url(${quote}${change(address)}${quote})`)

/** Every address of a `srcset`, changed. */
export const inSet = (set: string, change: (address: string) => string): string => set.replaceAll(/(^|,\s+)([^\s,]+)/gu, (_all, before: string, address: string) => `${before}${change(address)}`)

const SOURCES: ReadonlySet<string> = new Set(["src", "poster", "data", "href", "xlink:href"])
/** What may have got its address in another way: markup set as text, a style set from code. */
const WITH_FILES = '[src],[srcset],[poster],[data],image[href],[style*="url("]'

type Setter = (this: Element, ...args: readonly (string | null)[]) => void

/** Makes the elements of a window ask for the right file: what sets an address on a picture, a film, a sheet or a drawing. The link of an anchor is no file and stays. */
export function redirect(scope: Window & typeof globalThis, change: (address: string) => string): void {
    const changed = (element: Element, name: string, value: string): string => {
        if (element instanceof scope.HTMLAnchorElement) return value
        if (name === "srcset") return inSet(value, change)
        if (name === "style") return value.includes("url(") ? inStyle(value, change) : value
        return SOURCES.has(name) ? change(value) : value
    }
    const proto = scope.Element.prototype
    for (const name of ["setAttribute", "setAttributeNS"] as const) {
        const real = Object.getOwnPropertyDescriptor(proto, name)?.value as Setter
        Object.defineProperty(proto, name, {
            configurable: true,
            writable: true,
            value(this: Element, ...args: string[]) {
                const value = args.pop() ?? ""
                real.call(this, ...args, changed(this, (args.at(-1) ?? "").toLowerCase(), value))
            },
        })
    }
    for (const [owner, names] of [[scope.HTMLImageElement, ["src", "srcset"]], [scope.HTMLSourceElement, ["src", "srcset"]], [scope.HTMLMediaElement, ["src"]], [scope.HTMLVideoElement, ["poster"]]] as const) {
        for (const name of names) {
            const held = Object.getOwnPropertyDescriptor(owner.prototype, name)
            if (held?.set === undefined) continue
            Object.defineProperty(owner.prototype, name, {
                ...held,
                set(this: Element, value: string) {
                    held.set?.call(this, changed(this, name, value))
                },
            })
        }
    }
    const look = (element: Element): void => {
        for (const { name, value } of [...element.attributes]) if (changed(element, name.toLowerCase(), value) !== value) element.setAttribute(name, value)
    }
    new scope.MutationObserver((seen) => {
        for (const { type, target, addedNodes } of seen) {
            if (type === "attributes") look(target as Element)
            for (const node of addedNodes) {
                if (!(node instanceof scope.Element)) continue
                if (node.matches(WITH_FILES)) look(node)
                node.querySelectorAll(WITH_FILES).forEach(look)
            }
        }
    }).observe(scope.document, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] })
}
