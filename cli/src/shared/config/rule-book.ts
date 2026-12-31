import { existsSync, readFileSync, readdirSync } from "node:fs"
import { basename, join, relative } from "node:path"
import { ruleIdsIn } from "../rule-paths.js"

/** Check exact names with the same case and file kinds as the full walk, even on Windows. */
function exactTruth(contexts: string, name: string): boolean {
    const parts = name.split("/")
    if (!parts.every(part => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/u.test(part))) return false
    let dir = contexts
    for (const [i, part] of parts.entries()) {
        const last = i === parts.length - 1
        const wanted = last ? part + ".yaml" : part
        const item = readdirSync(dir, { withFileTypes: true }).find(entry => entry.name === wanted)
        if (last) return item?.isFile() === true
        if (!item?.isDirectory()) return false
        dir = join(dir, part)
    }
    return false
}

/**
 * The rules of the rule book under `root` by every name they are cited by: a truth's path from contexts/ without `.yaml` (`lane/lint/branch-profile`),
 * and a slot of packages/hfs/catalog by its file name (`charts.chart`). HFS rules use their full paths. A policy exception of kind `rule` and a branch profile cite one of them.
 */
export const ruleBookIds = (root: string, requested?: readonly string[]): ReadonlySet<string> => {
    const contexts = join(root, "contexts")
    if (!existsSync(contexts)) return new Set()
    // Most policy citations are truth paths or harness slots. Embedded ids and other aliases
    // still need the complete reader if any name cannot be proved by its path.
    if (requested) {
        const names = new Set(requested)
        if ([...names].every(name => exactTruth(contexts, name) ||
            (!name.includes("/") && exactTruth(contexts, "hfs/harness-slot/" + name)))) return names
    }
    const files = readdirSync(contexts, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".yaml")).map((entry) => join(entry.parentPath, entry.name))
    return new Set(files.flatMap((file) => {
        const path = relative(contexts, file).replaceAll("\\", "/").replace(/\.yaml$/, "")
        return [path, ...(path.startsWith("hfs/") && !path.startsWith("hfs/rule/") ? [basename(path)] : []), ...ruleIdsIn(readFileSync(file, "utf8"))]
    }))
}
