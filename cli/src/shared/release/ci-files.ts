import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"

/**
 * What a change under `.github/` means for the package jobs of the harness's own CI. Only what such a job runs counts for every package: the `package` and `part` jobs of ci.yml, the
 * environment it runs in, and the action folders it uses. A script of `.github/scripts` counts for the packages whose files name it, or name one that imports it. All of
 * `.github/` counts for the CLI, whose specs read it.
 */

export const CI_FILE = ".github/workflows/ci.yml"
const SCRIPTS = ".github/scripts"
/** The keys of the job that say when and under which name it runs, not what it does. */
const NOT_ITS_WORK = new Set(["name", "needs", "if", "strategy"])

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value)

const workOf = (job: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> => Object.fromEntries(Object.entries(job).filter(([key]) => !NOT_ITS_WORK.has(key)))

/** The `package` job of a workflow's text with the one of the further spec parts, and what they run in, or undefined when there is no package job to read. */
const packageJobs = (workflow: string | undefined): { readonly runsIn: unknown; readonly jobs: readonly Readonly<Record<string, unknown>>[] } | undefined => {
    try {
        const doc: unknown = parse(workflow ?? "")
        const all = isObject(doc) && isObject(doc.jobs) ? doc.jobs : {}
        return isObject(doc) && isObject(all.package) ? { runsIn: [doc.env, doc.defaults], jobs: [all.package, all.part].filter(isObject).map(workOf) } : undefined
    } catch {
        return undefined
    }
}

/** The folders of this repository's own actions a job uses. */
const actionsOf = (job: Readonly<Record<string, unknown>>): string[] => {
    const steps: readonly unknown[] = Array.isArray(job.steps) ? job.steps : []
    return steps.flatMap((step) => (isObject(step) && typeof step.uses === "string" && step.uses.startsWith("./") ? [`${step.uses.slice(2)}/`] : []))
}

/** Whether a diff changes what every package job runs. A workflow that cannot be read counts as changed. Pure. */
export const movesPackageJob = (changed: readonly string[], before: string | undefined, after: string | undefined): boolean => {
    const files = changed.filter((file) => file.startsWith(".github/"))
    if (files.length === 0) return false
    const [was, is] = [packageJobs(before), packageJobs(after)]
    if (was === undefined || is === undefined || JSON.stringify(was) !== JSON.stringify(is)) return true
    return is.jobs.flatMap(actionsOf).some((folder) => files.some((file) => file.startsWith(folder)))
}

/** The scripts of `.github/scripts` a changed one reaches: itself, and every one that imports it. */
export const scriptsReaching = (root: string, file: string): string[] => {
    if (!file.startsWith(`${SCRIPTS}/`)) return [file]
    const folder = join(root, SCRIPTS)
    const texts = (existsSync(folder) ? readdirSync(folder) : []).filter((name) => /\.[cm]?[jt]s$/u.test(name)).map((name) => [name, readFileSync(join(folder, name), "utf8")] as const)
    const reached = new Set([file.slice(SCRIPTS.length + 1)])
    for (let size = 0; size !== reached.size;) {
        size = reached.size
        for (const [name, text] of texts) if ([...reached].some((each) => text.includes(`./${each}`))) reached.add(name)
    }
    return [...reached].map((name) => `${SCRIPTS}/${name}`)
}
