import { posix } from "node:path"

export const normaliseRepoPath = (path: string): string => {
    const slashed = posix.normalize(path.trim().replaceAll("\\", "/"))
    if (slashed === "/") return slashed
    let end = slashed.length
    while (end > 0 && slashed[end - 1] === "/") end -= 1
    return slashed.slice(0, end)
}
export const underPaths = (file: string, prefixes: readonly string[]): boolean => {
    const target = normaliseRepoPath(file)
    return prefixes.some((prefix) => {
        const normal = normaliseRepoPath(prefix)
        return normal === "." || target === normal || target.startsWith(`${normal}/`)
    })
}
export const byCodeUnit = (left: string, right: string): number => {
    if (left < right) return -1
    return left > right ? 1 : 0
}
const RULE_ID = /^(?=.*[A-Za-z])(?=.*[\d-])[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9]$/

/** True when `id` has the shape of a rule or record id. */
export const isRuleId = (id: string): boolean => RULE_ID.test(id)

/** The ids a file names literally: a token of a Markdown heading, or the value of a yaml `id:` line. */
export const ruleIdsIn = (text: string): Set<string> => {
    const ids = new Set<string>()
    for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
        const heading = /^ {0,3}#{1,6}\s(.*)$/.exec(line)
        if (heading?.[1] !== undefined) for (const token of heading[1].split(/[^A-Za-z0-9._-]+/)) if (isRuleId(token)) ids.add(token)
        const keyed = /^\s*(?:-\s+)?id:\s*["']?([^"'\s#]+)/.exec(line)
        if (keyed?.[1] !== undefined) ids.add(keyed[1])
    }
    return ids
}
