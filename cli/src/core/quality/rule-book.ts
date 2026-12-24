import { existsSync, readFileSync, readdirSync } from "node:fs"
import { basename, join, relative } from "node:path"
import { ruleIdsIn } from "../../shared/rule-paths.js"

/**
 * The rules of the rule book under `root` by every name they are cited by: a truth's path from contexts/ without `.yaml` (`lane/lint/branch-profile`)
 * and its `code`, and a rule and a slot of contexts/hfs by the name of its file (`R212`, `charts.chart`). A policy exception of kind `rule` and a branch profile cite one of them.
 */
export const ruleBookIds = (root: string): ReadonlySet<string> => {
    const contexts = join(root, "contexts")
    if (!existsSync(contexts)) return new Set()
    const files = readdirSync(contexts, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".yaml")).map((entry) => join(entry.parentPath, entry.name))
    return new Set(files.flatMap((file) => {
        const path = relative(contexts, file).replaceAll("\\", "/").replace(/\.yaml$/, "")
        return [path, ...(path.startsWith("hfs/") ? [basename(path)] : []), ...ruleIdsIn(readFileSync(file, "utf8"))]
    }))
}
