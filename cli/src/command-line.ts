import { Command, CommanderError } from "commander"
import { UsageError } from "./shared/errors.js"
import { spellingOf } from "./shared/verb.js"
import type { AnyVerb, FlagSpec, RawFlagValues } from "./shared/verb.js"

/** How a command line becomes a verb and its flag values: the one reader of the command a person types (main.ts) and of a step an orchestrator names (call.ts). */

/** The CLI's own options. */
export interface GlobalOptions {
    readonly json?: boolean
    readonly cwd?: string
}

/** A command line as read: the verb it names, the CLI's own options and the values of the verb's flags. */
export interface CommandLine {
    readonly verb: AnyVerb
    readonly options: GlobalOptions
    readonly flags: RawFlagValues
}

const globalsOf = (command: Command): GlobalOptions => command.optsWithGlobals<GlobalOptions>()

/** The flag values commander parsed for a verb: its positionals and options, read through each flag's own spec. */
const valuesOf = (verb: AnyVerb, command: Command): RawFlagValues => {
    const options = globalsOf(command)
    const flags = command.opts<Record<string, string | boolean | readonly string[] | undefined>>()
    const positionals = Object.keys(verb.flags).filter((name) => verb.flags[name]?.positional === true || verb.flags[name]?.kind === "rest")
    const given = command.processedArgs as unknown[]
    const operand = (value: unknown, spec: FlagSpec | undefined): string | readonly string[] | undefined => {
        if (spec?.kind === "rest") return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []
        return typeof value === "string" ? value : undefined
    }
    const positionalValues = Object.fromEntries(positionals.map((name, index) => [name, operand(given[index], verb.flags[name])]))
    // commander stores `--max-ticks` as `maxTicks` and `--no-commit` as a negated `commit`, so read each flag through its own option.
    const optionValue = (name: string, spec: FlagSpec): string | boolean | readonly string[] | undefined => {
        // The CLI's own --cwd is parsed by the program, whatever verb declares it.
        if (name === "cwd") return options.cwd
        const option = command.options.find((candidate) => candidate.long === `--${name}`)
        const value = option === undefined ? undefined : flags[option.attributeName()]
        if (spec.kind === "list") return typeof value === "object" ? value : []
        if (spec.kind === "string") return typeof value === "string" ? value : undefined
        return option?.negate === true ? value === false : value === true
    }
    return Object.fromEntries(Object.entries(verb.flags).map(([name, spec]) => [name, spec.positional === true || spec.kind === "rest" ? positionalValues[name] : optionValue(name, spec)]))
}

/** Adds one flag to a verb's command: a rest or positional flag as an argument, any other as an option. */
const addFlag = (command: Command, flag: string, spec: FlagSpec): void => {
    if (spec.kind === "rest") {
        command.argument(spec.required === true ? `<${flag}...>` : `[${flag}...]`, spec.summary)
        return
    }
    if (spec.positional === true) {
        command.argument(spec.required === true ? `<${flag}>` : `[${flag}]`, spec.summary)
        return
    }
    const spelling = spec.kind === "boolean" ? `--${flag}` : `--${flag} <value>`
    if (spec.kind === "list") command.option(spelling, spec.summary, (value: string, previous: readonly string[] | undefined) => [...(previous ?? []), value])
    else if (spec.required === true) command.requiredOption(spelling, spec.summary)
    else command.option(spelling, spec.summary)
}

/**
 * Adds one verb to the program, creating its group command on first use; its help is generated from its definition. A one-word verb whose word is also
 * a group (`starci check` beside `starci check lint`) is that group's own action: the group parses only the options before its subcommand, so a
 * subcommand's flag of the same name (`--base`) stays the subcommand's.
 */
export const register = (program: Command, verb: AnyVerb, verbs: readonly AnyVerb[], act: (line: CommandLine) => void | Promise<void>): void => {
    const [first, second] = verb.path
    const group = program.commands.find((command) => command.name() === first)
    let command: Command
    if (second === undefined) command = (group ?? program.command(first)).description(verb.summary)
    else command = (group ?? program.command(first).description(`${first} verbs`)).command(second).description(verb.summary)
    const self = verbs.find((candidate) => candidate.path.length === 1 && candidate.path[0] === first)
    if (self !== undefined && verbs.some((candidate) => candidate.path[0] === first && candidate.path.length === 2)) program.commands.find((each) => each.name() === first)?.enablePositionalOptions()
    for (const [flag, spec] of Object.entries(verb.flags)) addFlag(command, flag, spec)
    if (verb.forward === true) command.addHelpText("after", ["", `Every argument is @starci/hfs's: starci ${spellingOf(verb)} --help prints its flags.`].join("\n"))
    command.action(async (...received: unknown[]) => {
        const self = received.at(-1)
        if (self instanceof Command) await act({ verb, options: globalsOf(self), flags: valuesOf(verb, self) })
    })
}

/** Takes the CLI's own options (`--json`, `--cwd <dir>`) out of an argv; what is left belongs to the verb. */
export const splitGlobals = (argv: readonly string[]): { readonly options: GlobalOptions; readonly rest: readonly string[] } => {
    const rest: string[] = []
    let json = false
    let cwd: string | undefined
    for (let at = 0; at < argv.length; at += 1) {
        const token = argv[at] ?? ""
        if (token === "--") {
            rest.push(...argv.slice(at))
            break
        }
        if (token === "--json") json = true
        else if (token.startsWith("--cwd=")) cwd = token.slice("--cwd=".length)
        else if (token === "--cwd") {
            cwd = argv[at + 1]
            at += 1
        } else rest.push(token)
    }
    return { options: { json, ...(cwd === undefined ? {} : { cwd }) }, rest }
}

/**
 * The forwarded verb a command line names (`starci app <verb> ...`) with the arguments it hands @starci/hfs as typed, or
 * undefined when it names another verb (commander parses those).
 */
export const forwardedOf = (argv: readonly string[], verbs: readonly AnyVerb[]): { readonly verb: AnyVerb; readonly options: GlobalOptions; readonly args: readonly string[] } | undefined => {
    const { options, rest } = splitGlobals(argv)
    const verb = verbs.find((candidate) => candidate.forward === true && candidate.path[0] === rest[0] && candidate.path[1] === rest[1])
    return verb === undefined ? undefined : { verb, options, args: rest.slice(verb.path.length) }
}

/** Commander's program, which throws what is wrong with a command line and prints nothing of it. */
export const quietProgram = (): Command =>
    new Command("starci")
        .option("--json", "print one json envelope instead of human text")
        .option("--cwd <path>", "run as if started in this directory (a verb that lists --cwd takes it as its own folder)")
        .configureOutput({ outputError: () => undefined })
        .exitOverride()

/** What commander found wrong, as the CLI's own refusal. */
export const usageOf = (error: CommanderError): UsageError => new UsageError(`${error.message.replace(/^error: /, "")} (see starci <command> --help)`)

/** Reads a command line without running it; refuses CLI_USAGE for one that names no verb of `verbs` or gives it a wrong argument. */
export const readCommandLine = (argv: readonly string[], verbs: readonly AnyVerb[]): CommandLine => {
    const forwarded = forwardedOf(argv, verbs)
    if (forwarded !== undefined) return { verb: forwarded.verb, options: forwarded.options, flags: { args: forwarded.args } }
    let read: CommandLine | undefined
    const program = quietProgram().configureOutput({ writeOut: () => undefined, writeErr: () => undefined })
    for (const verb of verbs) register(program, verb, verbs, (line) => { read = line })
    try {
        program.parse([...argv], { from: "user" })
    } catch (error: unknown) {
        if (error instanceof CommanderError) throw usageOf(error)
        throw error
    }
    if (read === undefined) throw new UsageError(`${argv.join(" ")} names no command`)
    return read
}
