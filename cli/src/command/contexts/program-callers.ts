import { join } from "node:path"
import { filesUnder, readText } from "../../shared/yaml-form.js"

/**
 * The commands a program of the harness calls, read from the programs themselves: a workflow, a git hook, a script and the scripts of a
 * package.json, the lines the managed workflows are rendered from, and the code of a command that starts another one or runs its function.
 * Such a command needs no flow, since no agent decides when it runs.
 */

/** A file whose lines are run: a workflow, a git hook, a shell script, a package.json. */
const RUN_FILE = /\/(?:workflows|actions|hooks|husky)\/[^.][^/]*$|\.(?:sh|ps1)$|\/package\.json$/
/** The code that builds such lines or starts a command itself. */
const CODE_FILE = /(?<!\.test|\.spec|\.d)\.m?ts$/

const WORDS = "([a-z][\\w-]*(?: [a-z][\\w-]*){0,2})"
const NAME = `starci(?:-harness)? ${WORDS}`
/** A line that is run, not a comment, a title or a message. */
const SAID_ONLY = /^\s*(?:#|\/\/|\/?\*|-?\s*(?:name|description):|echo\b)/
const RUN_LINE = new RegExp(`(?<![\`\\w@/.-])${NAME}`, "g")
/** The same in a workflow of the harness, which runs the CLI it has just built. */
const OWN_BUILD = new RegExp(`(?<![\`\\w@/.-])node cli/dist/main\\.js ${WORDS}`, "g")
/** In code: a text or a line of a workflow that begins with the call. */
const BUILT_LINE = new RegExp(`(?:['"\`(]|run: )npx (?:--[\\w-]+ )*${NAME}`, "g")
/** In code: the words of a call in a list, after the CLI's own path or alone; never the `path` a command declares. */
const LISTED = /(?<!path: )\[([^[\]"]*,\s*(?:"--[\w-]+",\s*)*)?"([a-z][\w-]*)",\s*"([a-z][\w-]*)"(?:,\s*"([a-z][\w-]*)")?/g
/** In code: a step of an orchestrator. */
const STEP = /\bcommand: "([a-z][\w-]*(?: [a-z][\w-]*)+)"/g
/** In code: what a file takes from shared/. */
const SHARED = /import \{([^}]*)\} from "[^"]*\/shared\/[^"]+\.js"/g
/** A file of the CLI's commands: its group and its command. */
const COMMAND_FILE = /\/command\/([\w-]+)\/([\w-]+)\.ts$/

const camel = (word: string): string => word.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase())

/** The names after `starci` a program file runs. */
const inRunFile = (text: string): string[] =>
    text
        .split("\n")
        .filter((line) => !SAID_ONLY.test(line))
        .flatMap((line) => [...line.matchAll(RUN_LINE), ...line.matchAll(OWN_BUILD)].flatMap((match) => match[1] ?? []))

const inCode = (text: string, tools: ReadonlySet<string>): string[] => {
    const code = text.split("\n").filter((line) => !SAID_ONLY.test(line)).join("\n")
    return [
        ...[...code.matchAll(BUILT_LINE)].flatMap((match) => match[1] ?? []),
        ...[...code.matchAll(STEP)].flatMap((match) => match[1] ?? []),
        // `["npm", "install"]` alone is npm's own command
        ...[...code.matchAll(LISTED)].filter(([, before, first = ""]) => before !== undefined || !tools.has(first)).map(([, , ...words]) => words.join(" ")),
    ]
}

const fromShared = (text: string): ReadonlySet<string> => new Set([...text.matchAll(SHARED)].flatMap(([, names = ""]) => names.split(",").map((name) => name.trim())))

/** The commands whose own function, named like the command and kept in shared/, another file of the CLI runs: `publishDev` of `npm publish-dev`. */
const byFunction = (files: readonly string[]): string[] => {
    const taken = files.map((file) => ({ file, names: fromShared(readText(file)) }))
    return taken.flatMap(({ file, names }) => {
        const [, group = "", command = ""] = COMMAND_FILE.exec(file) ?? []
        const own = camel(command)
        return names.has(own) && taken.some((other) => other.file !== file && other.names.has(own)) ? [`${group} ${command}`] : []
    })
}

/** What the programs under `root`, the harness, call: the words after `starci`, and each shorter beginning of them, since a command has one to three. */
export const calledByPrograms = (root: string, tools: ReadonlySet<string>): ReadonlySet<string> => {
    const under = (folder: string, accept: RegExp): string[] => filesUnder(join(root, folder), accept).filter((file) => !file.includes("/dist/"))
    const run = ["packages", ".github", "infra", "charts", "images"].flatMap((folder) => under(folder, /./).filter((file) => RUN_FILE.test(file)))
    const cli = under("cli/src", CODE_FILE).filter((file) => !file.endsWith("/registry.ts"))
    const code = [...cli, ...under("packages/hfs", CODE_FILE), ...under(".github", CODE_FILE)]
    const called = [...run.flatMap((file) => inRunFile(readText(file))), ...code.flatMap((file) => inCode(readText(file), tools)), ...byFunction(cli)]
    return new Set(called.flatMap((one) => one.split(" ").map((_, at, words) => words.slice(0, at + 1).join(" "))))
}
