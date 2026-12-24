import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { judgeAnatomy } from "./anatomy-gate.js"
import type { Gap, GateVerdict, PlannedRule } from "./anatomy-gate.js"
import { SLICE_SIDES, renderSlice, sliceFile, slotRuleGaps } from "./anatomy-render.js"
import { indexPages } from "../../command/contexts/truth-index.js"
import { readFlowTree } from "../../shared/flow-tree.js"
import { readTruthTree } from "../../shared/truth-tree.js"

/** One generated file and how it compares with the generator. */
interface GeneratedFile {
    readonly file: string
    readonly verdict: "green" | "drift" | "written"
    readonly firstDifference: number | null
}

interface AnatomyData {
    readonly file: string
    readonly mode: "print" | "check" | "write"
    readonly verdict: "green" | "drift" | "gap" | "written" | "printed"
    readonly dangling: readonly string[]
    readonly files: readonly GeneratedFile[]
    /** The completeness gaps that make the dry run red: a slot rule code with no rule, an enforcer of an undeclared kind, a knowledge finding. */
    readonly gaps: readonly Gap[]
    /** The rules judged only by planned enforcers: listed, never red. */
    readonly planned: readonly PlannedRule[]
}

/** The knowledge folder of the harness checkout at `root` (default: the runtime root of the CLI that runs): `<root>/contexts`. */
export const knowledgeDir = (root: string = runtimeRoot()): string => join(root, "contexts")

/**
 * The harness checkout a run works on: the nearest harness checkout at or above `cwd` that holds `contexts/hfs/slots.yaml` (so `--cwd <dir>` and a
 * lane worktree write into themselves, never into the checkout the CLI was built in), else the runtime root of the running CLI. Pure over the disk.
 */
export const harnessRootOf = (cwd: string): string => {
    for (let at = resolve(cwd); ; at = dirname(at)) {
        if (isHarnessCheckout(at) && existsSync(join(at, "contexts", "hfs", "slots.yaml"))) return at
        if (dirname(at) === at) return runtimeRoot()
    }
}

/** The gate's lines: one per red gap, then one naming the rules judged only by planned enforcers. */
const gateNote = (gate: GateVerdict): string => {
    const red = gate.red.map((item) => `${item.code}: ${item.detail}`)
    const planned = gate.planned.length === 0 ? [] : [`planned enforcers only: ${gate.planned.map((rule) => `${rule.id} (${rule.enforcers.join(", ")})`).join("; ")}`]
    const page = red.length === 0 ? [] : ["the page for mending a rule, its check and its message: contexts/update/harness/change-rule.yaml"]
    return [...red, ...page, ...planned].map((line) => `\n${line}`).join("")
}

const lf = (text: string): string => text.replaceAll("\r\n", "\n")

/** The 1-based line where the file and the generator first disagree, or null when they agree. */
const firstDifference = (actual: string, expected: string): number | null => {
    if (actual === expected) return null
    const left = actual.split("\n")
    const right = expected.split("\n")
    const index = left.findIndex((line, at) => line !== right[at])
    return (index < 0 ? left.length : index) + 1
}

/** The files the generator writes, each whole: contexts/index/ and one slice per side. */
const wholeFiles = (knowledge: string): { readonly file: string; readonly text: string }[] => [
    ...indexPages(readTruthTree(knowledge), readFlowTree(join(knowledge, ".."))).map(({ file, text }) => ({ file: join(knowledge, file), text })),
    ...SLICE_SIDES.map((side) => ({ file: join(knowledge, "project", sliceFile(side)), text: renderSlice(knowledge, side) })),
]

/** The pages of contexts/index/ the generator does not write any more: a folder of truths that is gone, renamed or shorter. */
const staleIndex = (knowledge: string, whole: ReturnType<typeof wholeFiles>): string[] => {
    const folder = join(knowledge, "index")
    if (!existsSync(folder)) return []
    const written = new Set(whole.map(({ file }) => file))
    return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).filter((file) => !written.has(file))
}

/** Compares (or, with `write`, rewrites) one whole generated file. */
const settleWhole = (target: { readonly file: string; readonly text: string }, write: boolean): GeneratedFile => {
    if (write) {
        mkdirSync(dirname(target.file), { recursive: true })
        writeFileSync(target.file, target.text)
        return { file: target.file, verdict: "written", firstDifference: null }
    }
    const difference = existsSync(target.file) ? firstDifference(lf(readFileSync(target.file, "utf8")), target.text) : 1
    return { file: target.file, verdict: difference === null ? "green" : "drift", firstDifference: difference }
}

/** The dry run's answer: green when every generated file matches and the knowledge has no gap. */
const checkAnatomy = (file: string, whole: ReturnType<typeof wholeFiles>, stale: readonly string[], dangling: readonly string[], gate: GateVerdict): VerbResult<AnatomyData> => {
    const files = [...whole.map((target) => settleWhole(target, false)), ...stale.map((one): GeneratedFile => ({ file: one, verdict: "drift", firstDifference: 1 }))]
    const drifted = files.filter((item) => item.verdict === "drift")
    const note = gateNote(gate)
    const data = (verdict: AnatomyData["verdict"]): AnatomyData => ({ file, mode: "check", verdict, dangling, files, gaps: gate.red, planned: gate.planned })
    if (drifted.length > 0) {
        const lines = drifted.map((item) => `drift: ${item.file} differs from the generator at line ${String(item.firstDifference)}`)
        return { data: data("drift"), message: `${lines.join("\n")}\nrun \`starci contexts anatomy --execute\`${note}`, exitCode: 1 }
    }
    const matched = `the ${String(files.length)} generated file(s) (the slices, contexts/index/) match the generator`
    if (gate.red.length > 0) return { data: data("gap"), message: `red: ${matched}; ${String(gate.red.length)} completeness gap(s)${note}`, exitCode: 1 }
    return { data: data("green"), message: `green: ${matched}${note}`, exitCode: 0 }
}

/**
 * Rewrites the generated files of the knowledge tree at `knowledge` that differ from the generator (the slices, contexts/index/), deletes the
 * pages of the index that list nothing any more and leaves the others untouched, so a lane's gate commits only real changes: what `--execute`
 * does. Returns the changed files, relative to the harness root with forward slashes.
 */
export const regenerateContexts = (knowledge: string): string[] => {
    const root = join(knowledge, "..")
    const whole = wholeFiles(knowledge)
    const drifted = whole.filter((target) => settleWhole(target, false).verdict !== "green")
    const stale = staleIndex(knowledge, whole)
    for (const target of drifted) settleWhole(target, true)
    for (const file of stale) rmSync(file)
    return [...drifted.map((target) => target.file), ...stale].map((file) => relative(root, file).replaceAll("\\", "/"))
}

/** The gaps of one folder of contexts/, or of flows/ or hooks/, for whoever writes only there; every gap without `only`. */
const gapsOf = (gate: GateVerdict, only: string | undefined): GateVerdict => {
    const folder = only?.replace(/^contexts\//, "").replace(/\/$/, "")
    const mine = (subject: string): boolean => [`contexts/${folder ?? ""}`, folder ?? ""].some((one) => subject === one || subject === `${one}.yaml` || subject.startsWith(`${one}/`))
    return folder === undefined ? gate : { ...gate, red: gate.red.filter((item) => mine(item.subject)) }
}

/**
 * `starci contexts anatomy`: judges contexts/, flows/ and hooks/ (anatomy-gate.ts) and generates contexts/index/ from the truths and the flows (truth-index.ts) and the slices
 * of the anatomy (`project/anatomy-<side>.md`, the app root and one side) from hfs/slots.yaml and rules.yaml. Its dry run (the default) exits
 * 1 when a generated file differs from the generator or the gate finds a gap, and lists the rules judged only by planned enforcers
 * (information, never red); `--execute` rewrites them; `--slice` prints one slice. Runtime only.
 */
export const contextsAnatomyVerb = defineVerb({
    path: ["contexts", "anatomy"],
    runtimeOnly: true,
    summary: "judge contexts/, flows/ and hooks/: each truth asks one question and answers it once, a flow or a hook leads only to folders, commands and flags that are there, every name of a truth leads to one, contexts/index/ and the anatomy slices are as generated (drift or a gap exits 1); --execute writes the generated files, --slice prints one slice",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/contexts-anatomy",
    flags: {
        execute: { kind: "boolean", summary: "write contexts/index/ and the slices (default: a dry run that exits 1 when one differs from the generator or the gate finds a gap)" },
        slice: { kind: "boolean", summary: "print the slice of one side (the app root plus that side), as a task reads it" },
        only: { kind: "string", summary: "judge one folder of contexts/ (code/be/error), or flows, or hooks: its gaps alone, no generated file" },
        side: { kind: "string", summary: "the side of --slice: be or fe" },
    },
    run: (context, flags) => {
        // The harness checkout of the caller's folder (`--cwd`, a lane worktree), never the checkout the CLI itself was built in.
        const knowledge = knowledgeDir(harnessRootOf(context.cwd))
        const file = join(knowledge, "project", "anatomy.md")
        if (!existsSync(join(knowledge, "hfs", "slots.yaml"))) throw new Refusal("CONTEXTS_NOT_FOUND", `no hfs/slots.yaml under ${knowledge}`)
        if (flags.slice) {
            if (flags.execute) throw new Refusal("FLAGS_EXCLUSIVE", "--slice prints one slice; --execute writes every slice")
            if (flags.side === undefined) throw new UsageError("--slice needs --side <be|fe>")
            const text = renderSlice(knowledge, flags.side)
            return Promise.resolve({ data: { file: join(knowledge, "project", sliceFile(flags.side)), mode: "print", verdict: "printed", dangling: [], files: [], gaps: [], planned: [] } satisfies AnatomyData, message: text })
        }
        const dangling = [...slotRuleGaps(knowledge).keys()]
        const gate = gapsOf(judgeAnatomy(knowledge, context.verbs), flags.only)
        if (flags.execute && flags.only !== undefined) throw new Refusal("FLAGS_EXCLUSIVE", "--only judges one folder; the index is written whole")
        if (flags.execute) {
            const files = regenerateContexts(knowledge).map((path): GeneratedFile => ({ file: join(knowledge, "..", path), verdict: "written", firstDifference: null }))
            const wrote = `wrote ${String(files.length)} generated file(s): ${files.map((item) => item.file).join(", ")}`
            return Promise.resolve({
                data: { file, mode: "write", verdict: "written", dangling, files, gaps: gate.red, planned: gate.planned } satisfies AnatomyData,
                message: `${files.length === 0 ? "every generated file already matches the generator" : wrote}${gateNote(gate)}`,
            })
        }
        const whole = flags.only === undefined ? wholeFiles(knowledge) : []
        return Promise.resolve(checkAnatomy(file, whole, flags.only === undefined ? staleIndex(knowledge, whole) : [], dangling, gate))
    },
})
