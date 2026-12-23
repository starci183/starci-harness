import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"

/** A call that starts a process: through the CLI's runner (shared/exec.ts), or node's own. */
const SPAWN = /(?<![.\w])(?:captureNpm|runNpm|captureCommand|captureTool|runTool|captureToolSync|spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\(/gu

/** The call that takes any argv: outside the door nobody can say what it starts. */
const ANY_ARGV = "captureCommand("

const NPM = /^(?:captureNpm|runNpm)\(/u

/**
 * npm calls that read, publish or withdraw metadata and build nothing. `unpublish` withdraws a version from a registry; `install --package-lock-only` resolves
 * the lockfile and writes no node_modules, runs no script and compiles nothing.
 */
const LIGHT_NPM = /^\w+\(\s*\[\s*(?:"(?:view|pack|publish|unpublish|--version)"|"install",\s*"--package-lock-only")/u

/** A tool that is heavy whatever runs it, as a word of its own in a string: npm, a compiler, a linter, a test runner, a bundler, a browser run. */
const HEAVY_TOOL = /["'`/](?:npm|npx|tsc|eslint|jest|vitest|playwright|next|webpack)(?:\.[cm]?js|\.cmd)?["'`]/u

/** A container build or run: docker, or the client uat.ts `dockerBin` names. */
const CONTAINER = /^\w+\(\s*(?:"docker"|dockerBin\(\)),\s*(?:\[\s*"(?:build|buildx|run|compose)"|args\b)/u

/** The runner, the one door, what its specs stand on, and the samples of this check's own spec. */
const OWNERS = new Set(["shared/exec.ts", "shared/heavy/index.ts", "shared/heavy/virtual-host-fixture.ts", "core/check/heavy-sites.test.ts"])

/** The text of the call that starts at `from`, up to its closing parenthesis; what a string holds closes nothing. */
const callAt = (source: string, from: number): string => {
    let depth = 0
    let quote = ""
    for (let at = from; at < source.length; at += 1) {
        const char = source.charAt(at)
        if (quote !== "") {
            if (char === "\\") at += 1
            else if (char === quote) quote = ""
        } else if (char === '"' || char === "'" || char === "`") quote = char
        else if (char === "(") depth += 1
        else if (char === ")" && --depth === 0) return source.slice(from, at + 1)
    }
    return source.slice(from)
}

/** One spawn site that runs a heavy command around the door. */
interface Bypass {
    readonly file: string
    readonly line: number
    readonly text: string
}

/** The spawns of one source that start a heavy command, or one nobody can tell from its text. */
export const bypassesIn = (file: string, source: string): Bypass[] =>
    [...source.matchAll(SPAWN)].flatMap((found): Bypass[] => {
        const start = source.lastIndexOf("\n", found.index) + 1
        const line = source.slice(start, source.indexOf("\n", found.index))
        if (/^\s*(?:\/\/|\/?\*)/u.test(line)) return []
        const call = callAt(source, found.index)
        const heavy = call.startsWith(ANY_ARGV) || (NPM.test(call) ? !LIGHT_NPM.test(call) : HEAVY_TOOL.test(call) || CONTAINER.test(call))
        return heavy ? [{ file, line: source.slice(0, found.index).split("\n").length, text: line.trim() }] : []
    })

/** The spawn sites of the CLI's own source that go around the one door for heavy work. */
export const heavyBypasses = (source: string): Bypass[] =>
    globSync("**/*.ts", { cwd: source })
        .map((file) => file.replaceAll("\\", "/"))
        .filter((file) => !OWNERS.has(file))
        .flatMap((file) => bypassesIn(file, readFileSync(join(source, file), "utf8")))

/** `starci check heavy-sites`: every heavy command the CLI spawns goes through the one door (shared/heavy/index.ts `run`); red names each that goes around it. */
export const checkHeavySitesVerb = defineVerb({
    path: ["check", "heavy-sites"],
    summary: "audit the CLI's source: every spawn of a heavy command (an npm install or build, a command check, tsc, eslint, a test runner, a container) goes through the one door for heavy work, run(); red names each site that goes around it",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/check-heavy-sites",
    flags: {},
    run: () => {
        const source = join(runtimeRoot(), "cli", "src")
        const bypasses = heavyBypasses(source)
        const lines = bypasses.length === 0 ? ["every heavy spawn goes through the one door"] : bypasses.map((site) => `${site.file}:${String(site.line)}: ${site.text}`)
        return Promise.resolve({ data: { source, bypasses, verdict: bypasses.length === 0 ? "green" : "red" }, message: [...lines, `verdict: ${bypasses.length === 0 ? "green" : "red"}`].join("\n"), exitCode: bypasses.length === 0 ? 0 : 1 })
    },
})
