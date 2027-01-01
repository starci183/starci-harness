// The files of the apps' `public/` folders in one site. Each app expects its own at the root, and two apps may hold another file at the same path: the root has the first
// app's, and what an app has otherwise lies in `/public/<app>/`, where its frames ask for it (frame/public.ts).
import fs from "node:fs"
import path from "node:path"
import type { Project } from "./project.ts"

/** The folder of the files that differ, also when the app has none at that path: then nothing answers, as in the app. */
export const publicBase = (app: string): string => `/public/${app}`

/** Whether a file of a `public/` folder or of `statics/` goes into the built one: no dot file, no prompt a picture was drawn from, and no link that could lead out of the folder. */
export const isPublicFile = (file: string): boolean => !/^\.|\.prompt\.yaml$/u.test(path.basename(file)) && !fs.lstatSync(file).isSymbolicLink()

/** What a frame has no use for. */
const LEFT_OUT = /^(?:sw\.js|manifest\..*|index\.html)$/u
/** Names of the site's own at the root. */
const TAKEN = /^(?:data|frames|font|assets|public)$/u

/** The files under a folder that go into the site, by their path in it. */
function filesOf(dir: string, inside = ""): string[] {
    if (!fs.existsSync(path.join(dir, inside))) return []
    return fs.readdirSync(path.join(dir, inside), { withFileTypes: true }).flatMap((entry) => {
        const at = `${inside}${entry.name}`
        if (!isPublicFile(path.join(dir, at)) || (inside === "" && LEFT_OUT.test(entry.name))) return []
        return entry.isDirectory() ? filesOf(dir, `${at}/`) : [at]
    })
}

export interface PublicFiles {
    /** What is copied: the path in the site, without the first `/`, and the file or folder it is taken from. */
    readonly copies: ReadonlyMap<string, string>
    /** The top-level names at the root. */
    readonly names: readonly string[]
    /** By app: the addresses its frames must ask for under `publicBase`, sorted. */
    readonly moved: ReadonlyMap<string, readonly string[]>
}

/** What the site holds of the apps' `public/` folders, and of `statics`, the media of the repository, when no app has a folder of that name. */
export function publicFiles(project: Project): PublicFiles {
    const own = new Map(project.apps.map((app) => [app, new Map(filesOf(`${project.fe}/apps/${app}/public`).map((file) => [file, `${project.fe}/apps/${app}/public/${file}`]))]))
    const root = new Map<string, string>()
    for (const files of own.values()) for (const [file, source] of files) if (!root.has(file) && !TAKEN.test(file.split("/")[0] ?? "")) root.set(file, source)
    const copies = new Map(root)
    const isSame = (one: string, other: string): boolean => one === other || (fs.statSync(one).size === fs.statSync(other).size && fs.readFileSync(one).equals(fs.readFileSync(other)))
    const moved = new Map<string, readonly string[]>()
    for (const [app, files] of own) {
        const otherwise = [...files].filter(([file, source]) => {
            const shown = root.get(file)
            return shown === undefined || !isSame(shown, source)
        })
        for (const [file, source] of otherwise) copies.set(`${publicBase(app).slice(1)}/${file}`, source)
        const foreign = [...root.keys()].filter((file) => !files.has(file))
        moved.set(app, [...otherwise.map(([file]) => `/${file}`), ...foreign.map((file) => `/${file}`)].sort())
    }
    const names = new Set([...root.keys()].map((file) => file.split("/")[0] ?? ""))
    if (!names.has("statics") && fs.existsSync(`${project.root}/statics`)) {
        names.add("statics")
        copies.set("statics", `${project.root}/statics`)
    }
    return { copies, names: [...names], moved }
}

/** Copies them into the site. */
export function copyPublic(files: PublicFiles, out: string): void {
    for (const [file, source] of files.copies) fs.cpSync(source, `${out}/${file}`, { recursive: true, filter: isPublicFile })
}
