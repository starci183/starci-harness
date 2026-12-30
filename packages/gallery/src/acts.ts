// The three acts of the gallery of shapes over one `fe/gallery` folder: `dev` builds and serves, `live` follows the code, `build` writes the static files. The command `starci test gallery` calls them.
import { build } from "./site/build.ts"
import { live } from "./site/live.ts"
import { serve } from "./site/serve.ts"

type Say = (line: string) => void

/** Writes the static files to `dist/` and says what was built; throws when the build holds what a public folder must not. */
export async function buildGallery(gallery: string, say: Say): Promise<{ readonly out: string }> {
    const report = await build(gallery)
    say(`${String(report.things)} things, ${String(report.shapes)} shapes in ${String(report.seconds)} s; ${String(report.files)} files, ${String(report.megabytes)} MB (${String(report.gzipMegabytes)} MB gzip)`)
    if (report.broken.length > 0) say(`cannot be drawn (${String(report.broken.length)}):\n${report.broken.map((line) => `  ${line}`).join("\n")}`)
    if (report.leaks.length > 0) throw new Error(`the build holds what a public folder must not:\n${report.leaks.join("\n")}`)
    return { out: report.out }
}

/** Builds, then serves the files on 127.0.0.1, answering to the named hosts too. */
export async function devGallery(gallery: string, port: number, allowHosts: readonly string[], say: Say): Promise<void> {
    const { out } = await buildGallery(gallery, say)
    await serve(out, port, allowHosts)
    say(`gallery at http://127.0.0.1:${String(port)}/`)
}

/** Follows the code, on 127.0.0.1 only. */
export async function liveGallery(gallery: string, port: number, say: Say): Promise<void> {
    await live(gallery, port, say)
    say(`live gallery at http://127.0.0.1:${String(port)}/`)
}
