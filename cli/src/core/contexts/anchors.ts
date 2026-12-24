import { runtimeRoot } from "../../shared/state/ledger.js"
import { readCorpus } from "./corpus.js"
import type { Chunk, Corpus } from "./corpus.js"

/**
 * The anchor table: which place each id of contexts/ names, and the check over it. `contexts anchor` judges it, `contexts anatomy`
 * writes its links by it. The syntax an anchor is declared with lives in anchors-parse.ts.
 */

/** Every id (anchor or alias) of the corpus and the chunks it names. */
export interface AnchorTable {
    readonly corpus: Corpus
    readonly ids: ReadonlyMap<string, readonly Chunk[]>
}

/** Builds the table of a corpus: each chunk under its anchor and each alias. */
export const anchorTable = (corpus: Corpus): AnchorTable => {
    const ids = new Map<string, Chunk[]>()
    for (const chunk of corpus.chunks) {
        for (const id of [chunk.anchor, ...chunk.aliases]) {
            const named = ids.get(id) ?? []
            if (!named.includes(chunk)) named.push(chunk)
            ids.set(id, named)
        }
    }
    return { corpus, ids }
}

const tables = new Map<string, AnchorTable>()

/** The anchor table of the corpus under `root` (default the harness's runtime root), read once per process. */
export const loadAnchors = (root: string = runtimeRoot()): AnchorTable => {
    const cached = tables.get(root)
    if (cached !== undefined) return cached
    const table = anchorTable(readCorpus(root))
    tables.set(root, table)
    return table
}

/** One id named by more than one chunk. */
export interface DuplicateAnchor {
    readonly code: "ANCHOR_DUPLICATE"
    readonly id: string
    readonly places: readonly string[]
}

/** One link that names nothing: a fragment its file does not have, or a file that is not there. */
export interface DanglingAnchor {
    readonly code: "ANCHOR_DANGLING"
    readonly ref: string
    readonly from: string
    readonly line: number
}

/** The verdict of the anchors check. */
export interface AnchorReport {
    readonly anchors: number
    readonly ids: number
    readonly duplicates: readonly DuplicateAnchor[]
    readonly dangling: readonly DanglingAnchor[]
}

// GitHub resolves a line fragment (`#L12`, `#L12-L20`) in any file.
const LINE_FRAGMENT = /^L\d+(?:-L\d+)?$/

/** True when a link's fragment names something in its target: an anchor or alias of that file, or a slug GitHub renders there. */
const linkResolves = (table: AnchorTable, target: string, fragment: string): boolean => {
    if (LINE_FRAGMENT.test(fragment)) return true
    const qualified = `${target}#${fragment}`
    if (table.corpus.renderedSlugs.has(qualified) || table.ids.has(qualified)) return true
    return (table.ids.get(fragment) ?? []).some((chunk) => chunk.path === target)
}

/**
 * The anchors check: red when an id names more than one chunk (a citation of it would be ambiguous), or when a Markdown link's
 * fragment into a corpus file names nothing there or its file under contexts/ is not there.
 */
export const checkAnchors = (table: AnchorTable): AnchorReport => {
    const duplicates = [...table.ids.entries()]
        .filter(([, chunks]) => chunks.length > 1)
        .map(([id, chunks]) => ({ code: "ANCHOR_DUPLICATE" as const, id, places: chunks.map((chunk) => `${chunk.path}:${String(chunk.line)}`) }))
    const files = new Set(table.corpus.files)
    const links = table.corpus.links
        .filter((link) => files.has(link.target) && !linkResolves(table, link.target, link.fragment))
        .map((link) => ({ code: "ANCHOR_DANGLING" as const, ref: `${link.target}#${link.fragment}`, from: link.from, line: link.line }))
    const gone = table.corpus.missing.map((link) => ({ code: "ANCHOR_DANGLING" as const, ref: link.target, from: link.from, line: link.line }))
    return { anchors: table.corpus.chunks.length, ids: table.ids.size, duplicates, dangling: [...links, ...gone] }
}
