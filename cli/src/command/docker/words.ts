import { EXIT_USAGE, Refusal, UsageError } from "../../shared/errors.js"

/** The docker commands of the CLI. */
export type DockerCommand = "build" | "up" | "down"

/** One option a command takes: its long name, its letter, and whether it takes a value. */
interface Option {
    readonly name: string
    readonly letter?: string
    readonly value: boolean
}

const flag = (name: string, letter?: string): Option => ({ name, value: false, ...(letter === undefined ? {} : { letter }) })
const valued = (name: string, letter?: string): Option => ({ name, value: true, ...(letter === undefined ? {} : { letter }) })

/** The options of `docker compose` itself, which name the project; they go before the subcommand. */
const PROJECT: readonly Option[] = [valued("file", "f"), valued("project-name", "p"), valued("profile"), valued("env-file"), valued("project-directory"), valued("progress"), valued("ansi"), valued("parallel"), flag("compatibility")]

/** What each command takes. Nothing here deletes data, publishes an image or keeps the terminal attached: an option that is not listed is refused, so one docker adds later is too. */
const OPTIONS: Readonly<Record<DockerCommand, readonly Option[]>> = {
    build: [
        valued("file", "f"), valued("tag", "t"), valued("build-arg"), valued("build-context"), valued("target"), valued("platform"), valued("label"), valued("progress"), valued("secret"), valued("ssh"),
        valued("network"), valued("add-host"), valued("cache-from"), valued("cache-to"), valued("no-cache-filter"), valued("iidfile"), valued("metadata-file"), valued("shm-size"), valued("ulimit"),
        valued("provenance"), valued("sbom"), flag("pull"), flag("no-cache"), flag("load"), flag("quiet", "q"),
    ],
    up: [
        flag("detach", "d"), flag("build"), flag("no-build"), flag("force-recreate"), flag("no-recreate"), flag("always-recreate-deps"), flag("no-deps"), flag("no-start"), flag("remove-orphans"),
        flag("quiet-pull"), flag("quiet-build"), flag("wait"), flag("yes", "y"), valued("wait-timeout"), valued("pull"), valued("scale"), valued("timeout", "t"),
    ],
    down: [flag("remove-orphans"), valued("timeout", "t")],
}

/** The long options that delete volumes or images, as docker reads them (`--volume` is `--volumes` to compose). */
const DELETES = new Set(["volumes", "volume", "rmi", "renew-anon-volumes", "prune"])
/** The letters that delete volumes: `-v` of down, `-V` of up. */
const DELETING_LETTERS = new Set(["v", "V"])

const refuseDelete = (command: DockerCommand, word: string): never => {
    throw new Refusal("DOCKER_DELETES_DATA", `docker ${command} ${word} deletes volumes or images, which starci docker never does; nothing was run. A person who wants the data gone does it by hand`, EXIT_USAGE)
}

/** Refuses a word that asks docker to delete data, alone, with a value or inside a cluster of letters, before anything reads it as an option's value. */
const assertKeepsData = (command: DockerCommand, word: string, options: readonly Option[]): void => {
    if (word.startsWith("--")) {
        const [name = ""] = word.slice(2).split("=")
        if (DELETES.has(name.toLowerCase().replaceAll("_", "-"))) refuseDelete(command, word)
        return
    }
    if (!word.startsWith("-")) {
        if (word === "prune") refuseDelete(command, word)
        return
    }
    for (const letter of word.slice(1)) {
        if (DELETING_LETTERS.has(letter)) refuseDelete(command, word)
        // The rest of the word is this option's value (`-fvolumes.yaml`).
        if (options.some((option) => option.letter === letter && option.value)) return
    }
}

/** A docker command read whole: what names the project, what the command takes, and its operands (services, or the build context). */
export interface DockerWords {
    readonly command: DockerCommand
    readonly project: readonly string[]
    readonly options: readonly string[]
    readonly operands: readonly string[]
    /** Whether a flag of the command was given. */
    readonly has: (name: string) => boolean
}

const SERVICE = /^[A-Za-z0-9][\w.-]*$/u

/** An option as the refusal lists it: `--name (-n)`. */
const spelled = ({ name, letter }: Option): string => (letter === undefined ? `--${name}` : `--${name} (-${letter})`)

/** One option as it was given, its value taken from its own word or from the next one. */
interface Given {
    readonly option: Option
    readonly value?: string | undefined
}

/** The one spelling docker is given an option in. */
const rewritten = ({ option, value }: Given): string => (value === undefined ? `--${option.name}` : `--${option.name}=${value}`)

/** The value of an option: what is left of its word, else the next word, never one that looks like an option. */
const valueOf = (option: Option, rest: string | undefined, queue: string[]): string => {
    const value = rest ?? queue.shift()
    if (value === undefined || value === "" || value.startsWith("-")) throw new UsageError(`--${option.name} needs a value`)
    return value
}

/** `--name`, `--name value` or `--name=value`; undefined for a word that is no option of these. */
const longOption = (word: string, all: readonly Option[], queue: string[]): readonly Given[] | undefined => {
    const at = word.indexOf("=")
    const name = at < 0 ? word.slice(2) : word.slice(2, at)
    const option = all.find((one) => one.name === name)
    if (option === undefined || (!option.value && at >= 0)) return undefined
    return [option.value ? { option, value: valueOf(option, at < 0 ? undefined : word.slice(at + 1), queue) } : { option }]
}

/** The letters of `-abc value`: the first that takes a value takes what is left of the word; undefined when a letter is no option of these. */
const shortOptions = (word: string, all: readonly Option[], queue: string[]): readonly Given[] | undefined => {
    const found: Given[] = []
    for (let at = 1; at < word.length; at++) {
        const option = all.find((one) => one.letter === word[at])
        if (option === undefined) return undefined
        if (option.value) {
            const rest = word.slice(at + 1).replace(/^=/u, "")
            return [...found, { option, value: valueOf(option, rest === "" ? undefined : rest, queue) }]
        }
        found.push({ option })
    }
    return found.length === 0 ? undefined : found
}

/** Refuses operands the command cannot take: a build has one context, the others name services. */
const assertOperands = (command: DockerCommand, operands: readonly string[]): void => {
    if (command === "build") {
        if (operands.length !== 1) throw new UsageError("name one build context: starci docker build -- -t <image> <folder>")
        return
    }
    const strange = operands.find((word) => !SERVICE.test(word))
    if (strange !== undefined) throw new UsageError(`"${strange}" is not a service name`)
}

/** Reads the words after `--`; refuses DOCKER_DELETES_DATA for one that deletes data, CLI_USAGE for one it does not know. Every option is rewritten as `--name` or `--name=value`, so docker reads it the way it was judged. */
export const readWords = (command: DockerCommand, words: readonly string[]): DockerWords => {
    const own = OPTIONS[command]
    const all = command === "build" ? own : [...own, ...PROJECT]
    for (const word of words) assertKeepsData(command, word, all)
    const given: Given[] = []
    const operands: string[] = []
    const queue = [...words]
    for (let word = queue.shift(); word !== undefined; word = queue.shift()) {
        if (!word.startsWith("-")) {
            operands.push(word)
            continue
        }
        const read = word.startsWith("--") ? longOption(word, all, queue) : shortOptions(word, all, queue)
        if (read === undefined) throw new UsageError(`starci docker ${command} does not take ${word}; it takes ${all.map(spelled).join(", ")}`)
        given.push(...read)
    }
    assertOperands(command, operands)
    const project = given.filter(({ option }) => !own.includes(option)).map(rewritten)
    const options = given.filter(({ option }) => own.includes(option)).map(rewritten)
    return { command, project, options, operands, has: (name) => given.some(({ option }) => option.name === name) }
}

/** The argv of a read command. `up` is always detached: the CLI ends when the containers are up. */
export const dockerArgv = ({ command, project, options, operands }: DockerWords): string[] => {
    if (command === "build") return ["docker", "build", ...options, ...operands]
    const detached = command === "up" && !options.includes("--detach") ? ["--detach"] : []
    return ["docker", "compose", ...project, command, ...detached, ...options, ...operands]
}
