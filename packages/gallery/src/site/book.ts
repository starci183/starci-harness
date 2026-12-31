// The book: the package's own app (names, wall, large view, sheet, reviews), built with the things as its data.
import fs from "node:fs"
import path from "node:path"
import tailwind from "@tailwindcss/postcss"
import type { InlineConfig, Plugin } from "vite"
import type { GalleryConfig } from "../config.ts"
import { galleryLocale } from "../labels.ts"
import type { LoadedShapes } from "../shape.ts"
import { own } from "./bundle.ts"
import { viteCacheOf } from "./cache.ts"

const VIRTUAL_DATA = "virtual:starci-gallery/data"

const NO_SCREENS = { areas: [], screens: {}, flows: [], counts: { total: 0, matches: 0, differs: 0, stale: 0, unrecorded: 0, notCoded: 0, hidden: 0 } }

/** A thing without the notes of its review and why it is drawn so. */
const withoutReviews = (thing: LoadedShapes): LoadedShapes => ({
    ...thing,
    review: null,
    status: "none",
    states: {},
    layout: thing.layout.map((part) => ({ ...part, why: null, answer: null })),
    considered: [],
})

/** The data module of the book. A built one carries no source path and no route, and reviews only when the config says `publicReviews`. */
export function bookData(config: GalleryConfig, things: readonly LoadedShapes[], isBuilt: boolean): string {
    const showsReviews = !isBuilt || config.publicReviews === true
    const shown = showsReviews ? things : things.map(withoutReviews)
    const shapes = isBuilt ? shown.map((thing) => ({ ...thing, folder: "", at: null })) : shown
    return `export default ${JSON.stringify({ app: config.title, locale: galleryLocale(config.locale), devUrl: null, showsReviews, model: NO_SCREENS, shapes })}`
}

/** `things` is asked each time the data is loaded, so the server that follows the code can change them. */
export function bookVite(cache: string, config: GalleryConfig, things: () => readonly LoadedShapes[], isBuilt: boolean): InlineConfig {
    const work = `${cache}/work/book`
    fs.mkdirSync(work, { recursive: true })
    fs.writeFileSync(
        `${work}/index.html`,
        `<!doctype html><html lang="${config.locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>${config.title.replaceAll("<", "")}</title></head><body><div id="root"></div><script type="module" src="./entry.js"></script></body></html>\n`,
    )
    fs.writeFileSync(`${work}/entry.js`, `import ${JSON.stringify(own("app/main").replace(/\.ts$/u, ".tsx"))}\n`)
    const data: Plugin = {
        name: "starci-gallery:book",
        resolveId: (id) => (id === VIRTUAL_DATA ? `\0${VIRTUAL_DATA}` : null),
        load: (id) => (id === `\0${VIRTUAL_DATA}` ? bookData(config, things(), isBuilt) : null),
    }
    return {
        configFile: false,
        root: work,
        envDir: work,
        cacheDir: viteCacheOf(cache, "book", path.dirname(own("app/main"))),
        publicDir: false,
        logLevel: "warn",
        base: "/",
        plugins: [data],
        css: { postcss: { plugins: [tailwind()] } },
        resolve: { dedupe: ["react", "react-dom"] },
        server: { fs: { allow: [cache, path.dirname(own("app/main"))] } },
    }
}
