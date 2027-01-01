// Stand-ins for the Next runtime and the server side of next-intl: a frame has no server and no router.
import fs from "node:fs"
import path from "node:path"
import type { Alias } from "./project.ts"

const STUBS: Readonly<Record<string, string>> = {
    "next/navigation": `const at = () => window.__route ?? { params: {}, search: "", pathname: "/", segments: [] }
const nothing = () => {}
const router = { push: nothing, replace: nothing, back: nothing, forward: nothing, refresh: nothing, prefetch: nothing }
export const useRouter = () => router
export const usePathname = () => at().pathname
let params, search
export const useSearchParams = () => (search ??= new URLSearchParams(at().search))
export const useParams = () => (params ??= at().params)
export const useSelectedLayoutSegment = () => at().segments[0] ?? null
export const useSelectedLayoutSegments = () => at().segments
export const useServerInsertedHTML = nothing
export const redirect = (to) => { throw Object.assign(new Error("gallery: redirect to " + JSON.stringify(to)), { digest: "NEXT_REDIRECT;replace;/;307;" }) }
export const permanentRedirect = redirect
export const notFound = () => { throw Object.assign(new Error("the page calls notFound() and no not-found stands over it"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }) }
export const RedirectType = { push: "push", replace: "replace" }
export const unstable_rethrow = nothing
`,
    "next-intl/navigation": `import { createElement, forwardRef } from "react"
import * as nav from "next/navigation"
const text = (href) => typeof href === "string" ? href : (href?.pathname ?? "#")
export const createNavigation = () => ({
    Link: forwardRef(({ href, locale, prefetch, replace, scroll, ...rest }, ref) => createElement("a", { ...rest, ref, href: text(href) })),
    useRouter: nav.useRouter, usePathname: nav.usePathname, redirect: nav.redirect, permanentRedirect: nav.redirect, getPathname: ({ href }) => text(href),
})
export const createSharedPathnamesNavigation = createNavigation
export const createLocalizedPathnamesNavigation = createNavigation
`,
    "next/link": `import { createElement, forwardRef } from "react"
export default forwardRef(function Link({ href, prefetch, replace, scroll, legacyBehavior, ...rest }, ref) {
    return createElement("a", { ...rest, ref, href: typeof href === "string" ? href : (href?.pathname ?? "#") })
})
`,
    "next/image": `import { createElement } from "react"
export default function Image({ src, fill, priority, loader, unoptimized, placeholder, blurDataURL, quality, style, ...rest }) {
    return createElement("img", { ...rest, style: fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", ...style } : style, src: typeof src === "string" ? src : src.src })
}
`,
    "next/script": `export default () => null
`,
    "next/dynamic": `import { createElement, lazy, Suspense } from "react"
export default (load, options = {}) => {
    const Lazy = lazy(async () => { const m = await load(); return { default: m?.default ?? m } })
    return (props) => createElement(Suspense, { fallback: options.loading ? createElement(options.loading) : null }, createElement(Lazy, props))
}
`,
    "server-only": `export {}
`,
    "client-only": `export {}
`,
    "next/headers": `export const headers = async () => new Headers()
export const cookies = async () => ({ get: () => undefined, getAll: () => [], has: () => false })
`,
    "next-intl/server": `import { createTranslator, createFormatter } from "use-intl/core"
const env = () => window.__intl
export const getTranslations = async (ask) => createTranslator({ ...env(), namespace: typeof ask === "string" ? ask : ask?.namespace })
export const getLocale = async () => env().locale
export const getMessages = async () => env().messages
export const getTimeZone = async () => env().timeZone
export const getNow = async () => new Date()
export const getFormatter = async () => createFormatter(env())
export const setRequestLocale = () => {}
export const getRequestConfig = (make) => make
`,
}

/** Writes the stand-ins into a folder and names them in place of the modules; `font` is the source of the `next/font/google` of this app. */
export function writeStubs(work: string, font: string): Alias[] {
    return Object.entries({ ...STUBS, "next/font/google": font }).map(([name, code]) => {
        const file = path.join(work, `stub-${name.replaceAll("/", "-")}.js`)
        fs.writeFileSync(file, code)
        return { find: new RegExp(`^${name}(?:\\.js)?$`, "u"), replacement: file.replaceAll("\\", "/") }
    })
}
