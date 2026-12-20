import { existsSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { captureGitSync } from "../../shared/git.js"
import type { RefusalRules } from "../../shared/secrets.js"
import { runtimeRoot } from "../state/ledger.js"
import { ruleBookIds } from "../quality/rule-book.js"

/** The runtime gates the CLI implements: `starci check run` runs those a profile selects, in this order of cost. */
export const RUNTIME_GATES = ["secrets", "loosening", "canon", "typecheck", "lint"] as const

/** A runtime gate. */
export type RuntimeGate = (typeof RUNTIME_GATES)[number]

/** The gates CI runs on main after the push; the CLI only names them. */
export const CI_GATES = ["unit", "build", "sonar-new-code"] as const

/** The actions that can wait for a green CI; deploy.prod is held by `app stack deploy --env prod --execute` (core/app/stack.ts). */
export const CI_GATED_ACTIONS = ["release.cut", "release.publish", "deploy.prod"] as const

/** An action listed in requireCi. */
export type CiGatedAction = (typeof CI_GATED_ACTIONS)[number]

/** The loosening markers the CLI detects (cli/src/core/check/markers.ts). */
export const LOOSENING_MARKERS = [
    "eslint-disable",
    "stylelint-disable",
    "ts-ignore",
    "ts-nocheck",
    "ts-expect-error",
    "nosonar",
    "skipped-test",
    "focused-test",
    "or-true",
    "no-verify",
    "gate-widening",
    "tls-unverified",
] as const

/** One loosening marker. */
export type LooseningMarker = (typeof LOOSENING_MARKERS)[number]

/** The tools whose config a canon package provides; which file marks a tool's use is code (core/check/canon.ts). */
export const CANON_TOOLS = ["eslint", "stylelint", "tsconfig", "prettier", "jest"] as const

/** One canon tool. */
export type CanonTool = (typeof CANON_TOOLS)[number]

const ciGates = z.enum(CI_GATES)

const profileSchema = z.object({
    summary: z.string().min(1),
    canon: z.array(z.string().min(1)),
    runtime: z.array(z.enum(RUNTIME_GATES)).min(1),
    ci: z.array(ciGates),
})

/** One profile of quality.yaml: its canon stacks and the gates of each tier. */
export type Profile = z.infer<typeof profileSchema>

const qualitySchema = z.strictObject({
    schema: z.literal("starci/quality-policy"),
    runtime: z.object({ stepTimeoutSeconds: z.number().int().positive().max(3600), compositionRules: z.array(z.string().min(1)),
        /** Package folders with no ESLint config, linted by the compiler's unused checks over each of their tsconfigs (core/check/scope.ts compilerLintPackage). */
        compilerLint: z.array(z.string().min(1)).default([]),
    }),
    /** Where a workflow task's heavy checks run: `task` in its own verify, `wave` in the workflow's wave verify (harness/wave.ts). */
    verify: z.object({ tier: z.enum(["task", "wave"]) }),
    requireCi: z.array(z.enum(CI_GATED_ACTIONS)),
    defaults: z.object({ none: z.string().min(1), app: z.string().min(1), runtime: z.string().min(1) }),
    profiles: z.record(z.string().min(1), profileSchema),
    ci: z.partialRecord(ciGates, z.record(z.string(), z.unknown())).optional(),
}, {
    error: (issue) => issue.code === "unrecognized_keys"
        ? `quality.yaml has no ${issue.keys.map((key) => `\`${key}\``).join(", ")}${issue.keys.includes("gate") ? ": `starci app check` is green only with zero error findings, so there is no gate.errorLimit to set" : ""}`
        : undefined,
})

/** quality.yaml: the tiers, the profiles and the actions that wait for CI. */
export type QualityPolicy = z.infer<typeof qualitySchema>

const canonSchema = z.object({
    schema: z.literal("starci/canon-policy"),
    stacks: z.record(z.string().min(1), z.partialRecord(z.enum(CANON_TOOLS), z.string().regex(/^@[a-z0-9-]+\/[a-z0-9.-]+$/))),
})

/** canon.yaml: stack -> tool -> canon package name. */
export type CanonPolicy = z.infer<typeof canonSchema>

// An exception names one literal repository file: a glob or a folder would widen the gate past what was reviewed.
const literalPath = z
    .string()
    .min(1)
    .refine((path) => !/[*?[\]{}!]/.test(path) && !path.startsWith("/") && !path.split("/").includes("..") && !path.endsWith("/"), "an exception names one literal repository file")

const reason = z.string().trim().min(10, "an exception carries its reason")

/** What a file must be for an exception to name it; `exceptionKindProblem` holds the test of each. */
export const EXCEPTION_KINDS = ["fixture", "template", "detector", "rule"] as const

/** One exception kind. */
export type ExceptionKind = (typeof EXCEPTION_KINDS)[number]

// The exact text of each finding the exception covers (its line, trimmed): one entry, or a list for several lines of the file.
const match = z
    .union([z.string().trim().min(1), z.array(z.string().trim().min(1)).min(1)])
    .transform((value) => (typeof value === "string" ? [value] : value))
    .refine((entries) => new Set(entries).size === entries.length, "an exception lists each match once")

const REMOVED_CITATION = "`kind: ruling` and `decision:` are removed: an exception resting on a rule is `kind: rule` with `cites: <rule id>` (a rule of contexts/ or CONTRIBUTING.md)"

// A rule id of the rule book (rule-book.ts); `refuseUnqualified` resolves it.
const cites = z.string().trim().min(1)

// A `rule` exception cites the rule it rests on; no other kind cites one.
const exceptionFields = {
    path: literalPath,
    kind: z.enum(EXCEPTION_KINDS, { error: (issue) => (issue.input === "ruling" ? REMOVED_CITATION : `an exception's kind is one of ${EXCEPTION_KINDS.join(", ")}`) }),
    cites: cites.optional(),
    decision: z.never({ error: REMOVED_CITATION }).optional(),
    match,
    reason,
}

const looseningException = z.object({ ...exceptionFields, marker: z.enum(LOOSENING_MARKERS) })

/** One declared loosening exception. */
export type LooseningException = z.infer<typeof looseningException>

/** The polish gates of an app check, the only gates an app's branch profile may lower (@starci/hfs keeps every other gate blocking). */
export const POLISH_GATES = ["lint", "sonar", "codecov"] as const
/** The gates an app may switch off for the whole app (`gates` of its .starcistacks/application-stacks.yaml, PROJECT-LINT-4): every gate but the hfs ones (hfs, secrets, db). */
export const OPTIONAL_GATES = ["lint", "format", "sonar", "codecov", "test", "coverage", "types", "build", "audit", "wiring", "checks", "deps"] as const

// A branch name, or a pattern of @starci/hfs (`ui/*`: a literal first segment, then segments where `*` stands for any characters but `/`), which can never be a
// one-segment branch such as main; @starci/hfs refuses again any entry that names or matches the app's default branch.
const branchName = z.string()
    .regex(/^(?!-)(?!.*\.\.)(?:[A-Za-z0-9._/-]+|(?!.*\*\*)[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._*-]+)+)$/, "a branch name, or a pattern with a literal first segment (ui/*)")
    .refine((name) => !["main", "master"].includes(name), "the default branch is never lowered")
    .refine((name) => !(name.includes("*") && name.startsWith("release/")), "a pattern never covers the release candidates (release/...)")
const unique = (entries: readonly string[]): boolean => new Set(entries).size === entries.length

// The owner-approved exception an app's branch profile is (`branches` of its .starcistacks/application-stacks.yaml): the branches that may carry one and
// the polish gates they may lower, citing the rule it rests on; `starci app` hands both to @starci/hfs, which refuses any other branch or gate.
const branchProfiles = z.object({
    cites,
    decision: z.never({ error: "`decision:` is removed: branchProfiles cites its rule with `cites: <rule id>`" }).optional(),
    branches: z.array(branchName).refine(unique, "each branch once"),
    gates: z.array(z.enum(POLISH_GATES)).refine(unique, "each gate once"),
    reason,
})

// The gates an app may declare off for every branch (`gates` of its application-stacks.yaml): the harness lists them here, citing its rule; `starci app` hands the list to
// @starci/hfs, which refuses any other id (hfs, secrets and db are never listed) and a declaration with no reason.
const optionalGates = z.object({
    cites,
    gates: z.array(z.enum(OPTIONAL_GATES)).refine(unique, "each gate once"),
    reason,
})

/** The gates an app may switch off, and the rule the exception rests on. */
export type OptionalGatesPolicy = z.infer<typeof optionalGates>

/** What an app's branch profile may lower: the branches and the polish gates, and the rule the exception rests on. */
export type BranchProfilePolicy = z.infer<typeof branchProfiles>

const looseningSchema = z.object({
    schema: z.literal("starci/loosening-policy"),
    banned: z.array(z.enum(LOOSENING_MARKERS)).min(1),
    scan: z.object({ maxFileBytes: z.number().int().positive() }),
    branchProfiles,
    optionalGates,
    exceptions: z.array(looseningException),
})

// A project's overlay may narrow the branch profiles (fewer branches, fewer gates), never widen them.
const looseningOverlay = z.object({
    schema: z.literal("starci/loosening-policy"),
    banned: z.array(z.enum(LOOSENING_MARKERS)).optional(),
    branchProfiles: z.object({ branches: z.array(branchName).optional(), gates: z.array(z.enum(POLISH_GATES)).optional() }).optional(),
    optionalGates: z.object({ gates: z.array(z.enum(OPTIONAL_GATES)).optional() }).optional(),
    exceptions: z.array(looseningException).optional(),
})

/** loosening.yaml after the project's overlay: what is banned, how the scan is bounded, the declared exceptions. */
export type LooseningPolicy = z.infer<typeof looseningSchema>

const securityException = z.object({ ...exceptionFields, rule: z.string().min(1) })

/** One declared secret-scan exception. */
export type SecurityException = z.infer<typeof securityException>

const envelopeMode = z.enum(["allowed", "refused"])

const securitySchema = z.object({
    schema: z.literal("starci/security-policy"),
    sopsEnvelopes: z.object({ default: envelopeMode, profiles: z.record(z.string(), envelopeMode).optional() }),
    neverRead: z.array(z.string().min(1)),
    secretKeys: z.array(z.string().regex(/^[A-Z_][A-Z0-9_]*$/)),
    // Paths refused whatever they hold, beside the built-in path rules (a glob, and the tracked files it does not cover).
    refusedPaths: z.array(z.object({ name: z.string().regex(/^[a-z][a-z0-9-]*$/), glob: z.string().min(1), unless: z.array(z.string().min(1)).default([]) })).default([]),
    // Key names refused anywhere, a sealed envelope included (its keys are plaintext): a regex source matched as a whole key name, any case.
    refusedKeys: z.array(z.object({ name: z.string().regex(/^[a-z][a-z0-9-]*$/), pattern: z.string().min(1) })).default([]),
    exceptions: z.array(securityException),
})

const securityOverlay = z.object({
    schema: z.literal("starci/security-policy"),
    neverRead: z.array(z.string().min(1)).optional(),
    exceptions: z.array(securityException).optional(),
})

/** security.yaml after the project's overlay. */
export type SecurityPolicy = z.infer<typeof securitySchema>

const STRING_LITERAL = /(["'`]).+?\1/
const REGEX_LITERAL = /(?:^|[=(,:[!&|?{};]\s*)\/(?![/*])(?:\\.|[^/\\\n])+\/[dgimsuyv]*/

/** True when `text` holds a string literal, or a regular-expression literal opened where an expression starts. */
const holdsPatternLiteral = (text: string): boolean => STRING_LITERAL.test(text) || REGEX_LITERAL.test(text)

type KindView = Pick<LooseningException, "path" | "kind" | "match" | "cites">

/**
 * Why an exception may not name its file, or undefined when it may. A `fixture` is a file of a `fixtures/` or `__fixtures__/`
 * folder, or a spec (`*.spec.*`, `*.test.*`); a `template` is a file of a `templates/` folder; a `detector` is a scanner or
 * rule implementation of a runtime that ships detectors (a file under a `runtime/` folder and, below it, a `rules/`,
 * `guards/` or `lib/` folder) whose every `match` holds a string or regular-expression literal, the pattern it detects; a
 * `rule` is any file, and names in `cites` the rule of the rule book it rests on (`refuseUnqualified` resolves the id). Only a
 * `rule` exception cites a rule.
 */
export const exceptionKindProblem = (exception: KindView): string | undefined => {
    if (exception.kind === "rule") return exception.cites === undefined ? "a rule exception cites its rule (`cites: <rule id>`)" : undefined
    if (exception.cites !== undefined) return "only a rule exception cites a rule"
    const dirs = exception.path.split("/").slice(0, -1)
    const name = exception.path.slice(exception.path.lastIndexOf("/") + 1)
    if (exception.kind === "fixture") {
        return dirs.includes("fixtures") || dirs.includes("__fixtures__") || /\.(?:spec|test)\./.test(name) ? undefined : "a fixture sits in a fixtures/ or __fixtures__/ folder or is a *.spec.* or *.test.* file"
    }
    if (exception.kind === "template") return dirs.includes("templates") ? undefined : "a template sits in a templates/ folder"
    const runtime = dirs.indexOf("runtime")
    if (runtime === -1 || !dirs.slice(runtime + 1).some((dir) => dir === "rules" || dir === "guards" || dir === "lib")) {
        return "a detector sits in a rules/, guards/ or lib/ folder under a runtime/ folder"
    }
    const bare = exception.match.find((entry) => !holdsPatternLiteral(entry))
    return bare === undefined ? undefined : `a detector's match holds the string or regular-expression literal it detects; ${JSON.stringify(bare)} holds none`
}

/**
 * Refuses EXCEPTION_KIND_REFUSED when an exception of `file` names a file its kind does not qualify, and
 * EXCEPTION_RULE_UNKNOWN when a rule exception cites an id the rule book does not hold.
 */
const refuseUnqualified = (file: string, exceptions: readonly KindView[] | undefined): void => {
    const declared = exceptions ?? []
    const problems = declared.flatMap((exception) => {
        const problem = exceptionKindProblem(exception)
        return problem === undefined ? [] : [`${exception.path} (${exception.kind}): ${problem}`]
    })
    if (problems.length > 0) throw new Refusal("EXCEPTION_KIND_REFUSED", `${file}: only a fixture, template, detector or rule exception is taken; ${problems.join("; ")}`)
    const cited = declared.flatMap((exception) => (exception.cites === undefined ? [] : [{ path: exception.path, cites: exception.cites }]))
    if (cited.length === 0) return
    const known = ruleBookIds(runtimeRoot())
    const unknown = cited.filter((exception) => !known.has(exception.cites))
    if (unknown.length > 0) {
        const named = unknown.map((exception) => `${exception.path} cites ${exception.cites}`).join("; ")
        throw new Refusal("EXCEPTION_RULE_UNKNOWN", `${file}: a rule exception cites a rule id of contexts/ or CONTRIBUTING.md; ${named}`)
    }
}

/** EXCEPTION_RULE_UNKNOWN when the branch profile exception cites an id the rule book does not hold. */
const refuseUncited = (file: string, profiles: BranchProfilePolicy, optional: OptionalGatesPolicy): void => {
    const ids = ruleBookIds(runtimeRoot())
    if (!ids.has(profiles.cites)) throw new Refusal("EXCEPTION_RULE_UNKNOWN", `${file}: branchProfiles cites ${profiles.cites}, which is no rule id of contexts/ or CONTRIBUTING.md`)
    if (!ids.has(optional.cites)) throw new Refusal("EXCEPTION_RULE_UNKNOWN", `${file}: optionalGates cites ${optional.cites}, which is no rule id of contexts/ or CONTRIBUTING.md`)
}

/** The runtime's policy files with a project's overlay applied. */
export interface Policy {
    readonly dir: string
    readonly overlay: string | undefined
    readonly quality: QualityPolicy
    readonly canon: CanonPolicy
    readonly loosening: LooseningPolicy
    readonly security: SecurityPolicy
}

/** The profile a project runs under and why. */
export interface ProfileChoice {
    readonly name: string
    readonly profile: Profile
    readonly source: string
}

/** The policy/ folder: STARCI_POLICY_DIR, else policy/ beside the CLI package (published copy), else the repository's policy/ above it. */
export const locatePolicy = (): string => {
    const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
    const candidates = [process.env.STARCI_POLICY_DIR, join(packageRoot, "policy"), join(packageRoot, "..", "policy")].filter((path): path is string => path !== undefined && path !== "")
    const found = candidates.find((path) => existsSync(join(path, "quality.yaml")))
    if (found === undefined) throw new Refusal("POLICY_NOT_FOUND", `no policy/ folder with quality.yaml (looked in ${candidates.join(", ")})`)
    return found
}

const readYaml = <T>(file: string, schema: z.ZodType<T>): T => {
    let raw: unknown
    try {
        raw = parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("POLICY_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw new Refusal("POLICY_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    return parsed.data
}

const sameDir = (left: string, right: string): boolean => {
    try {
        const fold = (path: string): string => (process.platform === "win32" ? realpathSync(path).toLowerCase() : realpathSync(path))
        return fold(left) === fold(right)
    } catch {
        return false
    }
}

/** The canonical git common dir of the worktree whose top folder is `root`; undefined when `root` is not the top of a git worktree. */
const worktreeRepository = (root: string): string | undefined => {
    const run = captureGitSync(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], root)
    if (run.exitCode !== 0) return undefined
    const [top, common] = run.stdout.split(/\r?\n/u)
    if (top === undefined || common === undefined || !sameDir(top, root)) return undefined
    return common
}

/**
 * Whether `repositoryRoot` is a checkout, any linked worktree included, of the git repository whose worktree root holds the
 * runtime policy `dir`. Identity is the git common dir, which no file of a project can claim (an hfs.json `"kind": "runtime"` could);
 * the policy folder must sit at the top of its worktree, so a published copy under an app's node_modules is never the app's runtime.
 */
const isRuntimeRepository = (repositoryRoot: string, dir: string): boolean => {
    if (sameDir(join(repositoryRoot, "policy"), dir)) return true
    const runtime = worktreeRepository(dirname(dir))
    if (runtime === undefined) return false
    const project = worktreeRepository(repositoryRoot)
    return project !== undefined && sameDir(runtime, project)
}

const POLICY_FILES = ["quality.yaml", "canon.yaml", "loosening.yaml", "security.yaml"]

/** The project's own policy/ folder at its repository root, when that repository is not the runtime's own (any worktree of it). */
const overlayDir = (dir: string, repositoryRoot: string | undefined): string | undefined => {
    if (repositoryRoot === undefined) return undefined
    const candidate = join(repositoryRoot, "policy")
    if (!existsSync(candidate) || isRuntimeRepository(repositoryRoot, dir)) return undefined
    return POLICY_FILES.some((file) => existsSync(join(candidate, file))) ? candidate : undefined
}

const profileProblems = (name: string, profile: QualityPolicy["profiles"][string], canon: CanonPolicy): string[] => {
    const problems: string[] = []
    for (const stack of profile.canon) if (!(stack in canon.stacks)) problems.push(`profile ${name} names unknown canon stack ${stack}`)
    if (profile.canon.length > 0 && !profile.runtime.includes("canon")) problems.push(`profile ${name} names canon stacks but its runtime tier has no canon gate`)
    return problems
}

const checkCrossReferences = (dir: string, quality: QualityPolicy, canon: CanonPolicy, security: SecurityPolicy): void => {
    const problems: string[] = []
    for (const [kind, name] of Object.entries(quality.defaults)) if (!(name in quality.profiles)) problems.push(`defaults.${kind} names unknown profile ${name}`)
    for (const [name, profile] of Object.entries(quality.profiles)) problems.push(...profileProblems(name, profile, canon))
    for (const name of Object.keys(security.sopsEnvelopes.profiles ?? {})) if (!(name in quality.profiles)) problems.push(`security sopsEnvelopes names unknown profile ${name}`)
    if (problems.length > 0) throw new Refusal("POLICY_INVALID", `${dir}: ${problems.join("; ")}`)
}

/**
 * Loads and validates the runtime's policy/, then applies the project's own policy/ at `repositoryRoot` when there is one.
 * An overlay only tightens: loosening.yaml may ban more and declare its exceptions, security.yaml may add neverRead globs and
 * exceptions; a project picks its profile in hfs.json, so it never carries quality.yaml or canon.yaml.
 */
export const loadPolicy = (repositoryRoot?: string, dir: string = locatePolicy()): Policy => {
    const quality = readYaml(join(dir, "quality.yaml"), qualitySchema)
    const canon = readYaml(join(dir, "canon.yaml"), canonSchema)
    let loosening = readYaml(join(dir, "loosening.yaml"), looseningSchema)
    let security = readYaml(join(dir, "security.yaml"), securitySchema)
    refuseUnqualified(join(dir, "loosening.yaml"), loosening.exceptions)
    refuseUnqualified(join(dir, "security.yaml"), security.exceptions)
    refuseUncited(join(dir, "loosening.yaml"), loosening.branchProfiles, loosening.optionalGates)
    checkCrossReferences(dir, quality, canon, security)
    // The runtime's exceptions name the runtime repository's own files; any other repository (not a worktree of it) starts with none.
    if (repositoryRoot !== undefined && !isRuntimeRepository(repositoryRoot, dir)) {
        loosening = { ...loosening, exceptions: [] }
        security = { ...security, exceptions: [] }
    }
    const overlay = overlayDir(dir, repositoryRoot)
    if (overlay !== undefined) ({ loosening, security } = applyOverlay(overlay, loosening, security))
    return { dir, overlay, quality, canon, loosening, security }
}

/** Tightens the runtime's loosening and security policy with the project's own overlay files. */
const applyOverlay = (overlay: string, loosening: LooseningPolicy, security: SecurityPolicy): { loosening: LooseningPolicy; security: SecurityPolicy } => {
    const refused = ["quality.yaml", "canon.yaml"].filter((file) => existsSync(join(overlay, file)))
    if (refused.length > 0) throw new Refusal("POLICY_OVERLAY_REFUSED", `${overlay} carries ${refused.join(" and ")}; a project picks its profile in hfs.json ("policy": "<profile>") and never redefines tiers or canon`)
    let tightened = loosening
    let guarded = security
    const looseningFile = join(overlay, "loosening.yaml")
    if (existsSync(looseningFile)) {
        const extra = readYaml(looseningFile, looseningOverlay)
        refuseUnqualified(looseningFile, extra.exceptions)
        const narrowed = extra.branchProfiles
        const profiles = narrowed === undefined ? loosening.branchProfiles : {
            ...loosening.branchProfiles,
            branches: loosening.branchProfiles.branches.filter((branch) => narrowed.branches?.includes(branch) ?? true),
            gates: loosening.branchProfiles.gates.filter((gate) => narrowed.gates?.includes(gate) ?? true),
        }
        const optional = extra.optionalGates === undefined ? loosening.optionalGates : { ...loosening.optionalGates, gates: loosening.optionalGates.gates.filter((gate) => extra.optionalGates?.gates?.includes(gate) ?? true) }
        tightened = { ...loosening, banned: [...new Set([...loosening.banned, ...(extra.banned ?? [])])], branchProfiles: profiles, optionalGates: optional, exceptions: extra.exceptions ?? [] }
    }
    const securityFile = join(overlay, "security.yaml")
    if (existsSync(securityFile)) {
        const extra = readYaml(securityFile, securityOverlay)
        refuseUnqualified(securityFile, extra.exceptions)
        guarded = { ...security, neverRead: [...new Set([...security.neverRead, ...(extra.neverRead ?? [])])], exceptions: extra.exceptions ?? [] }
    }
    return { loosening: tightened, security: guarded }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

/**
 * The profile of the project at `treeRoot`: hfs.json's `policy` when it names one, else the default of its kind (the runtime,
 * an app) or of a folder with no hfs.json at all. A profile hfs.json names that quality.yaml lacks is refused.
 */
export const resolveProfile = (policy: Policy, treeRoot: string | undefined): ProfileChoice => {
    const { profiles, defaults } = policy.quality
    const pick = (name: string, source: string): ProfileChoice => {
        const profile = profiles[name]
        if (profile === undefined) throw new Refusal("POLICY_PROFILE_UNKNOWN", `${source} names profile ${name}; profiles: ${Object.keys(profiles).join(", ")}`)
        return { name, profile, source }
    }
    const file = treeRoot === undefined ? undefined : join(treeRoot, "hfs.json")
    if (file === undefined || !existsSync(file)) return pick(defaults.none, "default (no hfs.json)")
    let declared: unknown
    try {
        declared = JSON.parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("POLICY_PROFILE_UNREADABLE", `${file} is not readable json: ${error instanceof Error ? error.message : String(error)}`)
    }
    const record = isRecord(declared) ? declared : {}
    if (record.policy !== undefined) {
        if (typeof record.policy !== "string" || record.policy === "") throw new Refusal("POLICY_PROFILE_UNKNOWN", `${file}: "policy" must name a profile`)
        return pick(record.policy, `${file} "policy"`)
    }
    return record.kind === "runtime" ? pick(defaults.runtime, "default (hfs.json kind runtime)") : pick(defaults.app, "default (hfs.json app)")
}

/** The canon packages of a profile, per tool: every stack it names contributes its package (several when stacks differ). */
export const canonOf = (policy: Policy, profile: Profile): Readonly<Partial<Record<CanonTool, readonly string[]>>> => {
    const byTool: Partial<Record<CanonTool, string[]>> = {}
    for (const stack of profile.canon) {
        for (const tool of CANON_TOOLS) {
            const name = policy.canon.stacks[stack]?.[tool]
            const known = byTool[tool] ?? []
            if (name !== undefined && !known.includes(name)) byTool[tool] = [...known, name]
        }
    }
    return byTool
}

/** True when the CLI must never open `file` (repository-relative, forward slashes). */
export const neverRead = (policy: Policy, file: string): boolean => policy.security.neverRead.some((pattern) => posix.matchesGlob(file, pattern))

/** The refused paths and key names of the security policy, as the secret scan applies them (shared/secrets.ts). */
export const refusalRules = (policy: Policy): RefusalRules => ({ paths: policy.security.refusedPaths, keys: policy.security.refusedKeys })

/** Whether the profile tolerates sops envelopes in the tree. */
export const envelopesAllowed = (policy: Policy, profile: string): boolean => (policy.security.sopsEnvelopes.profiles?.[profile] ?? policy.security.sopsEnvelopes.default) === "allowed"
