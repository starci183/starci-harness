import { existsSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { readManifest } from "./packages.js"
import type { Manifest } from "./packages.js"
import type { Kind } from "../process/index.js"

/** The scripts whose name says what they run in every StarCi repository; any other name (`build:fe`, `test:e2e`) says it by --kind. */
const SCRIPTS: Readonly<Record<string, Kind>> = { build: "build", test: "test", lint: "eslint", typecheck: "tsc" }

/** The programs whose name says what they do. */
const TOOLS: Readonly<Record<string, Kind>> = { tsc: "tsc", eslint: "eslint", stylelint: "eslint", jest: "test", vitest: "test", "node --test": "test" }

/** The kind an npm script's name states, or undefined when it is not certain. */
export const scriptKind = (script: string): Kind | undefined => (Object.hasOwn(SCRIPTS, script) ? SCRIPTS[script] : undefined)

/** The words of a command from the program it names: `node --test`, and the program of an install that node is told to start by its file. */
const programWords = (command: readonly string[]): readonly string[] => {
    const [tool = "", ...rest] = command.map((word, at) => (at === 0 ? basename(word).replace(/\.(?:exe|cmd)$/iu, "") : word))
    if (tool !== "node") return [tool, ...rest]
    const file = rest.findIndex((word) => !word.startsWith("-"))
    if ((file === -1 ? rest : rest.slice(0, file)).includes("--test")) return ["node --test"]
    const path = file === 0 ? (rest[0] ?? "").split(/[\\/]/u) : []
    const installed = path.indexOf("node_modules")
    // A program of a package lies below the package's folder, never right in node_modules.
    const named = installed !== -1 && installed < path.length - 2 ? /^([\w-]+)(?:\.[cm]?js)?$/u.exec(path.at(-1) ?? "")?.[1] : undefined
    return named === undefined ? ["node"] : [named, ...rest.slice(1)]
}

/** The kind a command states by its program (`eslint .`, `next build`, `node --test`), never by a later word of its arguments; undefined when it is not certain. */
export const toolKind = (command: readonly string[]): Kind | undefined => {
    const [tool, first] = programWords(command)
    if (tool === undefined) return undefined
    if ((tool === "next" || tool === "vite") && first === "build") return "appBuild"
    return Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : undefined
}

/** The package `cwd` lies in: the nearest package.json at or above it, as npm finds it; undefined when there is none. */
export const packageAt = (cwd: string): Manifest | undefined => {
    for (let at = cwd; ; at = dirname(at)) {
        if (existsSync(join(at, "package.json"))) return readManifest(join(at, "package.json"))
        if (dirname(at) === at) return undefined
    }
}
