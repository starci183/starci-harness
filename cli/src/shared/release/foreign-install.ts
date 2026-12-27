import { existsSync, readdirSync, realpathSync } from "node:fs"
import { join, relative } from "node:path"

const outside = (root: string, path: string): boolean => {
    const way = relative(root, path)
    return way.startsWith("..") || /^[a-z]:/iu.test(way)
}

/** The links right in a `node_modules` and in its scopes. */
const linksIn = (modules: string): string[] =>
    readdirSync(modules, { withFileTypes: true }).flatMap((entry) => {
        const path = join(modules, entry.name)
        if (entry.isSymbolicLink()) return [path]
        return entry.isDirectory() && entry.name.startsWith("@") ? readdirSync(path, { withFileTypes: true }).filter((each) => each.isSymbolicLink()).map((each) => join(path, each.name)) : []
    })

/**
 * Why the install of one of the folders `dirs` is another tree's, or undefined: its `node_modules`, or a package in it, is a link that leads out of the repository. A tool
 * follows such a link to files outside, which no record can name, and what it judges with is whatever the other tree holds: a gate over it reads no record and writes none.
 */
export const foreignInstall = (root: string, dirs: readonly string[]): string | undefined => {
    const home = realpathSync.native(root)
    for (const dir of dirs) {
        const modules = join(root, dir, "node_modules")
        if (!existsSync(modules)) continue
        const led = [modules, ...linksIn(modules)].find((path) => existsSync(path) && outside(home, realpathSync.native(path)))
        if (led !== undefined) return `${relative(root, led).replaceAll("\\", "/")} leads to ${realpathSync.native(led)}`
    }
    return undefined
}
