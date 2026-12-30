import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, statSync } from "node:fs"
import { rm } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { pidAlive } from "../exec.js"
import { installHomes } from "./install-cache.js"

/**
 * Where an install puts what it replaced before deleting it. A file a process still holds (a native addon of a running dev server) lets its folder be renamed and
 * not deleted, so a copy deleted beside its `node_modules` would stay inside the package, where the app's linter walks it. The trash is one folder outside every
 * package: beside the highest folder above the checkout that has a `package.json`, on the same drive, so the move stays a rename.
 *
 * What clears it later (`sweepTrash`): every `starci npm install`, `starci npm ci` and `starci lane pull --execute` of a checkout beside it, and
 * `starci lane prune-installs --execute` for the lanes folder. An entry carries the pid of the process that made it, and is deleted only once that process is gone,
 * so the copy a running install may still move back is never touched; nothing else in the folder is.
 */

/** The name of the trash folder. */
export const TRASH_FOLDER = ".starci-trash"

/** An entry of the trash: `starci-<pid>-<epoch ms>-<n>`. */
const ENTRY = /^starci-(\d+)-\d+-\d+$/u

/** The name of an old install left inside its package: what stays when the trash cannot take it, and what an older copy of the CLI leaves. */
const LEFT_INSIDE = "node_modules.starci-trash"

let made = 0

/** The trash folder of the checkout at `root`: outside every package folder that holds it. */
export const trashFolder = (root: string): string => {
    let top = resolve(root)
    for (let at = top; ; at = dirname(at)) {
        if (existsSync(join(at, "package.json"))) top = at
        if (dirname(at) === at) break
    }
    return join(dirname(top), TRASH_FOLDER)
}

/** A free place in the trash for `path`, or undefined when the trash cannot be made or lies on another drive. */
export const trashPlace = (root: string, path: string): string | undefined => {
    const folder = trashFolder(root)
    try {
        mkdirSync(folder, { recursive: true })
        if (statSync(folder).dev !== statSync(dirname(path)).dev) return undefined
    } catch {
        return undefined
    }
    made += 1
    return join(folder, `starci-${String(process.pid)}-${String(Date.now())}-${String(made)}`)
}

/** How a copy is moved and deleted. */
export interface DiscardIo {
    readonly rename: (from: string, to: string) => void
    readonly remove: (path: string) => void
}

/** A copy that could not be deleted: where it now stands, and why. */
export interface Left {
    readonly at: string
    readonly reason: string
}

const reasonOf = (error: unknown): string => (typeof error === "object" && error !== null && "code" in error ? String(error.code) : error instanceof Error ? error.message : String(error))

/**
 * Takes an old install that must never be moved back out of its package and deletes it; undefined when nothing of it is left. When the trash cannot take it,
 * it is renamed beside itself (`node_modules.starci-trash-<ms>`), so that no later run restores it, and the next sweep takes it out.
 */
export const discardCopy = (root: string, path: string, io: DiscardIo): Left | undefined => {
    let at = path
    const move = (to: string | undefined): void => {
        if (to === undefined || at !== path) return
        try {
            io.rename(path, to)
            at = to
        } catch {
            // it stays where it is for the next way out
        }
    }
    move(trashPlace(root, path))
    move(join(dirname(path), `${LEFT_INSIDE}-${String(Date.now())}`))
    try {
        io.remove(at)
        return undefined
    } catch (error) {
        return { at, reason: reasonOf(error) }
    }
}

/** What a sweep did: the entries it deleted and those a process still holds. */
export interface Swept {
    readonly removed: readonly string[]
    readonly held: readonly string[]
}

/** Deletes the entries of a trash folder whose maker is gone. Never follows a link, never throws. */
export const sweepFolder = async (folder: string, alive: (pid: number) => boolean = pidAlive): Promise<Swept> => {
    const removed: string[] = []
    const held: string[] = []
    let names: string[]
    try {
        names = readdirSync(folder)
    } catch {
        return { removed, held }
    }
    for (const name of names) {
        const pid = ENTRY.exec(name)?.[1]
        if (pid === undefined || alive(Number(pid))) continue
        const path = join(folder, name)
        try {
            // rm reads each entry itself (lstat), so a junction inside is unlinked and never entered.
            await rm(path, { recursive: true, force: true, maxRetries: 1, retryDelay: 200 })
            removed.push(path)
        } catch {
            held.push(path)
        }
    }
    return { removed, held }
}

/** Moves every old install left inside a package of the checkout into the trash. */
const takeLeftovers = (root: string): void => {
    for (const home of installHomes(root)) {
        const folder = join(root, home)
        let names: string[]
        try {
            names = readdirSync(folder).filter((name) => name.startsWith(LEFT_INSIDE))
        } catch {
            continue
        }
        for (const name of names) {
            const path = join(folder, name)
            const to = lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true ? trashPlace(root, path) : undefined
            if (to === undefined) continue
            try {
                renameSync(path, to)
            } catch {
                // still held: the next sweep takes it
            }
        }
    }
}

/** Clears the trash of the checkout at `root`: what is still inside a package goes out first, then every entry whose maker is gone is deleted. */
export const sweepTrash = async (root: string, alive: (pid: number) => boolean = pidAlive): Promise<Swept> => {
    takeLeftovers(root)
    return sweepFolder(trashFolder(root), alive)
}
