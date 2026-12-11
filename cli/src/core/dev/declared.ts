import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { unitOrUndefined } from "../../shared/stack-units.js"
import type { DevSyncSettings } from "../../harness/local-settings.js"

/**
 * The native processes a dev environment of an app declares (`environments.<env>/<stack>.local.processes` of its .starcistacks/application-stacks.yaml), with
 * the side each runs (its `cwd` under be/ or fe/) and the port it listens on (a name of `local.ports`, or a number). A sync restarts the processes the
 * app declares, never names the harness assumed: one app's are `api` and `web`, another's `core`, `app`, `landing`.
 */
export interface DeclaredProcess {
    readonly name: string
    readonly side: "be" | "fe" | "both"
    readonly port?: number
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The processes the checkout's `env` (a unit id, or a bare environment holding one stack) declares, or undefined when the declaration cannot be read or declares none. */
export const declaredProcesses = (root: string, env: string): DeclaredProcess[] | undefined => {
    let doc: unknown
    try {
        doc = parse(readFileSync(join(root, ".starcistacks", "application-stacks.yaml"), "utf8"))
    } catch {
        return undefined
    }
    return declaredOf(doc, env)
}

/** `declaredProcesses` over a parsed declaration. Pure. */
export const declaredOf = (doc: unknown, env: string): DeclaredProcess[] | undefined => {
    const environments = isRecord(doc) ? doc.environments : undefined
    const unit = unitOrUndefined(doc, env)
    const local = isRecord(environments) && unit !== undefined && isRecord(environments[unit]) ? environments[unit].local : undefined
    if (!isRecord(local) || !Array.isArray(local.processes)) return undefined
    const ports = isRecord(local.ports) ? local.ports : {}
    const found: DeclaredProcess[] = []
    for (const entry of local.processes) {
        if (!isRecord(entry) || typeof entry.name !== "string") continue
        const cwd = typeof entry.cwd === "string" ? entry.cwd.replaceAll("\\", "/") : ""
        const side = cwd === "be" || cwd.startsWith("be/") ? "be" : cwd === "fe" || cwd.startsWith("fe/") ? "fe" : "both"
        const named = typeof entry.port === "string" ? ports[entry.port] : entry.port
        found.push({ name: entry.name, side, ...(typeof named === "number" ? { port: named } : {}) })
    }
    return found.length === 0 ? undefined : found
}

/**
 * The stack processes of each side for a sync: the settings' own when every name they give is one the app declares (a deliberate choice), else the
 * app's declared processes by the side they run (one under neither be/ nor fe/ restarts with either). Pure.
 */
export const processesOfApp = (configured: DevSyncSettings["processes"], declared: readonly DeclaredProcess[] | undefined): DevSyncSettings["processes"] => {
    if (declared === undefined) return configured
    const names = new Set(declared.map((one) => one.name))
    if ([...configured.be, ...configured.fe].every((name) => names.has(name))) return configured
    return { be: declared.filter((one) => one.side !== "fe").map((one) => one.name), fe: declared.filter((one) => one.side !== "be").map((one) => one.name) }
}

/**
 * One path an image the dev environment's compose builds is made from (a service's `build`: its Dockerfile, the ignore file beside it, and the
 * context it admits), relative to the app root with forward slashes; a folder ends with a slash. `only` says no native process reads it: the
 * Dockerfile, its ignore file, a path an allowlist ignore file (`*`, then `!path` lines) admits, or a context folder other than the app root.
 */
export interface ImageInput {
    readonly service: string
    readonly path: string
    readonly only: boolean
}

/** A relative path joined and normalized with forward slashes ("." and ".." resolved); undefined when it climbs out of the app root. Pure. */
const normalized = (...parts: readonly string[]): string | undefined => {
    const out: string[] = []
    for (const segment of parts.join("/").replaceAll("\\", "/").split("/")) {
        if (segment === "" || segment === ".") continue
        if (segment === "..") {
            if (out.length === 0) return undefined
            out.pop()
        } else out.push(segment)
    }
    return out.join("/")
}

/** The paths an allowlist ignore file admits (`*` first, then only `!path` lines), relative to its context; undefined for any other ignore file. Pure. */
export const admittedPaths = (ignore: string): string[] | undefined => {
    const lines = ignore.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#"))
    if (lines[0] !== "*" || lines.length < 2 || !lines.slice(1).every((line) => line.startsWith("!"))) return undefined
    // a glob admits what lies under its literal head: `!statics/**` and `!statics/` both admit statics/
    return lines.slice(1).map((line) => line.slice(1).replace(/^\/+/u, "").split(/[*?[]/u)[0] ?? "")
}

/**
 * The paths each image the `env` compose builds is made from (`environments.<env>/<stack>.composeFiles` of the declaration, each under `.starcistacks/<env>/<stack>/`):
 * for every service with a `build`, its Dockerfile (relative to its context), the `<Dockerfile>.dockerignore` beside it or the context's `.dockerignore`,
 * and the context narrowed by an allowlist ignore file, else the whole context. `read` gives a file of the app by its relative path (undefined when
 * absent). Empty when the declaration or a compose file cannot be read. A change to one of these paths reaches the running stack only through `app stack
 * up`, whose `compose up --build` rebuilds the image (an object store's statics, say); no restart of a native process rebuilds it.
 */
export const declaredImageInputs = (read: (path: string) => string | undefined, env: string): ImageInput[] => {
    let doc: unknown
    try {
        doc = parse(read(".starcistacks/application-stacks.yaml") ?? "")
    } catch {
        return []
    }
    const environments = isRecord(doc) ? doc.environments : undefined
    const unit = unitOrUndefined(doc, env)
    const environment = isRecord(environments) && unit !== undefined ? environments[unit] : undefined
    const composeFiles = isRecord(environment) && Array.isArray(environment.composeFiles) ? environment.composeFiles.filter((one): one is string => typeof one === "string") : []
    const found: ImageInput[] = []
    for (const composeFile of composeFiles) {
        const file = normalized(".starcistacks", unit ?? env, composeFile)
        if (file === undefined) continue
        let compose: unknown
        try {
            compose = parse(read(file) ?? "")
        } catch {
            continue
        }
        const services = isRecord(compose) && isRecord(compose.services) ? compose.services : {}
        const folder = file.split("/").slice(0, -1).join("/")
        for (const [service, entry] of Object.entries(services)) {
            const build = isRecord(entry) ? entry.build : undefined
            const contextOf = typeof build === "string" ? build : isRecord(build) && typeof build.context === "string" ? build.context : undefined
            if (contextOf === undefined || /^[a-z][a-z0-9+.-]*:\/\//iu.test(contextOf)) continue
            const context = normalized(folder, contextOf)
            if (context === undefined) continue
            const dockerfile = normalized(context, isRecord(build) && typeof build.dockerfile === "string" ? build.dockerfile : "Dockerfile")
            if (dockerfile === undefined) continue
            const under = (relative: string): string => (context === "" ? relative : `${context}/${relative}`)
            const beside = `${dockerfile}.dockerignore`
            const ignoreFile = read(beside) === undefined ? under(".dockerignore") : beside
            const admitted = admittedPaths(read(ignoreFile) ?? "")
            found.push({ service, path: dockerfile, only: true }, { service, path: ignoreFile, only: true })
            if (admitted !== undefined) found.push(...admitted.map((relative) => ({ service, path: under(relative), only: true })))
            else found.push({ service, path: context === "" ? "" : `${context}/`, only: context !== "" })
        }
    }
    return found
}

/** Whether a changed file is one of the image inputs: the path itself, or under a folder input (the empty path is the whole app). Pure. */
export const isImageInput = (file: string, input: ImageInput): boolean => {
    const path = file.replaceAll("\\", "/")
    return input.path === "" || path === input.path || (input.path.endsWith("/") ? path.startsWith(input.path) : path.startsWith(`${input.path}/`))
}
