// Where Vite keeps the parts it bundles before the first page. Vite names them by its config and the nearest lockfile over its own root, which here is the gallery's
// install: it never sees that the app was raised. So the folder is named by the app's lockfiles and by what is installed.
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

const LOCKFILES = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "node_modules/.package-lock.json"]

const foldersOver = (from: string): string[] => {
    const found = [path.resolve(from)]
    for (let dir = path.resolve(from); dir !== path.dirname(dir); dir = path.dirname(dir)) found.push(path.dirname(dir))
    return found
}

/** The nearest folder with a lockfile, and what its lockfiles hold: the written one, and npm's own of what is installed. */
function locked(from: string): { readonly root: string | null; readonly lines: readonly string[] } {
    for (const dir of foldersOver(from)) {
        const files = LOCKFILES.map((name) => path.join(dir, name)).filter((file) => fs.existsSync(file))
        if (files.length > 0) return { root: fs.realpathSync(dir), lines: files.map((file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")) }
    }
    return { root: null, lines: [] }
}

/** Every file a build wrote into a package, with its size and time: a local build keeps its version, and its `package.json` too. */
function builtFiles(folder: string): string[] {
    const from = fs.existsSync(path.join(folder, "dist")) ? path.join(folder, "dist") : folder
    const found: string[] = []
    const walk = (dir: string): void => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
            const file = path.join(dir, entry.name)
            if (entry.isDirectory()) walk(file)
            else if (entry.isFile()) {
                const { size, mtimeMs } = fs.statSync(file)
                found.push(`${path.relative(from, file)} ${String(size)} ${String(mtimeMs)}`)
            }
        }
    }
    walk(from)
    return found.sort()
}

/** `name version mtime` of every `@starci` package that code in `from` can import, the nearest copy of each. A package linked from outside the repository adds where
 * it lies and the files of its build; one of the repository's own workspaces is read from its source and is never bundled before. */
function installed(from: string, root: string | null): string[] {
    const found = new Map<string, string>()
    for (const dir of foldersOver(from)) {
        const scope = path.join(dir, "node_modules", "@starci")
        for (const name of fs.existsSync(scope) ? fs.readdirSync(scope) : []) {
            const file = path.join(scope, name, "package.json")
            if (found.has(name) || !fs.existsSync(file)) continue
            const { version } = JSON.parse(fs.readFileSync(file, "utf8")) as { version?: unknown }
            const line = `${name} ${String(version)} ${String(fs.statSync(file).mtimeMs)}`
            const real = fs.realpathSync(path.join(scope, name))
            const isLinked = fs.lstatSync(path.join(scope, name)).isSymbolicLink() && (root === null || !real.startsWith(`${root}${path.sep}`))
            found.set(name, isLinked ? [line, real, ...builtFiles(real)].join("\n") : line)
        }
    }
    return [...found.values()].sort()
}

/** The Vite cache of one server (`vite/<name>/<key>` under `cache`) for the packages `from` sees; the folders of other keys are removed. */
export function viteCacheOf(cache: string, name: string, from: string): string {
    const home = `${cache}/vite/${name}`
    const { root, lines } = locked(from)
    const key = crypto.createHash("sha256").update([...lines, ...installed(from, root)].join("\n")).digest("hex").slice(0, 12)
    for (const other of fs.existsSync(home) ? fs.readdirSync(home) : []) {
        if (other !== key) fs.rmSync(`${home}/${other}`, { recursive: true, force: true })
    }
    return `${home}/${key}`
}
