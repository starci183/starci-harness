// The frames of one app: its own Vite bundle with its own stylesheet, the same for a build and for the server that follows the code.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import type { InlineConfig, Plugin } from "vite"
import type { GalleryConfig } from "../config.ts"
import { viteCacheOf } from "./cache.ts"
import { facesOf, fontClasses, fontStub, fontsOf } from "./fonts.ts"
import { addressesOf, inStyle } from "../frame/public.ts"
import { aliasesOf, appFiles, definesOf, sourceFolders, sourcesOf } from "./project.ts"
import type { Alias, AppFiles, Project } from "./project.ts"
import { publicBase, publicFiles } from "./public.ts"
import { pagesRoot } from "./routes.ts"
import { writeStubs } from "./stubs.ts"

const APP_MODULE = "virtual:starci-gallery/app"
/** In place of a stylesheet every frame already has. */
const SHEET_MODULE = "\0starci-gallery:sheet"
const here = path.dirname(fileURLToPath(import.meta.url)).replaceAll("\\", "/")
/** This package's own folder, wherever it is installed. */
const PACKAGE = `${path.resolve(here, "..", "..").replaceAll("\\", "/")}/`
/** A module of this package, beside this one: compiled in `dist`, a source in the specs. */
export const own = (file: string): string => path.resolve(here, "..", `${file}${path.extname(fileURLToPath(import.meta.url))}`).replaceAll("\\", "/")

/** Libraries that must be one copy: the app's own, also when this package or a stand-in imports them. */
const SHARED = /^(?:react|react-dom|react-aria-components|@heroui\/react|@starci\/grammar|next-intl|use-intl|swr)(?:\/|$)/u

export interface Drawn {
    /** Files of the app's pages and layouts the jobs name. */
    readonly pages: ReadonlySet<string>
    readonly layouts: ReadonlySet<string>
}

export interface Frames {
    readonly app: string
    readonly files: AppFiles
    readonly work: string
    /** The stylesheet of the app with its faces. */
    readonly css: () => Promise<string>
    readonly vite: InlineConfig
}

function appModule(project: Project, files: AppFiles, config: GalleryConfig, drawn: () => Drawn, base: string, moved: readonly string[]): Plugin {
    const root = pagesRoot(files.dir)
    const map = (names: ReadonlySet<string>): string => `{${[...names].sort().map((name) => `${JSON.stringify(name)}: () => import(${JSON.stringify(path.posix.normalize(`${root}/${name}`))})`).join(",\n")}}`
    return {
        name: "starci-gallery:app",
        enforce: "pre",
        async resolveId(source, importer, options) {
            if (source === APP_MODULE) return `\0${APP_MODULE}`
            // a file that brings its own document imports the app's stylesheet, as its root layout does
            if (importer !== undefined && source.endsWith(".css")) {
                const sheet = path.resolve(path.dirname(importer), source).replaceAll("\\", "/")
                if (sheet === files.css || files.sheets.includes(sheet)) return SHEET_MODULE
            }
            if (importer === undefined || /^[./\0]|^[A-Za-z]:|^virtual:/u.test(source)) return null
            // what the package or a stand-in imports resolves from the app, and the shared libraries resolve from it wherever they are imported
            const from = importer.replaceAll("\\", "/")
            const isOutside = !from.startsWith(`${project.root}/`) || from.startsWith(`${project.gallery}/`) || from.startsWith(PACKAGE)
            if (!isOutside && !SHARED.test(source)) return null
            return this.resolve(source, `${files.dir}/package.json`, { ...options, skipSelf: true })
        },
        load(id) {
            if (id === SHEET_MODULE) return "export {}"
            if (id !== `\0${APP_MODULE}`) return null
            const providers = files.providers === null ? `import { createElement } from "react"\nimport { NextIntlClientProvider } from "next-intl"\nexport const Providers = (props) => createElement(NextIntlClientProvider, props)` : `export { Providers } from ${JSON.stringify(files.providers)}`
            const { pages, layouts } = drawn()
            return [
                providers,
                `import words from ${JSON.stringify(files.words)}`,
                "export const messages = words",
                `export const publicBase = ${JSON.stringify(base)}`,
                `export const movedFiles = ${JSON.stringify(moved)}`,
                `export const locale = ${JSON.stringify(config.locale)}`,
                `export const timeZone = ${config.timeZone === undefined ? "Intl.DateTimeFormat().resolvedOptions().timeZone" : JSON.stringify(config.timeZone)}`,
                `export const pages = ${map(pages)}`,
                `export const layouts = ${map(layouts)}`,
            ].join("\n")
        },
    }
}

/** What stops the frame moving, and lets it fill its window. */
const STILL_CSS = "html,body{margin:0;height:100%}#root{min-height:100%;display:flex;flex-direction:column}nextjs-portal{display:none}\n*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important}"

interface Processor {
    process: (css: string, options: { from: string }) => Promise<{ css: string }>
}

/** A stylesheet that imports one of a workspace package takes its source, as the code does: no package needs to be built first. */
export const fromSource = (css: string, file: string, aliases: readonly Alias[]): string =>
    css.replaceAll(/(@import\s+)(["'])([^"']+\.css)\2/gu, (all, start: string, quote: string, name: string) => {
        const alias = aliases.find((one) => one.find.test(name))
        if (alias === undefined) return all
        const inside = path.relative(path.dirname(file), name.replace(alias.find, alias.replacement)).replaceAll("\\", "/")
        return `${start}${quote}${inside.startsWith(".") ? inside : `./${inside}`}${quote}`
    })

/** The app's `globals.css` through the app's own Tailwind. */
async function styleOf(files: AppFiles, aliases: readonly Alias[]): Promise<string> {
    if (files.css === null) return ""
    const fromApp = createRequire(`${files.dir}/package.json`)
    const tailwindFile = fromApp.resolve("@tailwindcss/postcss")
    const tailwind = fromApp(tailwindFile) as { default?: (options: unknown) => unknown }
    const make = tailwind.default ?? (tailwind as unknown as (options: unknown) => unknown)
    const postcss = createRequire(tailwindFile)("postcss") as (plugins: unknown[]) => Processor
    return (await postcss([make({ base: files.dir, optimize: true })]).process(fromSource(fs.readFileSync(files.css, "utf8"), files.css, aliases), { from: files.css })).css
}

const html = (locale: string, classes: string, base: string, jobs: string): string =>
    `<!doctype html><html lang="${locale}" data-jobs="${jobs}" data-theme="light" class="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="connect-src 'self'; img-src 'self' data: blob:"><link rel="icon" href="data:,"><link rel="stylesheet" href="${base}app.css"></head><body class="${classes}"><div id="root"></div><script type="module" src="./entry.js"></script></body></html>\n`

/** React by its folder in the app: the gallery's own install may hold a second copy, and the dev server would bundle that one for the frames. */
function reactOf(files: AppFiles): Alias[] {
    const fromApp = createRequire(`${files.dir}/package.json`)
    return ["react", "react-dom"].map((name) => ({ find: new RegExp(`^${name}(?=/|$)`, "u"), replacement: path.dirname(fromApp.resolve(`${name}/package.json`)).replaceAll("\\", "/") }))
}

/** Everything the frames of an app are built from. `out` receives the faces; `drawn` names the pages and layouts, asked each time the module is written. */
export async function framesOf(project: Project, app: string, config: GalleryConfig, cache: string, out: string, drawn: () => Drawn): Promise<Frames> {
    const files = appFiles(project, app, config)
    const sources = sourcesOf(sourceFolders(project, app))
    const faces = facesOf(sources)
    const work = `${cache}/work/${app}`
    fs.rmSync(work, { recursive: true, force: true })
    fs.mkdirSync(work, { recursive: true })
    const stubs = writeStubs(work, fontStub(faces))
    const base = `/frames/${app}/`
    fs.writeFileSync(`${work}/shape.html`, html(config.locale, fontClasses(faces), base, `/data/${app}`))
    fs.writeFileSync(`${work}/entry.js`, `import ${JSON.stringify(own("frame/entry"))}\n`)
    const moved = publicFiles(project).moved.get(app) ?? []
    const change = addressesOf(publicBase(app), moved, "http://gallery.invalid")
    const fonts = await fontsOf(faces, `${cache}/fonts`, out)
    return {
        app,
        files,
        work,
        css: async () => [fonts, STILL_CSS, inStyle([await styleOf(files, aliasesOf(project, app)), ...files.sheets.map((file) => fs.readFileSync(file, "utf8"))].join("\n"), change)].join("\n"),
        vite: {
            configFile: false,
            root: work,
            envDir: work,
            cacheDir: viteCacheOf(cache, app, files.dir),
            publicDir: false,
            logLevel: "warn",
            base,
            plugins: [appModule(project, files, config, drawn, publicBase(app), moved)],
            resolve: { alias: [...stubs, ...reactOf(files), ...aliasesOf(project, app)] },
            define: definesOf(sources, config),
            esbuild: { jsx: "automatic", keepNames: true, legalComments: "none" },
            css: { postcss: {} },
        },
    }
}
