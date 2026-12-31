import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join, relative } from "node:path"
import { parse } from "yaml"
import { z } from "zod"

/**
 * The one reader of the Grammar's contract, `packages/grammar/contract/`: the data a gate measures a page with. A file is yaml, its folder is
 * its kind (role/, law/, token/, vendor/) and its name is its id; `thresholds.yaml` beside the folders holds the values the laws read.
 */

/** The folders of the contract, each the kind of its files. */
export const CONTRACT_KINDS = ["role", "law", "token", "vendor"] as const
export type ContractKind = (typeof CONTRACT_KINDS)[number]

/** The role a law names for what every grammar mounts. */
export const ROOT_ROLE = "root"

const words = z.string().trim().min(1)
const wordList = z.array(words).min(1)

/** A row of a table: what each of its cells says, by the cell's name. */
const row = z.record(words, words)

/** The form of every file of the contract. */
const form = z.strictObject({
    ask: words,
    answer: words.optional(),
    rows: z.array(row).min(1).optional(),
    data: z.unknown().optional(),
    why: words.optional(),
    held: wordList.optional(),
})

const override = z.strictObject({ kind: z.enum(["slot", "style", "default", "role"]), target: words, reason: words, rule: words.optional(), status: z.literal("proposed").optional() })
const wrapper = z.strictObject({ file: words, wraps: z.array(words), delegates: z.record(z.string(), wordList).optional(), overrides: z.array(override).min(1).optional() })

/** What code reads of a file, by its kind. */
const DATA = {
    role: z.strictObject({
        title: words,
        renderers: wordList,
        variants: z.record(z.string(), z.strictObject({ chosenBy: words })).optional(),
        states: wordList.optional(),
        grammarMayChange: wordList.optional(),
    }),
    // the measure is the DNA gate's (command/check/dna-rules.ts), which reads its fields
    law: z.strictObject({ role: z.union([words, wordList]), measure: z.record(z.string(), z.unknown()), followUp: words.optional() }),
    token: z.strictObject({ setBy: z.enum(["app", "family", "common"]).optional(), tokens: wordList }),
    vendor: z.strictObject({ component: words.optional(), ships: words.optional(), keep: wordList.optional(), mayChange: wordList.optional(), wrappers: z.array(wrapper).min(1).optional() }),
} as const

/** The kinds code cannot do without: a token or a vendor file may also say something in words. */
const MUST_HAVE_DATA: ReadonlySet<ContractKind> = new Set(["role", "law"])

export type RoleData = z.infer<(typeof DATA)["role"]>
export type LawData = z.infer<(typeof DATA)["law"]>
export type TokenData = z.infer<(typeof DATA)["token"]>
export type VendorData = z.infer<(typeof DATA)["vendor"]>

/** One file of the contract: its kind, its id, its path from the contract folder and what it says. */
export interface ContractEntry {
    readonly kind: ContractKind
    readonly id: string
    readonly file: string
    readonly doc: z.infer<typeof form>
}

/** One fault of a file: where, and what to write instead. */
export interface ContractFault {
    readonly file: string
    readonly detail: string
}

/** The folder of the Grammar's contract in a harness checkout or a packaged CLI at `root`. */
export const contractDir = (root: string): string => join(root, "packages", "grammar", "contract")

/** The families of the Grammar: each has its page `contexts/grammar/<family>.md`; none where `root` has no such folder. */
export const grammarFamilies = (root: string): readonly string[] => {
    const pages = join(root, "contexts", "grammar")
    if (!existsSync(pages)) return []
    return readdirSync(pages)
        .filter((file) => file.endsWith(".md"))
        .map((file) => basename(file, ".md"))
        .sort((left, right) => left.localeCompare(right, "en"))
}

/** The one file of the contract that is no law, role, token group or vendor component. */
const THRESHOLDS = "thresholds.yaml"

const issues = (error: z.ZodError): string => error.issues.map((issue) => `${issue.path.map(String).join(".") || "the file"}: ${issue.message}`).join("; ")

/** What one file says, or why it says nothing. */
const readEntry = (path: string, kind: ContractKind): { readonly doc: ContractEntry["doc"] } | { readonly fault: string } => {
    let raw: unknown
    try {
        raw = parse(readFileSync(path, "utf8"))
    } catch (error: unknown) {
        return { fault: `is not YAML: ${error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error)}` }
    }
    const read = form.safeParse(raw)
    if (!read.success) return { fault: issues(read.error) }
    if (read.data.data === undefined && !MUST_HAVE_DATA.has(kind)) return { doc: read.data }
    const data = DATA[kind].safeParse(read.data.data)
    return data.success ? { doc: read.data } : { fault: `data: ${issues(data.error)}` }
}

/** Reads the Grammar's contract (`contractDir`). A file that is not its form is a fault and is left out. */
export const readContractTree = (contract: string): { readonly entries: readonly ContractEntry[]; readonly faults: readonly ContractFault[] } => {
    const entries: ContractEntry[] = []
    const faults: ContractFault[] = []
    const files = readdirSync(contract, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".yaml"))
        .map((entry) => relative(contract, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
        .sort((left, right) => left.localeCompare(right, "en"))
    for (const file of files) {
        if (file === THRESHOLDS) continue
        const kind = CONTRACT_KINDS.find((one) => file.startsWith(`${one}/`))
        if (kind === undefined) {
            faults.push({ file, detail: `lies in no folder of the contract: it holds ${CONTRACT_KINDS.join("/, ")}/ and ${THRESHOLDS}` })
            continue
        }
        const read = readEntry(join(contract, file), kind)
        if ("fault" in read) faults.push({ file, detail: read.fault })
        else entries.push({ kind, id: basename(file, ".yaml"), file, doc: read.doc })
    }
    return { entries, faults }
}
