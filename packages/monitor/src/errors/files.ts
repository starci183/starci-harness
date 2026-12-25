import type { FramePlace } from "./event.ts"

const forward = (path: string): string => path.replaceAll("\\", "/")

/**
 * Where a file of a process stands, without the folders above the app: they name the machine, and on a developer's own the person.
 * A file of the app is `app:///<path from the root>`, one of a library starts at `node_modules/`.
 */
export const processFile = (root: string): ((path: string) => FramePlace) => {
    const base = `${forward(root).replace(/\/+$/u, "")}/`.toLowerCase()
    return (path) => {
        const file = forward(path)
        const library = file.lastIndexOf("node_modules/")
        if (library !== -1) return { filename: file.slice(library), inApp: false }
        if (file.startsWith("node:") || file === "native" || file === "<anonymous>" || file === "") return { filename: file === "" ? "<anonymous>" : file, inApp: false }
        if (file.toLowerCase().startsWith(base)) return { filename: `app:///${file.slice(base.length)}`, inApp: true }
        return { filename: file.startsWith("<data:") ? "<data>" : `app:///${file.slice(file.lastIndexOf("/") + 1)}`, inApp: true }
    }
}

const PAGE_SCRIPT: FramePlace = { filename: "app:///page", inApp: true }

/**
 * Where a script of a page stands. A file of the build is `app:///_next/...`, without host and query; a script that stands in the page itself
 * would be named by the address of the page, which can hold anything, so it is just `app:///page`.
 */
export const pageFile = (path: string): FramePlace => {
    const [address = ""] = path.split(/[?#]/u, 1)
    if (address === "" || address === "<anonymous>") return { filename: "<anonymous>", inApp: false }
    const build = address.indexOf("/_next/")
    if (build !== -1) return { filename: `app://${address.slice(build)}`, inApp: true }
    const [, scheme = "", host = ""] = /^([a-z-]+):\/\/([^/]*)/iu.exec(address) ?? []
    if (scheme.endsWith("-extension")) return { filename: `${scheme}://extension`, inApp: false }
    const script = /\/([\w.-]{1,80}\.m?js)$/u.exec(address)?.[1]
    return script === undefined ? PAGE_SCRIPT : { filename: `${host === "" ? "app:///" : `https://${host}/`}${script}`, inApp: false }
}
