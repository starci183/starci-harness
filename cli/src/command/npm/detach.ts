import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync, renameSync } from "node:fs"
import { dirname, isAbsolute, join, relative } from "node:path"
import { ASIDE_PREFIX, installInputs, packageLinks, removeModules } from "../../core/dependencies/install-cache.js"
import { Refusal } from "../../shared/errors.js"

/**
 * An install that changes packages never writes through a link: a node_modules another checkout shares is set aside by name first, so npm makes one of its own
 * and every other checkout keeps the bytes it had. The old folder is put back when the install fails and deleted, link-safe, when it succeeds.
 */

/** The old install while npm runs: put back by the next command when this one is killed. */
const ASIDE = `${ASIDE_PREFIX}aside`
/** An old install npm has replaced, on its way out: never put back. */
const TRASH = `${ASIDE_PREFIX}trash`

/** The markers the harness leaves in a node_modules made from a cache: package links (install-cache.ts) and hard links (shared-install.ts). */
const SHARED_MARKERS = [".starci-linked", ".starci-hardlinked"]

/** The folder of the lockfile npm installs `dir` with, `dir` itself or the workspace root that names it as a member; refuses NPM_NO_LOCKFILE when none does. */
export const installRoot = (dir: string): string => {
    for (let at = dir; ; at = dirname(at)) {
        if (existsSync(join(at, "package-lock.json")) || existsSync(join(at, "npm-shrinkwrap.json"))) {
            const member = relative(at, dir).replaceAll("\\", "/")
            if (member === "" || installInputs(at).includes(`${member}/package.json`)) return at
            throw new Refusal("NPM_NO_LOCKFILE", `${dir} has no lockfile and is no workspace member of ${at}: run it in the folder of the package, or name it with --cwd`)
        }
        if (dirname(at) === at) throw new Refusal("NPM_NO_LOCKFILE", `no package-lock.json in ${dir} or above it: run it in the folder of the package, or name it with --cwd`)
    }
}

/** The folders the lockfile of `root` installs into: the root and each workspace member, relative to it. */
const homesOf = (root: string): string[] => [".", ...installInputs(root).filter((path) => path.endsWith("/package.json")).map((path) => dirname(path))]

/** The node_modules folders the lockfile of `root` owns, relative to it, a linked one included: never those of a package with a lockfile of its own. */
export const ownModules = (root: string): string[] =>
    homesOf(root).map((home) => (home === "." ? "node_modules" : `${home}/node_modules`)).filter((folder) => lstatSync(join(root, folder), { throwIfNoEntry: false }) !== undefined)

const isLink = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true

/** Whether a link leads out of `root`; a link to nothing does not count as inside. */
const leadsOut = (root: string, link: string): boolean => {
    try {
        const inside = relative(realpathSync.native(root), realpathSync.native(link))
        return inside.startsWith("..") || isAbsolute(inside)
    } catch {
        return true
    }
}

/** Why the install of `root` is not its own (a link, or a folder made from a shared cache), or undefined when it is private or absent. */
export const sharedWith = (root: string, folders: readonly string[]): string | undefined => {
    for (const folder of folders) {
        const modules = join(root, folder)
        if (isLink(modules)) return `${folder} links to ${readlinkSync(modules)}`
        for (const marker of SHARED_MARKERS) if (existsSync(join(modules, marker))) return `${folder} was made from the install cache ${readFileSync(join(modules, marker), "utf8").trim()}`
        const out = packageLinks(modules).find((link) => leadsOut(root, link))
        if (out !== undefined) return `${relative(root, out).replaceAll("\\", "/")} links to ${readlinkSync(out)}`
    }
    return undefined
}

const beside = (root: string, folder: string, name: string): string => join(dirname(join(root, folder)), name)

/** The install that was set aside. */
export interface Detached {
    /** Drops what npm made and puts the old folders back. */
    readonly restore: () => void
    /** Deletes the old folders; what cannot be deleted now goes at the next install. */
    readonly discard: () => void
}

const discardAt = (aside: string): void => {
    const trash = join(dirname(aside), TRASH)
    removeModules(trash)
    renameSync(aside, trash)
    removeModules(trash)
}

/** Finishes what a killed install left in `root`: an old install that never got replaced is put back, one that was replaced is deleted. */
export const recoverAside = (root: string): boolean => {
    let restored = false
    for (const home of homesOf(root)) {
        const at = join(root, home)
        removeModules(join(at, TRASH))
        if (lstatSync(join(at, ASIDE), { throwIfNoEntry: false }) === undefined) continue
        removeModules(join(at, "node_modules"))
        renameSync(join(at, ASIDE), join(at, "node_modules"))
        restored = true
    }
    return restored
}

/** Sets the named node_modules folders of `root` aside, all or none; refuses NPM_INSTALL_BUSY when one is held by a running process. */
export const setAside = (root: string, folders: readonly string[]): Detached => {
    const moved: string[] = []
    const back = (): void => {
        for (const folder of moved) {
            removeModules(join(root, folder))
            renameSync(beside(root, folder, ASIDE), join(root, folder))
        }
        moved.length = 0
    }
    for (const folder of folders) {
        try {
            renameSync(join(root, folder), beside(root, folder, ASIDE))
            moved.push(folder)
        } catch (error: unknown) {
            back()
            throw new Refusal("NPM_INSTALL_BUSY", `${join(root, folder)} cannot be moved (${error instanceof Error ? error.message : String(error)}): a process uses it. Stop what runs from this checkout, then try again; nothing was changed`)
        }
    }
    return {
        restore: back,
        discard: () => {
            for (const folder of moved) discardAt(beside(root, folder, ASIDE))
            moved.length = 0
        },
    }
}
