import { readDeclaration } from "@starci/hfs/runtime/scripts/lib/stack-declaration.mjs"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { isUnitId, levelOf } from "../../shared/stack-units.js"
import { stacksFileOf } from "../services/host-needs.js"
import { MACHINE_NAME } from "../services/machines.js"
import { loadVpsPolicy } from "./policy.js"
import type { SettingValue } from "../services/host-roles.js"
import type { VpsPolicy } from "./policy.js"

/** The service id. */
export const RUNNER_SERVICE = "ci.gh-runners"

/** ops/vps.yaml `runner`. */
export type RunnerPolicy = VpsPolicy["runner"]

/** A machine's runner settings: the repositories, the runners per repository and the custom labels. */
export interface RunnerSettings {
    readonly repos: readonly string[]
    readonly count: number
    readonly labels: readonly string[]
}

/** A GitHub repository `<owner>/<name>`. */
export const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/

/** A runner label: what a job's runs-on names beside self-hosted, linux and x64. */
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/** The labels config.sh adds by itself; a job asks them beside the custom ones (contexts/project/cicd.md "The runner"). */
export const BUILT_IN_LABELS: readonly string[] = ["self-hosted", "linux", "x64"]

/** A repository admitted for runner registration or an app's placement request. */
export const isRunnerRepo = (repo: string): boolean => REPO.test(repo) && repo.split("/")[1]?.startsWith(".") !== true

/** Reads and checks the service settings (serviceSettings of host-roles.ts) as runner settings. */
export const runnerSettings = (policy: RunnerPolicy, raw: Readonly<Record<string, SettingValue>>): RunnerSettings => {
    const repos = raw.repos
    const count = raw.count
    const labels = raw.labels
    if (!Array.isArray(repos) || !Array.isArray(labels) || typeof count !== "number") throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE} takes repos (a list), count (a number) and labels (a list)`)
    for (const repo of repos) if (!isRunnerRepo(repo)) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.repos: ${repo} is no GitHub repository <owner>/<name>`)
    if (new Set(repos.map((repo) => repoSlug(repo))).size !== repos.length) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.repos names one repository twice`)
    if (!Number.isInteger(count) || count < 0 || count > policy.maxCount) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.count takes a whole number from 0 to ${String(policy.maxCount)} (ops/vps.yaml runner.maxCount); ${String(count)} is not`)
    if (labels.length === 0) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.labels takes at least one label`)
    for (const label of labels) {
        if (!LABEL.test(label)) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.labels: ${label} is no runner label (letters, digits, dot, dash, underscore)`)
        if (BUILT_IN_LABELS.includes(label.toLowerCase())) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.labels: ${label} is a label config.sh adds by itself (${BUILT_IN_LABELS.join(", ")}); labels names the custom ones`)
    }
    return { repos: [...repos], count, labels: [...labels] }
}

/** A repository as a folder and unit fragment: `<owner>-<name>`, lower-cased, every other character a dash. */
export const repoSlug = (repo: string): string => repo.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "")

// Only the placement fields cross into a VPS plan. The rest of the declaration belongs to HFS.
const machine = z.string().regex(MACHINE_NAME)
const namespace = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/)
const repoPath = z.string().regex(/^[A-Za-z0-9._][A-Za-z0-9._/-]*$/).refine((path) => !path.includes("..") && !path.endsWith("/"))
const cluster = z.strictObject({
    vps: machine,
    size: z.strictObject({ vcpu: z.int().positive(), memoryGiB: z.int().positive(), diskGiB: z.int().positive() }),
    terraform: repoPath.refine((path) => /^terraform\/[a-z0-9][a-z0-9-]*$/.test(path)).optional(),
})
const runner = z.discriminatedUnion("use", [
    z.strictObject({ use: z.literal("github") }),
    z.strictObject({
        use: z.enum(["self-hosted", "variable"]),
        vps: machine,
        count: z.int().positive(),
        labels: z.array(z.string()).min(1),
        containerizedFrontend: z.boolean().optional(),
        containerizedCoverage: z.boolean().optional(),
    }),
])
const declaration = z.object({
    schema: z.literal("starci/application-stacks"),
    ci: z.object({
        github: z.strictObject({
            repository: z.string().refine(isRunnerRepo),
            visibility: z.enum(["public", "private"]),
            defaultBranch: z.string().min(1).optional(),
            workflow: z.string().regex(/^[A-Za-z0-9_.-]+\.ya?ml$/).optional(),
        }),
        runner: runner.default({ use: "github" }),
        imageBuilder: z.enum(["runner", "buildkit-host", "remote"]).optional(),
        buildkit: z.strictObject({ vps: machine }).optional(),
    }),
    k3ses: z.record(machine, cluster).optional(),
    environments: z.record(z.string(), z.unknown()).optional(),
})
const binding = z.object({
    runtime: z.literal("k3s"),
    cutover: z.object({ state: z.literal("pending") }).optional(),
    deploy: z.object({
        kind: z.literal("k3s").optional(),
        remote: z.object({ host: machine }),
        k3s: z.object({ namespace, chart: repoPath }),
    }),
})

/** The deploy units bound to a single app-owned guest. */
export type AppCluster = z.infer<typeof cluster> & { units: { unit: string; namespace: string; chart: string; pending: boolean }[] }

/** One repository's non-secret placement request. This is not authorization to provision anything. */
export interface AppPlacement {
    readonly repo: string
    readonly visibility: "public" | "private"
    readonly runner: z.infer<typeof runner>
    readonly buildkit?: { vps: string }
    readonly k3ses: Record<string, AppCluster>
}

const invalid = (file: string, problem: string): Refusal => new Refusal("APP_PLACEMENT_INVALID", `${file}: ${problem}`)

// A parsing error can contain the entire YAML node. Report field paths and issue types only.
const checked = <T>(schema: z.ZodType<T>, raw: unknown, at: string): T => {
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw invalid(at, parsed.error.issues.map((issue) => `${issue.path.join(".")} (${issue.code})`).join(", "))
    return parsed.data
}

const asObject = (raw: unknown): Record<string, unknown> =>
    typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}

const bindClusters = (doc: z.infer<typeof declaration>, file: string): Record<string, AppCluster> => {
    if (doc.k3ses === undefined) return {}
    const clusters: Record<string, AppCluster> = Object.fromEntries(Object.entries(doc.k3ses).map(([name, spec]) => [name, { ...spec, units: [] }]))
    if (Object.keys(clusters).length === 0) throw invalid(file, "k3ses must name a cluster")
    for (const [unit, value] of Object.entries(doc.environments ?? {})) {
        const env = asObject(value)
        if (env.runtime !== "k3s" && asObject(env.deploy).kind !== "k3s") continue
        const at = `${file} environments.${unit}`
        if (!isUnitId(unit) || levelOf(unit) === "dev") throw invalid(at, "k3s requires a staging or prod unit")
        const { deploy, cutover } = checked(binding, value, at)
        const guest = deploy.remote.host
        const target = clusters[guest]
        if (!Object.hasOwn(clusters, guest) || target === undefined) throw invalid(at, "deploy.remote.host must name a declared k3ses guest")
        const { namespace: ns, chart } = deploy.k3s
        if (target.units.some((other) => other.namespace === ns)) throw invalid(at, `duplicate namespace ${ns} on ${guest}`)
        target.units.push({ unit, namespace: ns, chart, pending: cutover !== undefined })
    }
    for (const [name, spec] of Object.entries(clusters)) if (spec.units.length === 0) throw invalid(file, `k3ses.${name} has no deploy unit`)
    return clusters
}

/** Parse one application's managed placement and reject an ambiguous owner, runner or cluster binding. */
export const parseAppPlacement = (raw: unknown, file: string): AppPlacement => {
    const doc = checked(declaration, raw, file)
    const { github, runner: requested, imageBuilder, buildkit } = doc.ci
    const { repository: repo, visibility } = github
    if (doc.k3ses === undefined && requested.use === "github" && buildkit === undefined) throw invalid(file, "no managed k3s, runner or builder placement declared")
    if (visibility === "public" && (requested.use !== "github" || buildkit !== undefined)) throw invalid(file, "a public repository uses GitHub-hosted runners without managed BuildKit access")
    if (imageBuilder === "buildkit-host" && requested.use === "github") throw invalid(file, "ci.imageBuilder buildkit-host requires an own runner")
    if ((imageBuilder === "remote") !== (buildkit !== undefined)) throw invalid(file, "ci.imageBuilder remote and ci.buildkit.vps are declared together")
    if (requested.use !== "github") {
        const policy = loadVpsPolicy().runner
        const { count, labels } = requested
        if (new Set(labels.map((label) => label.toLowerCase())).size !== labels.length) throw invalid(file, "duplicate ci.runner.labels")
        try {
            runnerSettings(policy, { repos: [repo], count, labels })
        } catch (error: unknown) {
            if (!(error instanceof Refusal)) throw error
            throw invalid(file, `ci.runner requires custom runner labels and count from 1 to ${String(policy.maxCount)}`)
        }
    }
    return { repo, visibility, runner: requested, ...(buildkit === undefined ? {} : { buildkit }), k3ses: bindClusters(doc, file) }
}

/** Validate opted-in placements through the same bounded reader used for app workflows, even without local fleet access. */
export const checkAppPlacement = (cwd: string): void => {
    const file = stacksFileOf(cwd)
    if (file === undefined) return
    const { doc } = readDeclaration(file)
    if (doc === undefined) throw invalid(file, "expected a readable YAML mapping up to 2 MiB")
    const ci = asObject(doc.ci)
    const request = asObject(ci.runner)
    if (doc.k3ses !== undefined || ci.buildkit !== undefined || request.vps !== undefined || request.count !== undefined) parseAppPlacement(doc, file)
}
