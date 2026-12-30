import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { appRootAbove } from "../../shared/hfs/hfs.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb, EVERYONE, type RawFlagValues } from "../../shared/verb.js"

const ACTS = ["dev", "live", "build"] as const
type Act = (typeof ACTS)[number]

/** The acts `@starci/gallery/acts` exports. */
interface GalleryActs {
    buildGallery: (gallery: string, say: (line: string) => void) => Promise<unknown>
    devGallery: (gallery: string, port: number, allowHosts: readonly string[], say: (line: string) => void) => Promise<void>
    liveGallery: (gallery: string, port: number, say: (line: string) => void) => Promise<void>
}

const portOf = (value: unknown): number => (typeof value === "string" && /^\d{1,5}$/u.test(value) && Number(value) <= 65_535 ? Number(value) : 0)
const hostsOf = (value: unknown): readonly string[] => (Array.isArray(value) ? (value as string[]) : [])

/** What the values of the flags get wrong: `dev` and `live` take a port, only `dev` names other hosts (`live` can open files of the machine), `build` takes neither. */
export const galleryDemands = (flags: RawFlagValues): string | undefined => {
    const act = flags.act as Act
    if (!ACTS.includes(act)) return `test gallery takes one of ${ACTS.join(", ")}`
    if (act === "build") return flags.port !== undefined || hostsOf(flags["allow-host"]).length > 0 ? "build takes no --port and no --allow-host" : undefined
    if (portOf(flags.port) < 1) return `${act} needs --port <port>`
    if (act === "live" && hostsOf(flags["allow-host"]).length > 0) return "--allow-host is not a flag of live: it binds 127.0.0.1 only"
    const wrong = hostsOf(flags["allow-host"]).find((host) => !/^[a-z0-9.-]+$/iu.test(host))
    return wrong === undefined ? undefined : `--allow-host ${wrong} is no plain host name`
}

/** The acts of the app's own `@starci/gallery`, resolved from its `fe/gallery` folder. */
export const galleryActsOf = async (gallery: string): Promise<GalleryActs> => {
    let entry: string
    try {
        entry = createRequire(join(gallery, "package.json")).resolve("@starci/gallery/acts")
    } catch {
        throw new Refusal("GALLERY_PACKAGE_MISSING", `no @starci/gallery with its acts for ${gallery}: install the version the app's fe/gallery/package.json pins`)
    }
    return (await import(pathToFileURL(entry).href)) as GalleryActs
}

/** `starci test gallery <dev|live|build>`: the gallery of shapes of the app around the working folder (contexts/media/gallery/app.yaml). */
export const testGalleryVerb = defineVerb({
    path: ["test", "gallery"],
    summary: "the gallery of shapes of the app around the working folder, by its own @starci/gallery over fe/gallery: dev builds and serves on 127.0.0.1 and the --allow-host names, live follows the code on 127.0.0.1 only, build writes fe/gallery/dist",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/test-gallery",
    flags: {
        act: { kind: "string", positional: true, required: true, summary: "dev, live or build" },
        port: { kind: "string", summary: "the port of dev and live" },
        "allow-host": { kind: "list", summary: "a host dev answers to besides this computer (a tunnel's); repeatable" },
    },
    demands: galleryDemands,
    run: async (context, flags) => {
        const act = flags.act as Act
        const gallery = join(appRootAbove(context.cwd), "fe", "gallery")
        const acts = await galleryActsOf(gallery)
        const port = portOf(flags.port)
        const hosts = flags["allow-host"].map((host) => host.toLowerCase())
        try {
            if (act === "build") await acts.buildGallery(gallery, context.progress)
            else if (act === "dev") await acts.devGallery(gallery, port, hosts, context.progress)
            else await acts.liveGallery(gallery, port, context.progress)
        } catch (error: unknown) {
            throw new Refusal("GALLERY_FAILED", error instanceof Error ? error.message : String(error))
        }
        const message = act === "build" ? `gallery written to ${join(gallery, "dist")}` : `gallery serving at http://127.0.0.1:${String(port)}/`
        return { data: { act, gallery }, message }
    },
})
