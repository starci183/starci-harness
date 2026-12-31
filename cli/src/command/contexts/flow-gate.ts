import { join, posix } from "node:path"
import { contributingParts, isContributing } from "../../shared/contributing.js"
import { fits, fixedPart, isOpen } from "../../shared/flow-tree.js"
import type { Flow, FlowTree, Step } from "../../shared/flow-tree.js"
import { typeOf } from "../../shared/truth-tree.js"
import type { TruthTree } from "../../shared/truth-tree.js"
import { spellingOf } from "../../shared/verb.js"
import type { AnyVerb } from "../../shared/verb.js"
import { readText } from "../../shared/yaml-form.js"
import { calledByPrograms } from "./program-callers.js"
import type { TruthFinding } from "./truth-gate.js"

/**
 * Judges flows/ and hooks/ and holds the commands of this build to them: they say when to call a command, `--help` what it takes, its refusal
 * what to do next. So they send their reader only to folders, flows, hooks, commands and flags that are there, in a form the command takes, every command that changes
 * something is called by one or by a program (program-callers.ts), and a truth of contexts/ names no command, but for harness/cli/, which says how the CLI is built.
 */

/** The most lines of a flow and of a hook, as of a truth with steps. */
const MAX_LINES = 60
/** The truths that speak of the commands themselves. */
const OF_THE_CLI = "harness/cli/"
/** A call of the CLI: in backticks, or a whole `run`. */
const QUOTED = /`(?:npx )?starci(?:-harness)? ([^`]+)`/g
const RUN = /^(?:npx )?starci(?:-harness)? (.+)$/
/** The CLI and the word after it, wherever a text says them. */
const SPOKEN = /(?<![\w@/.-])starci(?:-harness)? ([a-z][a-z-]*)/g
/** Any text in backticks: `lane gate` is a command there, and in plain words it may be English. */
const SPAN = /`([a-z][\w-]*(?: [a-z][\w-]*)+)[^`]*`/g
/** The groups named after a tool of their own, whose `npm install` is that tool's. */
const TOOLS: ReadonlySet<string> = new Set(["npm", "docker"])
/** The flags every command takes. */
const COMMON_FLAGS: ReadonlySet<string> = new Set(["json", "cwd", "help"])
/** What stands for a name the caller fills in. */
const PLACEHOLDER = /^[<[]/

type Kind = "flow" | "command-unknown" | "command-unnamed" | "command-in-truth"
const finding = (kind: Kind, file: string, detail: string): TruthFinding => ({ kind, file, detail })
/** A file of flows/ or hooks/ as the findings name files: from contexts/. */
const beside = (file: string): string => posix.join("..", file)

interface Call {
    readonly file: string
    readonly said: string
    readonly words: readonly string[]
}

const callOf = (file: string, said: string): Call => ({ file, said: `starci ${said}`, words: said.trim().split(/\s+/) })
const quotedCalls = (file: string, text: string): Call[] => [...text.matchAll(QUOTED)].map((match) => callOf(file, match[1] ?? ""))

/** The commands of a line that is run. */
const callsOfLine = (file: string, line: string): Call[] =>
    line.split(/&&|;/).flatMap((one) => {
        const said = RUN.exec(one.trim())?.[1]
        return said === undefined ? [] : [callOf(file, said)]
    })

/** The commands a step calls: each of a `run`, and what a `do` names in backticks. */
const callsOfStep = (file: string, step: Step): Call[] => ("do" in step ? quotedCalls(file, step.do) : callsOfLine(file, step.run))

/** The command `words` begin with, the longest first: `host config set` before `host config`. */
const beginning = (words: readonly string[], verbs: ReadonlyMap<string, AnyVerb>): AnyVerb | undefined => verbs.get(words.slice(0, 3).join(" ")) ?? verbs.get(words.slice(0, 2).join(" "))

/** The commands a call names: `lane gate`, each of `vps up|down`; a group alone (`npm`) names none and is there when a command is of it. */
const namedBy = ({ words }: Call, verbs: ReadonlyMap<string, AnyVerb>): { readonly found: readonly AnyVerb[]; readonly lost: boolean } => {
    const [first = "", second = ""] = words
    const alone = verbs.get(first)
    if (PLACEHOLDER.test(first)) return { found: [], lost: false }
    if (second === "" || second.startsWith("-") || PLACEHOLDER.test(second)) {
        return { found: alone === undefined ? [] : [alone], lost: alone === undefined && ![...verbs.keys()].some((name) => name.startsWith(`${first} `)) }
    }
    const whole = beginning(words, verbs)
    if (whole !== undefined) return { found: [whole], lost: false }
    const pairs = second.split("|").map((one) => verbs.get(`${first} ${one}`))
    const found = pairs.filter((one) => one !== undefined)
    if (found.length === pairs.length) return { found, lost: false }
    return { found: alone === undefined ? found : [alone], lost: alone === undefined }
}

/** The flags a call gives to the CLI itself: none after `--`. */
const flagsOf = ({ words }: Call): string[] => {
    const end = words.indexOf("--")
    return (end < 0 ? words : words.slice(0, end)).flatMap((word) => /^\[?--([a-z][\w-]*)/.exec(word)?.[1] ?? [])
}

/** The values a call gives the flags of `verb`: a name to fill in is one word, a `[...]` is left to the caller, and words after `--` are positionals. */
const givenBy = ({ said }: Call, verb: AnyVerb): { readonly flags: Readonly<Record<string, string>>; readonly words: readonly string[] } => {
    const words = said.replace(/\[[^\]]*\]/g, " ").replace(/<[^>]*>/g, (name) => name.replace(/\s+/g, "-")).trim().split(/\s+/).slice(1 + verb.path.length)
    const flags: Record<string, string> = {}
    const loose: string[] = []
    for (let at = 0; at < words.length; at += 1) {
        const word = words[at] ?? ""
        if (word === "--") return { flags, words: [...loose, ...words.slice(at + 1)] }
        const [, name, value] = /^--([a-z][\w-]*)(?:=(.*))?$/.exec(word) ?? []
        if (name === undefined) {
            loose.push(word)
            continue
        }
        const takes = name === "cwd" || verb.flags[name]?.kind === "string" || verb.flags[name]?.kind === "list"
        const next = words[at + 1]
        if (value === undefined && takes && next?.startsWith("--") === false) at += 1
        flags[name] = value ?? (takes && next?.startsWith("--") === false ? next : "")
    }
    return { flags, words: loose }
}

/** What `verb` refuses in the words of a call, by its own declaration: a value or a flag it needs, a word it has no place for, what its `demands` says. */
const formFaults = (call: Call, verb: AnyVerb): string[] => {
    const { flags, words } = givenBy(call, verb)
    const specs = Object.entries(verb.flags)
    const places = specs.filter(([, { kind, positional }]) => positional === true || kind === "rest")
    const missing = [
        ...places.filter(([, { required }], at) => required === true && words[at] === undefined).map(([name]) => `needs <${name}>`),
        ...specs.filter(([name, { kind, positional, required }]) => required === true && positional !== true && kind !== "rest" && flags[name] === undefined).map(([name]) => `needs --${name}`),
        ...specs.filter(([name, { kind }]) => (kind === "string" || kind === "list") && flags[name] === "").map(([name]) => `needs a value after --${name}`),
    ]
    const extra = places.some(([, { kind }]) => kind === "rest") ? [] : words.slice(places.length).map((word) => `has no place for ${word}`)
    if (missing.length > 0 || extra.length > 0) return [...missing, ...extra]
    const values = Object.fromEntries(places.map(([name, { kind }], at) => [name, kind === "rest" ? words.slice(at) : words[at]]))
    return [words[0] ?? "", ...Object.values(flags)].some((one) => PLACEHOLDER.test(one)) ? [] : [verb.demands?.({ ...flags, ...values }) ?? []].flat()
}

/** What a call names that this build has not, and a form its command refuses; a truth may say a command's bare name. */
const callFindings = (call: Call, verbs: ReadonlyMap<string, AnyVerb>): TruthFinding[] => {
    const { found, lost } = namedBy(call, verbs)
    if (lost) return [finding("command-unknown", call.file, `calls \`${call.said}\`, and no command has that name: \`starci explain\` lists them`)]
    const bare = call.words.length <= (found[0]?.path.length ?? 0) && call.file.startsWith(OF_THE_CLI)
    return found
        .filter((verb) => verb.forward !== true)
        .flatMap((verb) => {
            const unknown = flagsOf(call).filter((flag) => !COMMON_FLAGS.has(flag) && !(flag in verb.flags)).map((flag) => `has no --${flag}`)
            const faults = unknown.length > 0 || bare ? unknown : formFaults(call, verb)
            return faults.map((fault) => finding("command-unknown", call.file, `calls \`${call.said}\`, and \`starci ${spellingOf(verb)}\` ${fault}`))
        })
}

/** The commands a text names: a word of the registry after `starci`, or a whole command in backticks. */
const spokenIn = (text: string, verbs: ReadonlyMap<string, AnyVerb>, groups: ReadonlySet<string>): string[] => {
    const spoken = [...text.matchAll(SPOKEN)].filter((match) => groups.has(match[1] ?? "")).map((match) => text.slice(match.index).split(/[`"\\]/)[0]?.split(/\s+/).slice(0, 3).join(" ") ?? "")
    const quoted = [...text.matchAll(SPAN)].flatMap((match) => beginning((match[1] ?? "").split(" "), verbs) ?? []).map(spellingOf).filter((one) => !TOOLS.has(one.split(" ")[0] ?? ""))
    return [...new Set([...spoken, ...quoted])]
}

const COMMENT = /(?:^|\s)#.*$/gm

/** The truths outside harness/cli/ and the heads of folders that name a command, in what they say or in a comment. */
const spokenFindings = (knowledge: string, { truths, abouts }: TruthTree, verbs: ReadonlyMap<string, AnyVerb>): TruthFinding[] => {
    const groups = new Set([...verbs.keys()].map((name) => name.split(" ")[0] ?? ""))
    const texts = [...truths.map(({ file, doc }) => ({ file, said: JSON.stringify(doc) })), ...[...abouts].map(([folder, head]) => ({ file: `${folder}/about.yaml`, said: JSON.stringify(head) }))]
    return texts
        .filter(({ file }) => !file.startsWith(OF_THE_CLI))
        .flatMap(({ file, said }) => {
            const named = spokenIn([said, ...(readText(join(knowledge, file)).match(COMMENT) ?? [])].join("\n"), verbs, groups)
            return named.length === 0 ? [] : [finding("command-in-truth", file, `names ${named.map((one) => `\`${one}\``).join(", ")}: only flows/ and hooks/ call a command, so the step goes there, what a refusal means into the line the command prints, and the rule stays without the command`)]
        })
}

/** What is wrong between the commands of `verbs`, the registry of this build, the flows and the truths. */
const commandFindings = (knowledge: string, tree: TruthTree, { flows, hooks }: FlowTree, verbs: readonly AnyVerb[]): TruthFinding[] => {
    if (verbs.length === 0) return []
    const known = new Map(verbs.map((verb) => [spellingOf(verb), verb]))
    const inFlows = [
        ...[...flows, ...hooks.map(({ file, start, end }) => ({ file, steps: [...start, ...end] }))].flatMap(({ file, steps }) => steps.flatMap((step) => callsOfStep(beside(file), step))),
        ...flows.flatMap(({ file, guideline }) => guideline.flatMap(({ cli }) => callsOfLine(beside(file), cli ?? ""))),
    ]
    const ofTheCli = tree.truths.filter(({ file }) => file.startsWith(OF_THE_CLI)).flatMap(({ file, doc }) => quotedCalls(file, JSON.stringify(doc)))
    const called = new Set(inFlows.flatMap((call) => namedBy(call, known).found.map(spellingOf)))
    const uncalled = verbs.filter((verb) => verb.effect !== "read" && !called.has(spellingOf(verb)))
    // the programs are read only when a flow left something over
    const byPrograms = uncalled.length === 0 ? called : calledByPrograms(join(knowledge, ".."), TOOLS)
    const unnamed = uncalled.filter((verb) => !byPrograms.has(spellingOf(verb))).map((verb) => finding("command-unnamed", beside("flows"), `call \`starci ${spellingOf(verb)}\` nowhere, no workflow, git hook, script or other command does, and it changes something (${verb.effect}): put it where its job needs it, in the steps of a flow or a hook`))
    return [...[...inFlows, ...ofTheCli].flatMap((call) => callFindings(call, known)), ...spokenFindings(knowledge, tree, known), ...unnamed]
}

/** Whether a `where` leads to free choices alone: every truth it fits lies in a folder of type creative. */
const isCreative = (tree: TruthTree, where: string): boolean => {
    const held = tree.truths.filter(({ file }) => fits(where, file))
    return held.length > 0 ? held.every(({ file }) => typeOf(tree.abouts, posix.dirname(file)) === "creative") : typeOf(tree.abouts, where) === "creative"
}

/** Whether a `where` leads to a truth; its domain is never left to the task. */
const holds = (tree: TruthTree, where: string): boolean => fixedPart(where) !== "" && tree.truths.some(({ file }) => fits(where, file))

/** The needs of a flow no truth can answer or that a guide of a folder of type creative would, and the flows it names that are not there. */
const nameFindings = (tree: TruthTree, flow: Flow, names: ReadonlySet<string>, parts: ReadonlySet<string>): TruthFinding[] =>
    [
        ...flow.guideline
            .filter(({ where }) => isContributing(where) && !parts.has(where))
            .map(({ know, where }) => `looks for "${know}" in ${where}, which is no heading of CONTRIBUTING.md`),
        ...flow.guideline
            .filter(({ where }) => isCreative(tree, where))
            .map(({ know, where }) => `looks for "${know}" in ${where}: a guideline leads to a rule, and a guide of a folder of type creative is taken by the plan of the task`),
        ...flow.guideline
            .filter(({ where }) => !isContributing(where) && !isCreative(tree, where) && !holds(tree, where))
            .map(({ know, where }) =>
                isOpen(where) && holds(tree, fixedPart(where))
                    ? `looks for "${know}" in ${where}, and nothing in ${fixedPart(where)} fits: name a folder its folders have`
                    : `looks for "${know}" in ${fixedPart(where) || where}, which holds no truth: name a domain or a folder of one`,
            ),
        ...flow.after.filter((one) => one === flow.name || !names.has(one)).map((one) => `stands after ${one}, which is no other flow`),
    ].map((detail) => finding("flow", beside(flow.file), detail))

/** The first of the flows that wait for each other. */
const circles = (flows: readonly Flow[]): TruthFinding[] => {
    const after = new Map(flows.map((flow) => [flow.name, flow.after]))
    const reaches = (from: string, to: string, seen: ReadonlySet<string> = new Set()): boolean => (after.get(from) ?? []).some((one) => one === to || (!seen.has(one) && reaches(one, to, new Set([...seen, one]))))
    return flows.filter(({ name, after: own }) => !own.includes(name) && reaches(name, name)).slice(0, 1).map((flow) => finding("flow", beside(flow.file), "stands after a flow that stands after it: one of them comes first"))
}

/** Everything wrong with flows/ and hooks/, and with the commands the truths of `tree`, read from `knowledge`, name. */
export const judgeFlows = (knowledge: string, tree: TruthTree, flowTree: FlowTree, verbs: readonly AnyVerb[]): TruthFinding[] => {
    const { flows, hooks, faults } = flowTree
    const names = new Set(flows.map((flow) => flow.name))
    return [
        ...faults.map((fault) => finding("flow", beside(fault.file), fault.detail)),
        ...flows.flatMap((flow) => nameFindings(tree, flow, names, contributingParts(join(knowledge, "..")))),
        ...circles(flows),
        ...[...flows, ...hooks].filter(({ lines }) => lines > MAX_LINES).map(({ file, lines }) => finding("flow", beside(file), `has ${String(lines)} lines and may have ${String(MAX_LINES)}: it is more than one job, or it holds what a truth says`)),
        ...commandFindings(knowledge, tree, flowTree, verbs),
    ]
}
