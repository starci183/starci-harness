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

/** The rule ids a yaml file of contexts/ gives: the value of each `id:` entry, and the `code:` a truth is still cited by. */
export const ruleIdsIn = (text: string): Set<string> => new Set(Array.from(text.matchAll(/^\s*(?:-\s+)?(?:id|code):\s*["']?([^"'\s#[]+)/gm), ([, id = ""]) => id))
