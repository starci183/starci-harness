// One job for each shape of the records: what its frame draws, at which address, and what it is answered with. Every answer is finished here.
import fs from "node:fs"
import { expandShared, isRecord } from "../records.ts"
import type { ShapeDraw, Thing } from "../records.ts"
import type { GalleryUser } from "../config.ts"
import type { LoadedShapes, Shape } from "../shape.ts"
import { standing } from "../shape.ts"
import type { Job } from "../frame/job.ts"
import { answersOf } from "./answers.ts"
import type { Complete } from "./answers.ts"
import { pagesRoot, routeOf } from "./routes.ts"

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
    return workspace === null ? filled : filled.replace(/^\/workspaces\/ws(?=\/|$|\?)/u, `/workspaces/${workspace}`)
}

function jobOf(shape: Shape, draw: ShapeDraw, context: JobContext): Job {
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
                const job = jobOf(shape, draw, context)
                jobs.set(shape.file, job)
                for (const page of [job.page, job.missing?.page ?? null, ...job.errors, ...job.outer, ...(job.missing?.errors ?? [])]) if (page !== null) pages.add(page)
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
