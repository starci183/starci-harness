// `capability-wiring`. Only an app's own production imports, glue or declared patterns select a capability.
import { readJson, readText } from "../read.mjs"
import type { Use } from "../../tree/package-uses.mjs"
import { applicationSource, collectPackageFacts } from "./package-facts.mjs"
import { buildingConcern, stackCatalog } from "../fe/fe-stack.mjs"
import type { Finding, Parsed } from "../rule-types.mjs"

interface Capability { drivers: string[]; runtimeDriversOnly?: boolean; module?: string; alternatives?: string[]; also?: string; contracts?: boolean; patterns?: string[] }
interface Input {
    root: string
    side: string
    params: Parsed
    rows: Map<string, { uses: readonly Use[] }>
    scope?: Set<string> | undefined
    metadata?: string[] | undefined
    editionChecked?: boolean
}
const bare = (name: string) => name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/")
const workspace = (file: string) => file.match(/^(?:apps|packages)\/[^/]+\//u)?.[0]
const sections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]
const aliases = (pkg: Parsed) => {
    const result = new Map<string, string>()
    for (const section of sections) for (const [key, version] of Object.entries(pkg?.[section] ?? {})) {
        const target = /^npm:((?:@[^/]+\/)?[^@]+)(?:@|$)/u.exec(String(version))?.[1]
        if (target) result.set(key, target)
    }
    return result
}

let front: Map<string, Capability> | undefined
let companions = new Map<string, string>()
function capabilities(params: Parsed, side: string): Map<string, Capability> {
    if (side === "be") return new Map(Object.entries(params.packageUse))
    if (!front) {
        front = new Map()
        const stack = stackCatalog()
        companions = stack.companions
        for (const name of stack.allowed) if (typeof name === "string" && name.startsWith("@starci/") &&
            !/^@starci\/(?:eslint-|prettier-|stylelint-|tsconfig)/u.test(name)) front.set(name, { drivers: [] })
    }
    return front
}

export function judgePackages({ root, side, params, rows, scope, metadata = [], editionChecked }: Input): Finding[] {
    const catalog = capabilities(params, side)
    const owners: Record<string, string[]> = side === "be" ? params.infraOwners : {}
    const drivers = new Map([...catalog].flatMap(([key, value]) => value.drivers.map(driver => [driver, key] as const)))
    const findings: Finding[] = []
    const report = (code: string, path: string, message: string, line = 1) => {
        findings.push({ code, level: code === "HFS_PACKAGE_UNUSED" ? "warning" : "error", path, line, message })
    }
    const declaration = readJson(root, "hfs.json")?.sides?.be
    const manifests = new Map<string, { pkg: Parsed, alias: Map<string, string> }>()
    const manifest = (file: string) => {
        let entry = manifests.get(file)
        if (!entry) {
            const pkg = readJson(root, file)
            entry = { pkg, alias: aliases(pkg) }
            manifests.set(file, entry)
        }
        return entry
    }
    const fileOf = (name: string) => {
        const folder = workspace(name)
        const local = side + "/" + folder + "package.json"
        return folder && (side === "fe" || manifest(local).pkg) ? local : "package.json"
    }
    const rootAlias = manifest("package.json").alias
    const resolve = (file: string, specifier: string) => {
        const name = bare(specifier)
        return manifest(file).alias.get(name) ?? rootAlias.get(name) ?? name
    }
    const all = !scope || metadata.includes("hfs.json") || metadata.includes("package.json")
    const interests = new Map<string, Set<string>>()
    const include = (file: string, name: string) => {
        if (!interests.has(file)) interests.set(file, new Set())
        interests.get(file)!.add(name)
    }
    const glue = new Map<string, string>()
    if (side === "be") for (const [key, item] of catalog) {
        const owner = owners[key]?.[0]
        if (owner && item.module) glue.set("src/modules/" + owner + "/" + owner.split("/")[1] + ".module.ts", key)
    }
    for (const name of scope ?? []) {
        const file = fileOf(name)
        const key = glue.get(name)
        if (key) include(file, key)
        for (const use of rows.get(name)?.uses ?? []) {
            const target = resolve(file, use.specifier)
            if (catalog.has(target)) include(file, target)
            const companion = side === "fe" && companions.get(target)
            if (companion) include(file, companion)
        }
    }
    const wants = (file: string, key: string) => all || metadata.includes(file) || interests.get(file)?.has(key)
    // Local requests for unrelated files have no package family to aggregate.
    const candidates = !all && !interests.size && !metadata.length && scope
        ? [...scope].flatMap(name => { const row = rows.get(name); return row ? [[name, row] as const] : [] })
        : rows
    const used = new Map<string, Set<string>>()
    const activated = new Map<string, Map<string, string>>()
    const wired = new Set<string>()
    const activate = (file: string, key: string, source: string) => {
        if (!activated.has(file)) activated.set(file, new Map())
        if (!activated.get(file)!.has(key) || glue.has(source.slice(3))) activated.get(file)!.set(key, source)
    }
    if (side === "be") for (const [key, item] of catalog) {
        if (wants("package.json", key) && item.patterns?.some(pattern => declaration?.patterns?.includes(pattern))) activate("package.json", key, "hfs.json")
    }
    for (const name of metadata) if (name.endsWith("/package.json") && name.startsWith(side + "/")) manifest(name)
    for (const [name, row] of candidates) {
        if (!applicationSource(name)) continue
        const file = fileOf(name)
        const selected = all || scope?.has(name) || metadata.includes(file)
        if (!selected && !interests.has(file)) continue
        const source = side + "/" + name
        const expected = glue.get(name)
        if (expected && wants(file, expected)) activate(file, expected, source)
        for (const use of row.uses) {
            const key = resolve(file, use.specifier)
            const item = catalog.get(key)
            if (!item) {
                const companion = side === "fe" && use.runtime && companions.get(key)
                if (companion && wants(file, companion)) activate(file, companion, source)
                if (!selected) continue
                // A package the front-end stack forbids is the manifest's FE_STACK_FORBIDDEN; here only what an @starci package builds.
                const built = side === "fe" ? buildingConcern(key + use.specifier.slice(bare(use.specifier).length)) ??
                    (use.buildsRequestConfig ? buildingConcern("next-intl/routing") : undefined) : undefined
                const replacement = side === "be" ? drivers.get(key.replace(/^node:/u, "")) : built?.canonical.find((option: string) => catalog.has(option))
                if (replacement && !use.runtime && catalog.get(replacement)?.runtimeDriversOnly) continue
                // on the back end BE_INFRA_OWNER refuses the driver by its name; an npm alias hides the name from it, so it is told here
                if (replacement && (side === "fe" || key !== bare(use.specifier))) report("HFS_PACKAGE_BYPASS", source, "Import " + replacement + " through its owner. The app imports " + key + " directly." +
                    (replacement === "@starci/next-i18n" ? " Describe the languages with `defineI18n` and use `createProxy`, `createI18nNavigation`, `createRequestConfig` and `createReadLocaleSegment`." : ""), use.line)
                continue
            }
            if (!wants(file, key)) continue
            if (!used.has(file)) used.set(file, new Set())
            used.get(file)!.add(key)
            const entry = key + use.specifier.slice(bare(use.specifier).length)
            const allowed = owners[entry] ?? owners[key]
            const registered = item.module && (use.registrations.includes(item.module) || item.alternatives?.some(id => use.registrations.includes(id)))
            const misplaced = allowed && !allowed.some(owner => name.startsWith("src/modules/" + owner + "/"))
            const monitor = key === "@starci/monitor" && registered && !/^(?:apps\/|src\/(?:apps\/|main\.|app\.module\.|modules\/platform\/composition\/))/u.test(name)
            if (misplaced || monitor) {
                // a misplaced import on the back end is BE_INFRA_OWNER's line
                if (selected && (side === "fe" || monitor)) report("HFS_PACKAGE_OWNER", source, entry + " belongs in " + (allowed?.join(" or ") ?? "the app composition root"), use.line)
                continue
            }
            if (!use.runtime && !item.contracts) continue
            activate(file, key, source)
            if (registered || side === "fe") wired.add(file + ":" + key)
            if (item.also && use.registrations.includes(item.also)) wired.add(file + ":" + item.also)
        }
    }
    for (const [file, active] of activated) for (const [key, source] of active) {
        const entry = manifest(file)
        const item = catalog.get(key)!
        if (!Object.hasOwn(entry.pkg?.dependencies ?? {}, key) || (entry.alias.has(key) && entry.alias.get(key) !== key)) {
            report("HFS_PACKAGE_REQUIRED", file, source + " needs " + key + " in dependencies of " + file)
        } else if (side === "fe" && !wired.has(file + ":" + key)) {
            report("HFS_PACKAGE_WIRING", source, "Use " + key + " in the workspace that consumes its peer")
        } else if (item.module && !wired.has(file + ":" + key)) {
            report("HFS_PACKAGE_WIRING", source, "Register " + [item.module, ...item.alternatives ?? []].join(" or ") + " from " + key + " in its owner")
        } else if (item.also && !wired.has(file + ":" + item.also)) {
            report("HFS_PACKAGE_WIRING", source, "Register " + item.also + " from " + key + " in its owner")
        }
        if (side === "be") for (const [service, backing] of Object.entries<Parsed>(params.backing)) {
            if (backing.clients.includes(key) && !declaration?.backing?.includes(service) && !(editionChecked && item.patterns?.some(p => declaration?.patterns?.includes(p)))) {
                report("HFS_BACKING_UNDECLARED", "hfs.json", key + " requires " + service + " in sides.be.backing")
            }
        }
    }
    // An app of the back end with a manifest of its own ships the shared modules it imports, and what they use is what its manifest lists.
    const isUsed = (file: string, key: string) => activated.get(file)?.has(key) || used.get(file)?.has(key)
    const reaches = (file: string, key: string) => isUsed(file, key) || (side === "be" && file.startsWith("be/apps/") && isUsed("package.json", key))
    for (const [file, { pkg }] of manifests) {
        for (const key of catalog.keys()) if (!(side === "fe" && file === "package.json" && declaration && Object.hasOwn(params.packageUse, key)) &&
            wants(file, key) && !reaches(file, key) &&
            sections.some(section => Object.hasOwn(pkg?.[section] ?? {}, key))) {
            report("HFS_PACKAGE_UNUSED", file, "No production use of " + key + " in " + file)
        }
    }
    return findings
}


/** Standalone commands in root workspaces use their own dependency boundary, outside the back-end module graph. */
export function workspaceCommandFindings(root: string, tracked: string[], params: Parsed, selected?: string[]): Finding[] {
    const key = "@starci/execa"
    const drivers = new Set<string>(params.packageUse[key]?.drivers)
    const scope = selected && new Set(selected)
    if (scope && !selected?.some(file => file === "package.json" || file.startsWith("packages/") || file.startsWith("scripts/"))) return []
    const manifestOf = (name: string) => (workspace(name) ?? "") + "package.json"
    const files = tracked.filter(name => /^(?:packages\/[^/]+\/(?:src|bin)\/|scripts\/)/u.test(name) && applicationSource(name) &&
        (!scope || scope.has(name) || scope.has(manifestOf(name)) || scope.has("package.json")))
    if (!files.length) return []
    const results: Finding[] = []
    const declared = new Map<string, { pkg: Parsed, alias: Map<string, string> }>()
    const rootAliases = aliases(readJson(root, "package.json"))
    const missing = new Set<string>()
    const entryOf = (file: string) => {
        let entry = declared.get(file)
        if (!entry) {
            const pkg = readJson(root, file)
            entry = { pkg, alias: aliases(pkg) }
            declared.set(file, entry)
        }
        return entry
    }
    const isDriver = (target: string) => drivers.has(target.replace(/^node:/u, ""))
    /** Whether a file spells a driver, or a name that stands for one in its manifest: no other can import one. An escape could spell it. */
    const mayRunCommands = (name: string): boolean => {
        const text = readText(root, name) ?? ""
        const names = [...entryOf(manifestOf(name)).alias, ...rootAliases].filter(([, target]) => target === key || isDriver(target)).map(([alias]) => alias)
        return /\\[ux]/u.test(text) || [key, ...drivers, ...names].some(word => text.includes(word))
    }
    for (const [name, row] of collectPackageFacts(root, files.filter(mayRunCommands))) {
        const file = manifestOf(name)
        const entry = entryOf(file)
        for (const use of row.uses) {
            if (!use.runtime) continue
            const raw = bare(use.specifier)
            const target = entry.alias.get(raw) ?? rootAliases.get(raw) ?? raw
            if (isDriver(target)) results.push({
                code: "HFS_PACKAGE_BYPASS", level: "error", path: name, line: use.line,
                message: "Run commands through " + key + " in the workspace process adapter. This file imports " + target + " directly.",
            })
            if (target === key && !missing.has(file) && (!Object.hasOwn(entry.pkg?.dependencies ?? {}, key) ||
                (entry.alias.has(key) && entry.alias.get(key) !== key))) {
                missing.add(file)
                results.push({ code: "HFS_PACKAGE_REQUIRED", level: "error", path: file, line: 1, message: name + " needs " + key + " in dependencies of " + file })
            }
        }
    }
    return results
}
