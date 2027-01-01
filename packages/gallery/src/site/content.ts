// What the records of a tree make: the things of the book and, for each app, the jobs of its frames with their finished answers.
import { fallbackApp, contractOf, sourceFolders, sourcesOf } from "./project.ts"
import type { Project } from "./project.ts"
import fs from "node:fs"
import path from "node:path"
import type { GalleryConfig, GalleryUser } from "../config.ts"
import { isRecord, readRecords, readThings, sharedOf } from "../records.ts"
import type { LoadedShapes } from "../shape.ts"
import { defaultsOf } from "./answers.ts"
import { completer, operationsOf } from "./complete.ts"
import { answersFile, jobsOf } from "./jobs.ts"
import type { Jobs } from "./jobs.ts"

export interface Content {
    readonly things: readonly LoadedShapes[]
    /** By app: the jobs, and the answers every frame of the app falls back to. */
    readonly apps: ReadonlyMap<string, Jobs & { readonly defaults: Readonly<Record<string, unknown>> }>
    /** Records that could not be read. */
    readonly problems: readonly string[]
}

const NOBODY: GalleryUser = { id: "00000000-0000-4000-8000-000000000001", email: "user@example.com", name: "Sample User" }

/** Who is signed in: the config's person, else the one `answers.json` names, else a made-up one. */
function userOf(config: GalleryConfig, answers: Readonly<Record<string, unknown>>): GalleryUser {
    if (config.user !== undefined) return config.user
    const mine = answers.MyWorkspaces
    const data = isRecord(mine) && isRecord(mine.data) ? mine.data : null
    const me = data !== null && isRecord(data.me) ? data.me : null
    const first: unknown = data !== null && Array.isArray(data.myWorkspaces) ? data.myWorkspaces[0] : null
    const member = isRecord(first) && isRecord(first.member) ? first.member : null
    const read = (value: unknown, otherwise: string): string => (typeof value === "string" ? value : otherwise)
    return { id: read(me?.userId, NOBODY.id), email: read(me?.email, NOBODY.email), name: read(member?.displayName, NOBODY.name) }
}

/** Whether a file of a `public/` folder or of `statics/` goes into the built one: no dot file, no prompt a picture was drawn from, and no link that could lead out of the folder. */
export const isPublicFile = (file: string): boolean => !/^\.|\.prompt\.yaml$/u.test(path.basename(file)) && !fs.lstatSync(file).isSymbolicLink()

/** The top-level names of the apps' `public/` folders, copied to the site's root, and `statics`, the media of the repository; a service worker and a manifest are left out. */
export function publicNames(project: Project): ReadonlyMap<string, string> {
    const found = new Map<string, string>()
    for (const app of project.apps) {
        const dir = `${project.fe}/apps/${app}/public`
        if (!fs.existsSync(dir)) continue
        for (const name of fs.readdirSync(dir)) if (!found.has(name) && isPublicFile(path.join(dir, name)) && !/^(?:sw\.js|manifest\..*|index\.html|data|frames|font|assets)$/u.test(name)) found.set(name, path.join(dir, name))
    }
    const statics = `${project.root}/statics`
    if (!found.has("statics") && fs.existsSync(statics)) found.set("statics", statics)
    return found
}

export function contentOf(project: Project, config: GalleryConfig): Content {
    const fallback = fallbackApp(project)
    const read = readRecords(project.fe)
    const made = readThings(read.records, fallback, project.apps)
    const shared = sharedOf(project.fe)
    const answers = answersFile(`${project.fe}/gallery/shared/answers.json`, shared)
    const contract = contractOf(project)
    const assets = ["/data", "/frames", "/font", ...[...publicNames(project).keys()].map((name) => `/${name}`)]
    const apps = new Map<string, Jobs & { defaults: Record<string, unknown> }>()
    const things = new Map<string, LoadedShapes>()
    for (const app of project.apps) {
        const mine = made.things.filter((thing) => (project.apps.includes(thing.doc.app) ? thing.doc.app : fallback) === app)
        if (mine.length === 0) continue
        const complete = contract === null ? (_operation: string, answer: unknown): unknown => answer : completer(fs.readFileSync(contract, "utf8"), operationsOf(sourcesOf(sourceFolders(project, app))))
        const jobs = jobsOf(
            mine.map((thing) => ({ ...thing, doc: { ...thing.doc, app } })),
            { app: `${project.fe}/apps/${app}`, shared, answers, complete, user: userOf(config, answers), assets },
        )
        apps.set(app, { ...jobs, defaults: defaultsOf(answers, complete) })
        for (const thing of jobs.things) things.set(thing.folder, thing)
    }
    return { things: [...things.values()].sort((one, other) => one.folder.localeCompare(other.folder)), apps, problems: [...read.problems, ...made.problems] }
}

/** What a shape that cannot be drawn says, for the list a build prints. */
export const brokenOf = (content: Content): string[] => [...content.problems, ...content.things.flatMap((thing) => thing.shapes.flatMap((shape) => (shape.broken === null ? [] : [`${thing.folder}#${shape.id}: ${shape.broken}`])))]
