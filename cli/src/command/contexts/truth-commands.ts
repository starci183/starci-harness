import type { Truth, TruthTree } from "../../shared/truth-tree.js"
import { spellingOf } from "../../shared/verb.js"
import type { AnyVerb } from "../../shared/verb.js"
import type { TruthFinding } from "./truth-gate.js"

/**
 * Holds the truths and the commands of this build together: a truth says when to call a command, its `--help` what it takes. So a truth
 * names no command or flag that is not there, and a command that changes something is named by one.
 */

/** A call of the CLI in a text, up to the backtick that closes it. */
const CALL = /`starci ([^`]+)`/g
/** The flags every command takes. */
const COMMON_FLAGS: ReadonlySet<string> = new Set(["json", "cwd", "help"])
/** What stands for a name the caller fills in. */
const PLACEHOLDER = /^[<[]/

interface Call {
    readonly file: string
    readonly said: string
    readonly words: readonly string[]
}

const callsOf = ({ file, doc }: Truth): Call[] => [...JSON.stringify(doc).matchAll(CALL)].map((match) => ({ file, said: `starci ${match[1] ?? ""}`, words: (match[1] ?? "").split(/\s+/) }))

/** The commands a call names: `lane into`, `host config set`, each of `vps up|down`; a group alone (`npm`) names none and is there when a command is of it. */
const namedBy = ({ words }: Call, verbs: ReadonlyMap<string, AnyVerb>): { readonly found: readonly AnyVerb[]; readonly lost: boolean } => {
    const [first = "", second = "", third = ""] = words
    const alone = verbs.get(first)
    if (PLACEHOLDER.test(first)) return { found: [], lost: false }
    if (second === "" || second.startsWith("-") || PLACEHOLDER.test(second)) {
        return { found: alone === undefined ? [] : [alone], lost: alone === undefined && ![...verbs.keys()].some((name) => name.startsWith(`${first} `)) }
    }
    const three = verbs.get(`${first} ${second} ${third}`)
    if (three !== undefined) return { found: [three], lost: false }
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

/** What is wrong between the truths and `verbs`, the registry of this build. */
export const commandFindings = (tree: TruthTree, verbs: readonly AnyVerb[]): TruthFinding[] => {
    if (verbs.length === 0) return []
    const known = new Map(verbs.map((verb) => [spellingOf(verb), verb]))
    const named = new Set<string>()
    const unknown = tree.truths.flatMap(callsOf).flatMap((call): TruthFinding[] => {
        const { found, lost } = namedBy(call, known)
        for (const verb of found) named.add(spellingOf(verb))
        if (lost) return [{ kind: "command-unknown", file: call.file, detail: `calls \`${call.said}\`, and no command has that name: \`starci explain\` lists them` }]
        return found
            .filter((verb) => verb.forward !== true)
            .flatMap((verb) => flagsOf(call).filter((flag) => !COMMON_FLAGS.has(flag) && !(flag in verb.flags)).map((flag) => ({ kind: "command-unknown" as const, file: call.file, detail: `calls \`${call.said}\`, and \`starci ${spellingOf(verb)}\` has no --${flag}` })))
    })
    const unnamed = verbs.filter((verb) => verb.effect !== "read" && !named.has(spellingOf(verb))).map((verb): TruthFinding => ({ kind: "command-unnamed", file: "", detail: `\`starci ${spellingOf(verb)}\` changes something (${verb.effect}) and no truth says when to call it: name it in the steps of its job` }))
    return [...unknown, ...unnamed]
}
