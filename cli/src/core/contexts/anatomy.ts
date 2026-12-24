import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { judgeAnatomy } from "./anatomy-gate.js"
import type { Gap, GateVerdict, PlannedRule } from "./anatomy-gate.js"
import { BEGIN_PREFIX, END_MARKER, SLICE_SIDES, renderAnatomy, renderSlice, sliceFile, spliceAnatomy } from "./anatomy-render.js"
import { INDEX_FILE, renderIndex } from "./index-render.js"
import { pickIndexes } from "../../command/contexts/pick-index.js"
import { SECTIONED_DOCS } from "./sectioned-docs.js"
import { renderSections } from "./sections-render.js"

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
    readonly firstDifference: number | null
    readonly files: readonly GeneratedFile[]
    /** The completeness gaps that make the dry run red: a slot rule code with no rule, an enforcer of an undeclared kind, a knowledge finding. */
    readonly gaps: readonly Gap[]
    /** The rules judged only by planned enforcers: listed, never red. */
    readonly planned: readonly PlannedRule[]
}

/** The knowledge folder of the harness checkout at `root` (default: the runtime root of the CLI that runs): `<root>/contexts`. */
export const knowledgeDir = (root: string = runtimeRoot()): string => join(root, "contexts")

/**
 * The harness checkout a run works on: the nearest folder at or above `cwd` that holds `contexts/hfs/slots.yaml` and `ops/checks.yaml` (so `--cwd <dir>` and a
 * lane worktree write into themselves, never into the checkout the CLI was built in), else the runtime root of the running CLI. Pure over the disk.
 */
export const harnessRootOf = (cwd: string): string => {
    for (let at = resolve(cwd); ; at = dirname(at)) {
        if (existsSync(join(at, "contexts", "hfs", "slots.yaml")) && existsSync(join(at, "ops", "checks.yaml"))) return at
        if (dirname(at) === at) return runtimeRoot()
    }
}

/** The gate's lines: one per red gap, then one naming the rules judged only by planned enforcers. */
const gateNote = (gate: GateVerdict): string => {
    const red = gate.red.map((item) => `${item.code}: ${item.detail}`)
    const planned = gate.planned.length === 0 ? [] : [`planned enforcers only: ${gate.planned.map((rule) => `${rule.id} (${rule.enforcers.join(", ")})`).join("; ")}`]
    return [...red, ...planned].map((line) => `\n${line}`).join("")
}

const lf = (text: string): string => text.replaceAll("\r\n", "\n")

const generatedOf = (text: string): string => {
    const begin = text.indexOf(BEGIN_PREFIX)
    const end = text.indexOf(END_MARKER)
    return begin < 0 || end < begin ? "" : text.slice(begin, end + END_MARKER.length)
}

/** The 1-based line where the file and the generator first disagree, or null when they agree. */
const firstDifference = (actual: string, expected: string): number | null => {
    if (actual === expected) return null
    const left = actual.split("\n")
    const right = expected.split("\n")
    const index = left.findIndex((line, at) => line !== right[at])
    return (index < 0 ? left.length : index) + 1
}

/** The whole-file outputs of the generator besides anatomy.md: one slice per side, the contexts index, the index of choices of each Grammar family, and the section index of each SECTIONED_DOCS source the tree holds. */
const wholeFiles = (knowledge: string): { readonly file: string; readonly text: string }[] => {
    return [
        ...SLICE_SIDES.map((side) => ({ file: join(knowledge, "project", sliceFile(side)), text: renderSlice(knowledge, side) })),
        { file: join(knowledge, INDEX_FILE), text: renderIndex(knowledge) },
        ...pickIndexes(knowledge).map(({ file, text }) => ({ file: join(knowledge, file), text })),
        ...SECTIONED_DOCS.flatMap((doc) => {
            const text = renderSections(knowledge, doc)
            return text === undefined ? [] : [{ file: join(knowledge, doc.index), text }]
        }),
    ]
}

/** Compares (or, with `write`, rewrites) one whole generated file. */
const settleWhole = (target: { readonly file: string; readonly text: string }, write: boolean): GeneratedFile => {
    if (write) {
        writeFileSync(target.file, target.text)
        return { file: target.file, verdict: "written", firstDifference: null }
    }
    const difference = existsSync(target.file) ? firstDifference(lf(readFileSync(target.file, "utf8")), target.text) : 1
    return { file: target.file, verdict: difference === null ? "green" : "drift", firstDifference: difference }
}

/** The dry run's answer: green when anatomy.md's block (first differing at `difference`) and every whole generated file match. */
const checkAnatomy = (file: string, difference: number | null, whole: ReturnType<typeof wholeFiles>, dangling: readonly string[], gate: GateVerdict): VerbResult<AnatomyData> => {
    const files = whole.map((target) => settleWhole(target, false))
    const drifted = files.filter((item) => item.verdict === "drift")
    const note = gateNote(gate)
    const data = (verdict: AnatomyData["verdict"]): AnatomyData => ({ file, mode: "check", verdict, dangling, firstDifference: difference, files, gaps: gate.red, planned: gate.planned })
    if (difference !== null || drifted.length > 0) {
        const lines = [
            ...(difference === null ? [] : [`drift: ${file} differs from the generator at line ${String(difference)} of the generated block`]),
            ...drifted.map((item) => `drift: ${item.file} differs from the generator at line ${String(item.firstDifference)}`),
        ]
        return { data: data("drift"), message: `${lines.join("\n")}\nrun \`starci contexts anatomy --execute\`${note}`, exitCode: 1 }
    }
    const matched = `${file} and its ${String(files.length)} generated file(s) (slices, the contexts index, the indexes of choices, the section indexes) match the generator`
    if (gate.red.length > 0) return { data: data("gap"), message: `red: ${matched}; ${String(gate.red.length)} completeness gap(s)${note}`, exitCode: 1 }
    return { data: data("green"), message: `green: ${matched}${note}`, exitCode: 0 }
}

/**
 * Rewrites the generated files of the knowledge tree at `knowledge` that differ from the generator (anatomy.md's block, the slices, the contexts index, the
 * indexes of choices, the section indexes) and leaves the others untouched, so a lane's gate commits only real changes. Returns the changed files, relative to the harness root
 * with forward slashes. anatomy.md is written first: the contexts index records its size.
 */
export const regenerateContexts = (knowledge: string): string[] => {
    const root = join(knowledge, "..")
    const file = join(knowledge, "project", "anatomy.md")
    const changed: string[] = []
    const mark = (path: string): void => {
        changed.push(relative(root, path).replaceAll("\\", "/"))
    }
    const text = lf(readFileSync(file, "utf8"))
    const { block } = renderAnatomy(knowledge)
    if (firstDifference(generatedOf(text), block) !== null) {
        writeFileSync(file, spliceAnatomy(text, block, file))
        mark(file)
    }
    for (const target of wholeFiles(knowledge)) {
        if (settleWhole(target, false).verdict === "green") continue
        settleWhole(target, true)
        mark(target.file)
    }
    return changed
}

/**
 * `starci contexts anatomy`: renders contexts/project/anatomy.md's generated block from hfs/slots.yaml, rules.yaml and the
 * pattern front matter, its slices (`anatomy-<side>.md`, the app root and one side, which op files read instead of
 * the whole anatomy), the contexts index (`project/index.md`, every file of the tree, which a Kernel opens instead of the
 * whole tree), the index of choices of each Grammar family (`grammars/<family>/pick.md`, pick-index.ts) and the section indexes of
 * SECTIONED_DOCS (index-render.ts: each large document a seat loads by its index). Its
 * dry run (the default) exits 1 when any of them differs from the generator, or when a slot names a rule code no rule carries
 * or a rule names an enforcer of an undeclared kind (anatomy-gate.ts), and lists the rules judged only by planned enforcers (information, never red); `--execute` rewrites them; `--slice` prints one slice. Runtime only.
 */
export const contextsAnatomyVerb = defineVerb({
    path: ["contexts", "anatomy"],
    runtimeOnly: true,
    summary: "judge the project anatomy (slot tree per side) rendered from hfs/slots.yaml, its per-side slices, the contexts index, the index of choices of each Grammar family and the section indexes against the files (drift exits 1); --execute regenerates them, --slice prints one slice",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/contexts-anatomy",
    flags: {
        execute: { kind: "boolean", summary: "rewrite anatomy.md's generated block, the slices, the contexts index, the indexes of choices and the section indexes (default: a dry run that exits 1 when one differs from the generator, or a slot rule code or a rule leaves a gap)" },
        slice: { kind: "boolean", summary: "print the slice of one side (the app root plus that side), as a task reads it" },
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
            return Promise.resolve({ data: { file: join(knowledge, "project", sliceFile(flags.side)), mode: "print", verdict: "printed", dangling: [], firstDifference: null, files: [], gaps: [], planned: [] } satisfies AnatomyData, message: text })
        }
        const { block, dangling } = renderAnatomy(knowledge)
        const gate = judgeAnatomy(knowledge)
        const note = gateNote(gate)
        const judged = { gaps: gate.red, planned: gate.planned }
        if (!existsSync(file)) throw new Refusal("ANATOMY_NOT_FOUND", `${file} does not exist`)
        const text = lf(readFileSync(file, "utf8"))
        if (flags.execute) {
            // The contexts index records anatomy.md's size, so the whole files render after anatomy.md is written: one run settles.
            writeFileSync(file, spliceAnatomy(text, block, file))
            const files = wholeFiles(knowledge).map((target) => settleWhole(target, true))
            return Promise.resolve({
                data: { file, mode: "write", verdict: "written", dangling, firstDifference: null, files, ...judged } satisfies AnatomyData,
                message: `wrote ${file} and ${String(files.length)} generated file(s): ${files.map((item) => item.file).join(", ")}${note}`,
            })
        }
        spliceAnatomy(text, block, file)
        return Promise.resolve(checkAnatomy(file, firstDifference(generatedOf(text), block), wholeFiles(knowledge), dangling, gate))
    },
})
