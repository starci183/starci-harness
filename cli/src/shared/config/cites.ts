import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { slugOf } from "../contributing.js"

const CITED = /^(contexts\/[a-z0-9-]+\/[a-z0-9-]+\.md|CONTRIBUTING\.md)(?:#([\p{L}\p{N}_-]+))?$/u

/**
 * Whether the harness at `root` has what a policy cites: a page of contexts/, a heading of a page (`contexts/work/lane.md#land-it`)
 * or a heading of CONTRIBUTING.md (`CONTRIBUTING.md#prove-it`). CONTRIBUTING.md is cited by a heading alone.
 */
export const isCitable = (root: string, cite: string): boolean => {
    const [, path, heading] = CITED.exec(cite) ?? []
    if (path === undefined || (heading === undefined && path === "CONTRIBUTING.md")) return false
    const file = join(root, path)
    if (!existsSync(file) || !statSync(file).isFile()) return false
    return heading === undefined || [...readFileSync(file, "utf8").matchAll(/^#{1,6}[ \t]+(.+?)\r?$/gm)].some((found) => slugOf(found[1] ?? "") === heading)
}
