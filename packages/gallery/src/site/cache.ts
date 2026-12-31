// Where Vite keeps the parts it bundles before the first page. Vite names them by the lockfile and its config alone, so a `@starci` package replaced or rebuilt in
// node_modules would be served as it was: the folder is named by what is installed.
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

/** `name version mtime` of every `@starci` package that code in `from` can import, the nearest copy of each; a linked package is read where it really is. */
function installed(from: string): string[] {
    const found = new Map<string, string>()
    for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
        const scope = path.join(dir, "node_modules", "@starci")
        for (const name of fs.existsSync(scope) ? fs.readdirSync(scope) : []) {
            const file = path.join(scope, name, "package.json")
            if (found.has(name) || !fs.existsSync(file)) continue
            const { version } = JSON.parse(fs.readFileSync(file, "utf8")) as { version?: unknown }
            found.set(name, `${name} ${String(version)} ${String(fs.statSync(file).mtimeMs)}`)
        }
        if (dir === path.dirname(dir)) return [...found.values()].sort()
    }
}

/** The Vite cache of one server (`vite/<name>/<key>` under `cache`) for the packages `from` sees; the folders of other keys are removed. */
export function viteCacheOf(cache: string, name: string, from: string): string {
    const home = `${cache}/vite/${name}`
    const key = crypto.createHash("sha256").update(installed(from).join("\n")).digest("hex").slice(0, 12)
    for (const other of fs.existsSync(home) ? fs.readdirSync(home) : []) {
        if (other !== key) fs.rmSync(`${home}/${other}`, { recursive: true, force: true })
    }
    return `${home}/${key}`
}
