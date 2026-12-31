// The render engine: an entry module served with the front end of an app and opened in a browser. It reads no draft module.
import { createServer as createSocket } from "node:net"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, relative, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { stripVTControlCharacters } from "node:util"
import type TypeScript from "typescript"
import type * as Vite from "vite"
import type { AliasOptions, InlineConfig, Plugin, ViteDevServer } from "vite"
import type { PlaywrightBrowser, PlaywrightPage } from "./playwright-types.ts"
import { SHOT_HEIGHTS } from "./viewport.ts"

const STILL_TRIES = 20
const FAMILIES: Readonly<Record<string, string>> = { core: "CoreGrammarRoot", "offset-pop": "OffsetPopGrammarRoot" }

/** The front end of an app a draft is drawn with. */
export interface FrontEnd {
    /** The folder of the Next app (`fe/apps/<name>`). */
    readonly folder: string
    /** `core` or `offset-pop`: the root of its Grammar family wraps every element. */
    readonly family: string
}

/** Finds the front end in `hfs.json` of `repoRoot`: the next app marked `signIn`, else the first, and `sides.fe.grammar`. */
export function findFrontEnd(repoRoot: string): FrontEnd {
    const file = join(repoRoot, "hfs.json")
    if (!existsSync(file)) throw new Error(`no hfs.json in ${repoRoot}: run this at the root of the app`)
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { sides?: { fe?: { grammar?: string; apps?: readonly { name: string; kind: string; signIn?: boolean }[] } } }
    const fe = parsed.sides?.fe
    const apps = (fe?.apps ?? []).filter((app) => app.kind === "next")
    const app = apps.find((one) => one.signIn === true) ?? apps[0]
    if (app === undefined) throw new Error("hfs.json declares no next app in sides.fe.apps")
    const family = fe?.grammar
    if (family === undefined || !Object.hasOwn(FAMILIES, family)) throw new Error(`hfs.json sides.fe.grammar must be ${Object.keys(FAMILIES).join(" or ")} (got ${String(family)})`)
    return { folder: join(repoRoot, "fe", "apps", app.name), family }
}

/** The first of `folders` from which `name` resolves, as the path of its `package.json` folder. */
export function packageFolder(name: string, folders: readonly string[]): string {
    for (const folder of folders) {
        try {
            return dirname(createRequire(join(folder, "package.json")).resolve(`${name}/package.json`))
        } catch {
            continue
        }
    }
    throw new Error(`${name} is not installed in the app: run npm install at its root and in fe/gallery/`)
}

/** The line that imports the Grammar root of the app's family as `Root`. */
export const rootImport = (front: FrontEnd): string => `import { ${FAMILIES[front.family] ?? ""} as Root } from "@starci/grammar/${front.family}"`

/** The `paths` of the front end's tsconfig as vite aliases: exact keys first, then the longest prefix. */
export function tsAliases(ts: typeof TypeScript, folder: string): readonly { readonly find: RegExp; readonly replacement: string }[] {
    const file = join(folder, "tsconfig.json")
    if (!existsSync(file)) return []
    const read = ts.readConfigFile(file, (path) => ts.sys.readFile(path))
    const host = { ...ts.sys, readDirectory: (): string[] => [] }
    const { options } = ts.parseJsonConfigFileContent(read.config, host, folder, undefined, file)
    const base = options.baseUrl ?? (typeof options.pathsBasePath === "string" ? options.pathsBasePath : folder)
    const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")
    return Object.entries(options.paths ?? {})
        .toSorted(([left], [right]) => Number(left.includes("*")) - Number(right.includes("*")) || right.length - left.length)
        .flatMap(([key, targets]) => {
            const target = targets[0]
            if (target === undefined) return []
            const [before = "", after] = key.split("*")
            const find = after === undefined ? new RegExp(`^${escape(key)}$`, "u") : new RegExp(`^${escape(before)}(.*)${escape(after)}$`, "u")
            return [{ find, replacement: resolve(base, target).replaceAll("\\", "/").replace("*", "$1") }]
        })
}

/** The stubs of the Next runtime: what a presentational component calls, with no router behind it. */
const NEXT_STUBS: Readonly<Record<string, string>> = {
    navigation: `const nothing = () => {}
export const useRouter = () => ({ push: nothing, replace: nothing, back: nothing, forward: nothing, refresh: nothing, prefetch: nothing })
export const usePathname = () => "/"
export const useSearchParams = () => new URLSearchParams()
export const useParams = () => ({})
export const useSelectedLayoutSegment = () => null
export const useSelectedLayoutSegments = () => []
export const useServerInsertedHTML = nothing
export const redirect = nothing
export const permanentRedirect = nothing
export const notFound = nothing
export const RedirectType = { push: "push", replace: "replace" }
`,
    link: `import { createElement } from "react"
export default function Link({ href, prefetch, replace, scroll, ...rest }) {
    return createElement("a", { ...rest, href: typeof href === "string" ? href : (href?.pathname ?? "#") })
}
`,
    image: `import { createElement } from "react"
export default function Image({ src, fill, priority, loader, unoptimized, placeholder, blurDataURL, quality, ...rest }) {
    return createElement("img", { ...rest, src: typeof src === "string" ? src : src.src })
}
`,
}

/** Whether `file` is `folder` or lies in it. */
export const isInside = (folder: string, file: string): boolean => {
    const path = relative(folder, file)
    return path === "" || (!path.startsWith(`..${sep}`) && path !== ".." && !/^[A-Za-z]:/u.test(path))
}

const PAGE = `<!doctype html><html lang="vi" data-theme="light" class="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/__draft.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/entry.js"></script></body></html>
`

/** What a page may hold one copy of only: whoever imports it gets the one of the front end. */
const SINGLE = /^(?:react|react-dom|react-aria-components|@heroui\/react|@starci\/grammar)(?:\/|$)/u

const isBare = (source: string): boolean => !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("\0") && !source.startsWith("virtual:") && !/^[A-Za-z]:/u.test(source)

/** A module outside the app has no `node_modules` of its own: its bare imports resolve as they do in the front end, and so do the single copies. */
export function resolveFromFrontEnd(repoRoot: string, folder: string): Plugin {
    // vite takes the folder of the importer only when the file exists.
    const from = join(folder, "package.json").replaceAll("\\", "/")
    return {
        name: "starci-draft-resolve",
        enforce: "pre",
        async resolveId(source, importer, options) {
            if (importer === undefined || !isBare(source)) return null
            const file = importer.split("?")[0] ?? importer
            const outside = !isInside(repoRoot, resolve(file)) && !file.includes("/node_modules/")
            if (!outside && !SINGLE.test(source)) return null
            return this.resolve(source, from, { ...options, skipSelf: true })
        },
    }
}

const serveStyles = (css: string): Plugin => ({
    name: "starci-draft-styles",
    configureServer(server) {
        server.middlewares.use("/__draft.css", (_request, response) => {
            response.setHeader("content-type", "text/css; charset=utf-8")
            response.end(css)
        })
    },
})

const freePort = (): Promise<number> =>
    new Promise((done, fail) => {
        const socket = createSocket()
        socket.once("error", fail)
        socket.listen(0, "127.0.0.1", () => {
            const address = socket.address()
            socket.close(() => {
                if (address === null || typeof address === "string") fail(new Error("no free port on 127.0.0.1"))
                else done(address.port)
            })
        })
    })

/** What a render server is told: the app, a scratch folder and the entry module that mounts into `#root`. */
export interface ServeOptions {
    readonly repoRoot: string
    readonly front: FrontEnd
    /** A scratch folder the server's files stand in; the caller removes it. */
    readonly work: string
    readonly aliases: readonly { readonly find: RegExp; readonly replacement: string }[]
    /** The source of the entry module. */
    readonly entry: string
    /** Folders outside the app and `work` that the entry reads from. */
    readonly allow: readonly string[]
}

/** The app's `globals.css` through its own Tailwind, as its Next build does; vite's CSS pipeline cannot follow its package imports. */
const compileStyles = async (folder: string): Promise<string> => {
    const file = join(folder, "src", "app", "globals.css")
    if (!existsSync(file)) return ""
    const fromApp = createRequire(join(folder, "package.json"))
    type Plugin = (options: object) => object
    const tailwind = fromApp("@tailwindcss/postcss") as Plugin & { default?: Plugin }
    const postcss = createRequire(fromApp.resolve("@tailwindcss/postcss"))("postcss") as (plugins: object[]) => { process: (css: string, options: object) => Promise<{ css: string }> }
    const result = await postcss([(tailwind.default ?? tailwind)({ base: folder, optimize: false })]).process(readFileSync(file, "utf8"), { from: file })
    return result.css
}

/** Serves `entry` with the front end of the app on a free port of 127.0.0.1; `faults` gathers what vite could not transform. */
export const serve = async (opts: ServeOptions): Promise<{ readonly server: ViteDevServer; readonly url: string; readonly faults: readonly string[] }> => {
    const { repoRoot, front, work } = opts
    const folders = [join(repoRoot, "fe", "gallery"), front.folder, repoRoot]
    const vite = (await import(pathToFileURL(join(packageFolder("vite", folders), "dist", "node", "index.js")).href)) as typeof Vite
    const styles = await compileStyles(front.folder)
    const alias: { find: RegExp; replacement: string }[] = []
    for (const [name, code] of Object.entries(NEXT_STUBS)) {
        const file = join(work, `next-${name}.js`)
        writeFileSync(file, code)
        alias.push({ find: new RegExp(`^next/${name}(\\.js)?$`, "u"), replacement: file.replaceAll("\\", "/") })
    }
    writeFileSync(join(work, "index.html"), PAGE)
    writeFileSync(join(work, "entry.js"), opts.entry)
    const port = await freePort()
    // What vite could not transform is only in its log: keep it, for the refusal names it.
    const faults: string[] = []
    const logger = vite.createLogger("silent")
    logger.error = (message) => {
        faults.push(oneLine(stripVTControlCharacters(message)))
    }
    const config: InlineConfig = {
        configFile: false,
        envDir: work,
        root: work,
        publicDir: join(front.folder, "public"),
        cacheDir: join(work, ".vite"),
        customLogger: logger,
        plugins: [resolveFromFrontEnd(repoRoot, front.folder), serveStyles(styles)],
        // A workspace library may ship CommonJS: kept at its node_modules path, vite bundles it as a dependency, as the app's Next build takes it.
        resolve: { alias: [...alias, ...opts.aliases] satisfies AliasOptions, preserveSymlinks: true },
        define: { "process.env.NODE_ENV": JSON.stringify("development"), "process.env": "{}" },
        esbuild: { jsx: "automatic" },
        css: { postcss: {} },
        optimizeDeps: { include: ["react", "react/jsx-runtime", "react/jsx-dev-runtime", "react-dom/client"] },
        server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [work, repoRoot, ...opts.allow] } },
    }
    const server = await vite.createServer(config)
    try {
        await server.listen()
    } catch (error) {
        await server.close()
        throw error
    }
    return { server, url: `http://127.0.0.1:${String(port)}/`, faults }
}

/** A message as one line of a report. */
export const oneLine = (text: string): string => text.replaceAll(/\s+/gu, " ").trim().slice(0, 300)

/** Waits until two frames a moment apart are the same: a graph has laid itself out. */
export const waitStill = async (page: PlaywrightPage): Promise<boolean> => {
    let last = await page.screenshot({ animations: "disabled" })
    for (let attempt = 0; attempt < STILL_TRIES; attempt += 1) {
        await page.waitForTimeout(300)
        const next = await page.screenshot({ animations: "disabled" })
        if (next.equals(last)) return true
        last = next
    }
    return false
}

/** Opens `url` at a picture width and waits for the entry to say `window.__draft.ready`; `errors` gathers what goes wrong. */
export const openPage = async (browser: PlaywrightBrowser, url: string, width: keyof typeof SHOT_HEIGHTS, scale: number): Promise<{ page: PlaywrightPage; errors: string[]; close: () => Promise<void> }> => {
    const context = await browser.newContext({ viewport: { width, height: SHOT_HEIGHTS[width] }, deviceScaleFactor: scale, locale: "vi-VN", colorScheme: "light", isMobile: width < 600, reducedMotion: "reduce" })
    const page = await context.newPage()
    const errors: string[] = []
    page.on("pageerror", (error) => {
        errors.push(oneLine(error.message))
    })
    page.on("console", (message) => {
        // React Flow only warns when its frame has no height, and then draws nothing.
        if (message.type() === "error" || message.text().startsWith("[React Flow]")) errors.push(oneLine(message.text()))
    })
    page.on("response", (response) => {
        if (response.status() >= 400) errors.push(`${String(response.status())} ${response.url()}`)
    })
    try {
        await page.goto(url, { waitUntil: "load", timeout: 120000 })
        await page.waitForFunction(() => (window as unknown as { __draft?: { ready?: boolean } }).__draft?.ready === true, undefined, { timeout: 60000 })
    } catch {
        errors.push("the module did not load")
    }
    return { page, errors, close: () => context.close() }
}
