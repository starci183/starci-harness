import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"

const STARTERS = "captureNpm|runNpm|captureCommand|captureTool|runTool|captureToolSync|probeTool|startDetached|startRelayed|spawn|spawnSync|exec|execSync|execFile|execFileSync|fork"

/** A call that starts a process: through the CLI's runner (shared/exec.ts, shared/relay.ts), or node's own. */
const SPAWN = new RegExp(String.raw`(?<![.\w])(?:${STARTERS})\(`, "gu")

/** An import that gives a starter another name, or all of node's under one: the calls made with it would not read as starts. */
const RENAMED = new RegExp(String.raw`\b(?:${STARTERS}) as \w+|(?:\* as |import )\w+ from "(?:node:)?child_process"|import\("(?:node:)?child_process"\)`, "gu")

/** The call that takes any argv: outside the door nobody can say what it starts. */
const ANY_ARGV = /^captureCommand\b/u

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

/** The runners, the one door, what its specs stand on, and the specs whose samples are such starts. */
const OWNERS = new Set(["shared/exec.ts", "shared/relay.ts", "shared/heavy/index.ts", "shared/heavy/virtual-host-fixture.ts", "shared/host-reader.test.ts", "command/check/heavy-sites.test.ts", "command/check/structure-lint.test.ts"])

/** A tool its call names outright; docker only with a subcommand named beside it. */
const NAMED_TOOL = /^\w+\(\s*(?:"(?!docker")[\w.-]+"|(?:"docker"|dockerBin\(\)),\s*\[\s*"[\w-]+")/u

/** Another process of this CLI, or of an app's own: it queues its heavy work itself, so what starts it takes nothing. */
const STARCI = /^\w+\(\s*(?:\[\s*)?process\.execPath,\s*(?:\[\s*)?(?:\.{0,3}appCli\(|MAIN\b|mainScript\(\)|process\.argv\[1\]|join\([^)]*"main\.js"\))/u

/** The starts whose tool or arguments their text does not name, each judged by hand: `file tool` to why it is no heavy work. */
const LIGHT: Readonly<Record<string, string>> = {
    "shared/host-reader.ts shell()": "asks the OS for the process table and the free commit; the pool itself waits for it",
    "shared/process-start.ts shell": "asks the OS when a process started",
    "shared/process-table.ts shell": "asks the OS when processes started",
    "command/lane/worktree-reap.ts taskkill": "ends processes",
    "shared/worktree/worktree.ts process.execPath": "writes the git hooks of a worktree",
    "command/vps/up-ci.ts bash": "a shell of the machine it watches, over ssh",
    "command/test/coverage-scope.ts process.execPath": "jest prints its configuration and runs no test",
    "command/lane/docker-janitor.ts \"docker\"": "lists and removes what docker left behind; it frees memory and must run on a full host",
    "shared/services/host.ts tool": "a service of infra/host/services.yaml, asked, started or stopped: the host's own upkeep must run on a full host",
    "shared/services/host.ts argv": "a service of infra/host/services.yaml that outlives the CLI, so no run could end with it",
    "shared/services/host.ts schtasksPath()": "reads the task scheduler",
    "command/host/run-script.ts prepared.command": "a command of the owner's on a host of the owner's, never a build of a repository",
    "command/check/dna-browser.ts binary": "a browser driven over its socket while it lives, which a run that only ends cannot be; one per verb, ended with it, and 673 MiB for its whole tree after 60 openings of a page of 1000 cards (2026-12-24)",
    "command/lane/gate.ts command.file": "a lane's gate: a process of this CLI, which queues its heavy work itself",
    "command/lane/gate.ts pushCommand.file": "git, or a process of this CLI",
    "command/lane/batch.ts process.execPath": "a lane's gate: a process of this CLI, which queues its heavy work itself",
    "shared/packages/packages.ts process.execPath": "reads the package manifests and prints the order they are installed in",
    "shared/packages/pack-loads.ts process.execPath": "loads the modules of a packed CLI once and does no work of theirs",
    "command/lane/stack-stop.ts process.execPath": "asks an app's own CLI what of its stack runs",
    "shared/hfs/hfs.ts process.execPath": "this same `app check` with its own heap: the second process books itself",
    "command/docker/docker.ts dockerBin()": "a read, or the `down` that gives memory back: outsidePool refuses every other word",
    "shared/lane/run-argv.ts tool === \"node\" ? process.execPath : tool": "a command that names no heavy program (directWorkload); one that does goes through the door",
}

/**
 * The one import of all of node's starters under one name (the owner's word, 2026-12-27), by its file and its very text. The recorder of the harness gate puts a watched function in the
 * place of each starter, so that the processes a step starts are followed too: only the module's own object can be changed, and the synchronous starts are seen in no other way. It starts
 * nothing. So the file is no owner: each line of it that names the module, its object, the starter it takes (`call`) or the watched one (`watched`) is one of `uses`, by its text and as often as it stands there today, or it is refused,
 * and so is every start.
 */
const WRAPPER = {
    file: "shared/release/read-trace.ts",
    object: "childProcess",
    module: "node:child_process",
    uses: new Map([
        ["const call = original as AnyFunction", 1],
        ["const watched = function (this: unknown, ...args: unknown[]): unknown {", 1],
        ["return (new.target as unknown) === undefined ? Reflect.apply(call, this, args) : Reflect.construct(call, args, new.target)", 1],
        ["for (const key of Reflect.ownKeys(call)) {", 3],
        ["const own = Reflect.getOwnPropertyDescriptor(call, key)", 3],
        ['if (own !== undefined && key !== "prototype") Reflect.defineProperty(watched, key, own)', 3],
        ["Reflect.set(holder, name, watched)", 1],
        ['const native: unknown = Reflect.get(call, "native")', 1],
        ['Reflect.set(watched, "native", function (this: unknown, ...args: unknown[]): unknown {', 1],
        ["const call = Reflect.get(childProcess, name) as AnyFunction", 2],
        ["const watched = function (this: unknown, file: unknown, ...rest: unknown[]): unknown {", 1],
        ["return Reflect.apply(call, this, [file, args, { ...options, env: environment(options.env) }, ...(callback === undefined ? [] : [callback])])", 1],
        ["Reflect.set(childProcess, name, watched)", 2],
        ["const watched = function (this: unknown, command: unknown, ...rest: unknown[]): unknown {", 1],
        ["return Reflect.apply(call, this, [command, { ...options, env: environment(options.env) }, ...(callback === undefined ? [] : [callback])])", 1],
    ]),
} as const

const WRAPPER_IMPORT = `import ${WRAPPER.object} from "${WRAPPER.module}"`

/** What names the module, its object, the starter taken from it or the watched one. */
const WRAPPED = /child_process|\b(?:childProcess|call|watched)\b/u

/** A comment that begins a line, one after another; what follows it on its last line is code. */
const LEADING_COMMENTS = /^(?:[ \t]*\/\*[\s\S]*?\*\/)+|^[ \t]*\/\/.*$/gmu

const withoutComments = (source: string): string => source.replaceAll(LEADING_COMMENTS, (comment) => comment.replaceAll(/[^\n]/gu, " "))

/** The lines of the wrapper, with `known` found in them already, that do more than wrap. Its import passes once. */
const beyondWrapping = (source: string, known: readonly Bypass[]): Bypass[] => {
    const lines = source.split("\n").map((line) => line.trim())
    const passes = lines.indexOf(WRAPPER_IMPORT)
    const found = new Set(known.map(({ line }) => line))
    const left = new Map<string, number>(WRAPPER.uses)
    /** Whether the line is the recorder's own, each time it is met. */
    const isOwn = (text: string): boolean => {
        const times = left.get(text) ?? 0
        left.set(text, times - 1)
        return times > 0
    }
    return [
        ...known.filter(({ line }) => line !== passes + 1),
        ...lines.flatMap((text, index): Bypass[] => (index === passes || found.has(index + 1) || !WRAPPED.test(text) || isOwn(text) ? [] : [{ file: WRAPPER.file, line: index + 1, text }])),
    ].toSorted((left, right) => left.line - right.line)
}

/** The first argument of a call, as written. */
const toolOf = (call: string): string => {
    const inside = call.slice(call.indexOf("(") + 1, -1)
    let depth = 0
    for (let at = 0; at < inside.length; at += 1) {
        const char = inside.charAt(at)
        if ("([{".includes(char)) depth += 1
        else if (")]}".includes(char)) depth -= 1
        else if (char === "," && depth === 0) return inside.slice(0, at).trim()
    }
    return inside.trim()
}

/** Whether nobody can tell from a call's text what it starts, and it is not judged (LIGHT). A spec's own children are its fixtures. */
const unnamed = (file: string, call: string): boolean =>
    !file.endsWith(".test.ts") && !NPM.test(call) && !NAMED_TOOL.test(call) && !STARCI.test(call) && LIGHT[`${file} ${toolOf(call)}`] === undefined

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

const lineOf = (source: string, at: number): number => source.slice(0, at).split("\n").length

/** The starts of one source that run a heavy command, or one nobody can tell from its text, and the imports that hide a start under another name. */
export const bypassesIn = (file: string, text: string): Bypass[] => {
    const source = file === WRAPPER.file ? withoutComments(text) : text
    const found = [
        ...[...source.matchAll(RENAMED)].map((found): Bypass => ({ file, line: lineOf(source, found.index), text: found[0] })),
        ...[...source.matchAll(SPAWN)].flatMap((found): Bypass[] => {
            const start = source.lastIndexOf("\n", found.index) + 1
            const line = source.slice(start, source.indexOf("\n", found.index))
            if (/^\s*(?:\/\/|\/?\*)/u.test(line)) return []
            const call = callAt(source, found.index)
            const heavy = ANY_ARGV.test(call) || (NPM.test(call) ? !LIGHT_NPM.test(call) : HEAVY_TOOL.test(call) || CONTAINER.test(call) || unnamed(file, call))
            return heavy ? [{ file, line: lineOf(source, found.index), text: line.trim() }] : []
        }),
    ]
    return file === WRAPPER.file ? beyondWrapping(source, found) : found
}

/** The spawn sites of the CLI's own source that go around the one door for heavy work, and the entries of LIGHT whose site is gone. */
export const heavyBypasses = (source: string): Bypass[] => {
    const sources = new Map(globSync("**/*.ts", { cwd: source }).map((file) => [file.replaceAll("\\", "/"), readFileSync(join(source, file), "utf8")]))
    const standing = new Set([...sources].flatMap(([file, text]) => [...text.matchAll(SPAWN)].map((found) => `${file} ${toolOf(callAt(text, found.index))}`)))
    const gone = Object.keys(LIGHT).filter((entry) => !standing.has(entry)).map((entry): Bypass => ({ file: "command/check/heavy-sites.ts", line: 0, text: `LIGHT names a start that is gone: ${entry}` }))
    const wrapping = (sources.get(WRAPPER.file) ?? "").split("\n").map((line) => line.trim())
    const unwrapped = [[WRAPPER_IMPORT, 1] as const, ...WRAPPER.uses].filter(([line, times]) => wrapping.filter((each) => each === line).length < times).map(([line]) => line).map((line): Bypass => ({ file: "command/check/heavy-sites.ts", line: 0, text: `WRAPPER names a line that is gone from ${WRAPPER.file}: ${line}` }))
    return [...[...sources].filter(([file]) => !OWNERS.has(file)).flatMap(([file, text]) => bypassesIn(file, text)), ...gone, ...unwrapped]
}

/** `starci check heavy-sites`: every heavy command the CLI spawns goes through the one door (shared/heavy/index.ts `run`); red names each that goes around it. */
export const checkHeavySitesVerb = defineVerb({
    path: ["check", "heavy-sites"],
    summary: "audit the CLI's source: every spawn of a heavy command (an npm install or build, a command check, tsc, eslint, a test runner, a container) goes through the one door for heavy work, run(); red names each site that goes around it",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-heavy-sites",
    flags: {},
    run: () => {
        const source = join(runtimeRoot(), "cli", "src")
        const bypasses = heavyBypasses(source)
        const lines = bypasses.length === 0 ? ["every heavy spawn goes through the one door"] : [...bypasses.map((site) => `${site.file}:${String(site.line)}: ${site.text}`), "contexts/harness/cli/heavy-child.yaml: start a heavy command with run() of cli/src/shared/heavy. A start that is no heavy work gets an entry of LIGHT with its reason (command/check/heavy-sites.ts)"]
        return Promise.resolve({ data: { source, bypasses, verdict: bypasses.length === 0 ? "green" : "red" }, message: [...lines, `verdict: ${bypasses.length === 0 ? "green" : "red"}`].join("\n"), exitCode: bypasses.length === 0 ? 0 : 1 })
    },
})
