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
