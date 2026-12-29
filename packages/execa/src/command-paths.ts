import { accessSync, constants, statSync } from "node:fs"
import { posix, win32 } from "node:path"

type Environment = Readonly<Record<string, string | undefined>>

const windowsValue = (env: Environment, key: string): string | undefined =>
    Object.entries(env).find(([name]) => name.toUpperCase() === key)?.[1]

/** Candidate paths in the supplied environment. Never search the current folder implicitly. */
export function* commandPaths(platform: NodeJS.Platform, file: string, cwd: string, env: Environment): Generator<string> {
    if (!file) return
    const windows = platform === "win32"
    const path = windows ? win32 : posix
    const explicit = file.includes("/") || (windows && file.includes("\\"))
    const search = windows ? windowsValue(env, "PATH") : env.PATH
    const folders = explicit ? [cwd] : (search ?? "").split(path.delimiter)
    let endings = [""]
    if (windows) {
        const ext = path.extname(file)
        const allowed = (windowsValue(env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(item => /^\.[a-z0-9]+$/iu.test(item))
        if (ext && !allowed.some(item => item.toLowerCase() === ext.toLowerCase())) return
        if (!ext) endings = allowed
    }
    for (const entry of folders) {
        const folder = windows ? entry.replace(/^"(.*)"$/u, "$1") : entry
        if (!folder) continue
        for (const ending of endings) yield path.resolve(cwd, folder, file + ending)
    }
}

/** Find an executable before starting a job. A supplied env replaces the parent environment. */
export function resolveExecutable(file: string, options: { readonly cwd?: string; readonly env?: Environment } = {}): string | undefined {
    for (const candidate of commandPaths(process.platform, file, options.cwd ?? process.cwd(), options.env ?? process.env)) {
        try {
            if (!statSync(candidate).isFile()) continue
            if (process.platform !== "win32") accessSync(candidate, constants.X_OK)
            return candidate
        } catch {
            // Missing or inaccessible entry. Another directory may have the executable.
        }
    }
    return undefined
}
