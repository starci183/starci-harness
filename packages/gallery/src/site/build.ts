// The gallery as static files in `fe/gallery/dist`: the book, one bundle of frames for each app, and the jobs with their finished answers. The folder holds no schema,
// no path of this computer, no source map and no environment value.
import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"
import { build as viteBuild, loadConfigFromFile } from "vite"
import type { GalleryConfig } from "../config.ts"
import { isRecord } from "../records.ts"
import { bookVite } from "./book.ts"
import { framesOf } from "./bundle.ts"
import { brokenOf, contentOf, isPublicFile, publicNames } from "./content.ts"
import { projectOf } from "./project.ts"

export interface BuildReport {
    readonly things: number
    readonly shapes: number
    readonly seconds: number
    readonly files: number
    readonly megabytes: number
    readonly gzipMegabytes: number
    /** What cannot be drawn, known before a browser opens. */
    readonly broken: readonly string[]
    /** What a public folder must not hold, found in a file of this one. */
    readonly leaks: readonly string[]
    readonly out: string
}

export async function configOf(gallery: string): Promise<GalleryConfig> {
    const file = path.join(gallery, "gallery.config.ts")
    if (!fs.existsSync(file)) throw new Error(`no gallery.config.ts in ${gallery}`)
    const loaded = await loadConfigFromFile({ command: "build", mode: "production" }, file, gallery, "silent")
    const config: unknown = loaded?.config
    if (!isRecord(config) || typeof config.title !== "string" || typeof config.locale !== "string") throw new Error("gallery.config.ts needs `title` and `locale`: export default defineGallery({ title, locale })")
    return config as unknown as GalleryConfig
}

const LEAKS: readonly (readonly [string, RegExp])[] = [
    ["a schema", /^\s*(?:schema\s*\{|type Query\s*\{)/mu],
    ["a token", /eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/u],
    ["a source map", /\/\/# sourceMappingURL=data:/u],
]

/** The files of a folder that hold what a public build must not. */
export function leaksOf(out: string, root: string): string[] {
    const local = new RegExp(`${root.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&").replaceAll("/", "[\\\\/]+")}|/@fs/`, "iu")
    return fs.readdirSync(out, { recursive: true, encoding: "utf8" }).flatMap((name) => {
        const file = path.join(out, name)
        if (!/\.(?:js|css|html|json|svg|map)$/u.test(file)) return []
        const text = fs.readFileSync(file, "utf8")
        const found = [...LEAKS, ["a path of this computer", local] as const].filter(([, pattern]) => pattern.test(text)).map(([what]) => `${what}: ${name.replaceAll("\\", "/")}`)
        return file.endsWith(".map") ? [...found, `a source map: ${name}`] : found
    })
}

function sizesOf(out: string): { readonly files: number; readonly megabytes: number; readonly gzipMegabytes: number } {
    const files = fs.readdirSync(out, { recursive: true, encoding: "utf8" }).map((name) => path.join(out, name)).filter((file) => fs.statSync(file).isFile())
    let raw = 0
    let zipped = 0
    for (const file of files) {
        const bytes = fs.readFileSync(file)
        raw += bytes.length
        zipped += /\.(?:woff2|png|webp|jpg)$/u.test(file) ? bytes.length : zlib.gzipSync(bytes).length
    }
    return { files: files.length, megabytes: Math.round(raw / 1e4) / 100, gzipMegabytes: Math.round(zipped / 1e4) / 100 }
}

export const cacheOf = (gallery: string): string => `${gallery}/node_modules/.cache/starci-gallery`

export async function build(gallery: string): Promise<BuildReport> {
    const started = Date.now()
    const project = projectOf(gallery)
    const config = await configOf(project.gallery)
    const cache = cacheOf(project.gallery)
    const out = `${project.gallery}/dist`
    fs.rmSync(out, { recursive: true, force: true })
    fs.mkdirSync(out, { recursive: true })
    const content = contentOf(project, config)
    for (const [name, file] of publicNames(project)) fs.cpSync(file, `${out}/${name}`, { recursive: true, filter: isPublicFile })
    for (const [app, jobs] of content.apps) {
        const data = `${out}/data/${app}`
        fs.mkdirSync(data, { recursive: true })
        for (const [name, job] of jobs.jobs) fs.writeFileSync(`${data}/${name}.json`, JSON.stringify(job))
        for (const [name, error] of jobs.broken) fs.writeFileSync(`${data}/${name}.json`, JSON.stringify({ error }))
        fs.writeFileSync(`${data}/answers.json`, JSON.stringify(jobs.defaults))
        const frames = await framesOf(project, app, config, cache, out, () => jobs)
        const target = `${out}/frames/${app}`
        await viteBuild({
            ...frames.vite,
            build: {
                outDir: target,
                emptyOutDir: false,
                sourcemap: false,
                target: "es2022",
                chunkSizeWarningLimit: 8000,
                rollupOptions: {
                    input: `${frames.work}/shape.html`,
                    onwarn: (warning, warn) => {
                        if (warning.code !== "MODULE_LEVEL_DIRECTIVE" && warning.code !== "SOURCEMAP_ERROR") warn(warning)
                    },
                },
            },
        })
        fs.writeFileSync(`${target}/app.css`, await frames.css())
    }
    const book = bookVite(cache, config, () => content.things, true)
    await viteBuild({ ...book, build: { outDir: out, emptyOutDir: false, sourcemap: false, target: "es2022", chunkSizeWarningLimit: 8000 } })
    return {
        things: content.things.length,
        shapes: content.things.reduce((sum, thing) => sum + thing.shapes.length, 0),
        ...sizesOf(out),
        broken: brokenOf(content),
        leaks: leaksOf(out, project.root),
        out,
        seconds: Math.round((Date.now() - started) / 100) / 10,
    }
}
