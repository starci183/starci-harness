import { readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

/**
 * Contract check: a `"use client"` or `"use server"` directive only counts as the first statement of a module. One placed after an
 * import is a plain string expression to React but a hard error to Next.js Turbopack ("The "use client" directive must be placed
 * before other expressions"), so a consumer's web build fails on the published package (0.64.109, `core/leaf/Link`). Fails on any
 * module whose directive is not the first statement, and on a module that repeats one. `src` is always scanned; `--dist` scans the
 * built `dist` (run after `npm run build`), where a bundler or a merge could move a directive that the source kept first.
 */
const pkg = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const targets = [{ dir: resolve(pkg, "src"), pattern: /\.(ts|tsx)$/ }]
if (process.argv.includes("--dist")) targets.push({ dir: resolve(pkg, "dist"), pattern: /\.(js|mjs|cjs)$/ })
const LINE = /^[ \t]*(["'])use (?:client|server)\1[ \t]*;?[ \t]*$/gm
const LEAD = /^(?:\uFEFF|\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/
const walk = (dir: string, pattern: RegExp): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = resolve(dir, name)
        if (statSync(path).isDirectory()) return name === "node_modules" ? [] : walk(path, pattern)
        return pattern.test(name) && !name.endsWith(".d.ts") ? [path] : []
    })
const problems: string[] = []
let checked = 0
for (const { dir, pattern } of targets) {
    for (const file of walk(dir, pattern)) {
        checked += 1
        const source = readFileSync(file, "utf8")
        const found = [...source.matchAll(LINE)]
        if (found.length === 0) continue
        const lead = (LEAD.exec(source) ?? [""])[0].length
        const where = relative(pkg, file).replaceAll("\\", "/")
        for (const [index, match] of found.entries()) {
            const at = match.index + match[0].length - match[0].trimStart().length
            const line = source.slice(0, at).split("\n").length
            if (index > 0 || at !== lead) problems.push(`${where}:${line}: directive ${match[0].trim()} is not the first statement`)
        }
    }
}
if (problems.length > 0) {
    console.error(problems.join("\n"))
    process.exit(1)
}
console.log(`directive position: ${checked} modules, every "use client"/"use server" is the first statement`)
