// One job for each shape of the records: what its frame draws, at which address, and what it is answered with. Every answer is finished here.
import fs from "node:fs"
import path from "node:path"
import { expandShared, isRecord } from "../records.ts"
import type { ShapeDraw, Thing } from "../records.ts"
import type { GalleryUser } from "../config.ts"
import type { LoadedShapes, Shape } from "../shape.ts"
import { standing } from "../shape.ts"
import type { Job } from "../frame/job.ts"
import { answersOf } from "./answers.ts"
import type { Complete } from "./answers.ts"
import { pagesOf, pagesRoot, routeOf, specialsOf } from "./routes.ts"
import type { AppRoute } from "./routes.ts"

export interface JobContext {
    /** The app's folder. */
    readonly app: string
    readonly shared: (name: string) => unknown
    /** `answers.json`, its `$shared` taken. */
    readonly answers: Readonly<Record<string, unknown>>
    readonly complete: Complete
    readonly user: GalleryUser
    /** Paths of this origin a frame may read. */
    readonly assets: readonly string[]
    /** Whether a file of the app takes something from a record's folder. */
    readonly renders: (file: string, folder: string) => boolean
}

interface AppContext extends JobContext {
    /** Every `page` of the app. */
    readonly written: readonly string[]
}

export interface Jobs {
    /** By job file name. */
    readonly jobs: ReadonlyMap<string, Job>
    /** Why a shape has no job, by the same name. */
    readonly broken: ReadonlyMap<string, string>
    /** The things with what is broken written on their shapes. */
    readonly things: readonly LoadedShapes[]
    readonly pages: ReadonlySet<string>
    readonly layouts: ReadonlySet<string>
}

/** The workspace id a sample's own answers name, for an address that says `[workspaceId]` or the placeholder `ws`. */
function workspaceOf(mock: Readonly<Record<string, unknown>>, answers: Readonly<Record<string, unknown>>): string | null {
    for (const one of [mock.MyWorkspaces, answers.MyWorkspaces]) {
        const data = isRecord(one) && isRecord(one.data) ? one.data : null
        const first: unknown = data !== null && Array.isArray(data.myWorkspaces) ? data.myWorkspaces[0] : null
        const workspace = isRecord(first) && isRecord(first.workspace) ? first.workspace : null
        if (typeof workspace?.id === "string") return workspace.id
    }
    return null
}

/** The address a shape is seen at: its sample's `path`, else the record's `at`, the parameters filled in. */
export function addressOf(draw: ShapeDraw, sample: Readonly<Record<string, unknown>>, workspace: string | null): string {
    const at = typeof sample.path === "string" ? sample.path : draw.at
    if (at === null) throw new Error("the record names no address (`at`)")
    const params = isRecord(sample.params) ? sample.params : {}
    const filled = at.replaceAll(/\[(\w+)\]/gu, (all: string, key: string) => {
        const given = params[key]
        if (typeof given === "string") return given
        return key === "workspaceId" && workspace !== null ? workspace : all
    })
    return workspace === null ? filled : filled.replace(/^\/workspaces\/ws(?=\/|$|[?#])/u, `/workspaces/${workspace}`)
}

/** The file a shape is drawn through: the one its address names after `#`, else, for a page no route draws, the nearest that draws it. */
function specialOf(folder: string, draw: ShapeDraw, address: string, route: AppRoute, context: AppContext): Job["special"] {
    if (draw.kind === "layout") return null
    const root = pagesRoot(context.app)
    const named = /#(?:(error|global-error)(-without-digest)?|(loading|not-found))$/u.exec(address)
    const kind = named?.[1] ?? named?.[3]
    if (kind !== undefined) {
        const found = specialsOf(root, route).find((one) => one.kind === kind)
        if (found === undefined) throw new Error(`no ${kind} file stands over ${address}`)
        return { ...found, isTried: false, hasDigest: named?.[2] === undefined }
    }
    const draws = (page: string): boolean => context.renders(path.posix.normalize(`${root}/${page}`), folder)
    // a wait may be the page itself, drawn without its data
    if (draw.kind !== "page" || route.page === null || context.written.some(draws)) return null
    const found = specialsOf(root, route).find((one) => draws(one.page))
    return found === undefined ? null : { ...found, isTried: found.kind === "error" || found.kind === "global-error", hasDigest: true }
}

function jobOf(folder: string, shape: Shape, draw: ShapeDraw, context: AppContext): Job {
    const sample = expandShared(draw.sample, context.shared) as Record<string, unknown>
    const mock = isRecord(sample.mock) ? sample.mock : {}
    const address = addressOf(draw, sample, workspaceOf(mock, context.answers))
    const route = routeOf(pagesRoot(context.app), address)
    if (route === null || (route.page === null && draw.kind === "layout")) throw new Error(`no page of the app answers ${address}`)
    return {
        id: shape.file,
        kind: draw.kind,
        component: draw.component,
        select: draw.select,
        route: { pathname: route.pathname, search: route.search, params: route.params, segments: route.segments },
        page: draw.kind === "layout" ? null : route.page,
        layouts: route.layouts,
        errors: route.errors,
        outer: route.outer,
        missing: draw.kind === "layout" ? null : route.missing,
        special: specialOf(folder, draw, address, route, context),
        isLoading: draw.isLoading,
        now: typeof sample.now === "string" ? sample.now : null,
        guest: sample.guest === true,
        storage: isRecord(sample.storage) ? sample.storage : {},
        waitFor: typeof sample.waitFor === "string" ? sample.waitFor : null,
        actions: Array.isArray(sample.actions) ? (sample.actions as Job["actions"]) : [],
        rest: Array.isArray(sample.rest) ? (sample.rest as Job["rest"]) : [],
        mock: answersOf(mock, sample.patch, context.answers, context.complete),
        user: context.user,
        assets: context.assets,
    }
}

/** The jobs of the things one app draws. */
export function jobsOf(things: readonly Thing[], context: JobContext): Jobs {
    const inApp: AppContext = { ...context, written: pagesOf(pagesRoot(context.app)) }
    const jobs = new Map<string, Job>()
    const broken = new Map<string, string>()
    const pages = new Set<string>()
    const layouts = new Set<string>()
    const cannot = (shape: Shape, why: string): Shape => {
        broken.set(shape.file, why)
        return { ...shape, broken: why }
    }
    const done = things.map(({ doc, draws }) => {
        const shapes = doc.shapes.map((shape): Shape => {
            const draw = draws[shape.id]
            if (draw === undefined) return cannot(shape, "the record has no data of it")
            try {
                const job = jobOf(doc.folder, shape, draw, inApp)
                jobs.set(shape.file, job)
                for (const page of [job.page, job.missing?.page ?? null, ...job.errors, ...job.outer, ...(job.missing?.errors ?? []), job.special?.page ?? null]) if (page !== null) pages.add(page)
                for (const layout of job.layouts) layouts.add(layout)
                return shape
            } catch (error) {
                const why = error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error)
                return cannot(shape, why.replaceAll(context.app, "app"))
            }
        })
        return standing({ ...doc, shapes })
    })
    return { jobs, broken, things: done, pages, layouts }
}

/** The answers of `fe/gallery/shared/answers.json`, empty when there is none. */
export function answersFile(file: string, shared: (name: string) => unknown): Record<string, unknown> {
    if (!fs.existsSync(file)) return {}
    const value = expandShared(JSON.parse(fs.readFileSync(file, "utf8")) as unknown, shared)
    return isRecord(value) ? value : {}
}
