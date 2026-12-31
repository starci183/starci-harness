import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * How the harness is changed stands in the root CONTRIBUTING.md. A truth, a flow or a comment names one of its parts as
 * `CONTRIBUTING.md#<slug>`, the slug of a heading of that file.
 */
export const CONTRIBUTING = "CONTRIBUTING.md"

/** The slug of a heading, as the site that renders the file makes it. */
export const slugOf = (heading: string): string => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-")

/** Whether a name is CONTRIBUTING.md or a part of it. */
export const isContributing = (name: string): boolean => name === CONTRIBUTING || name.startsWith(`${CONTRIBUTING}#`)

/** The file of the harness at `root` and every `CONTRIBUTING.md#<slug>` it has; nothing where there is no file. */
export const contributingParts = (root: string): ReadonlySet<string> => {
    const file = join(root, CONTRIBUTING)
    if (!existsSync(file)) return new Set()
    const headings = [...readFileSync(file, "utf8").matchAll(/^#{1,6}[ \t]+(.+?)\r?$/gm)]
    return new Set([CONTRIBUTING, ...headings.map((heading) => `${CONTRIBUTING}#${slugOf(heading[1] ?? "")}`)])
}
