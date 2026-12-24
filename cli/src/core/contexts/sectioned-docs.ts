import { isPickIndex } from "../../command/contexts/pick-index.js"
import { SLICE_SIDES, sliceFile } from "./anatomy-render.js"

/**
 * One document a seat loads by its section index: `source` relative to the runtime root, its index's place under contexts/,
 * the index's title, what the document owns, and the search scope that ranks its sections.
 */
export interface SectionedDoc {
    readonly source: string
    readonly index: string
    readonly title: string
    readonly owns: string
    readonly scope: string
}

/** The documents too large for a seat's fixed context that it still needs to find its way in: it loads the index and opens a section on demand. */
export const SECTIONED_DOCS: readonly SectionedDoc[] = [
    { source: "contexts/grammars/contract.md", index: "grammars/contract-sections.md", title: "Grammar contract sections", owns: "the reasoning behind each entry of the grammar contract every grammar implements", scope: "grammars" },
]

const REPEATING: ReadonlySet<string> = new Set([...SECTIONED_DOCS.map((doc) => doc.index), ...SLICE_SIDES.map((side) => `project/${sliceFile(side)}`)])

/**
 * Whether a file, relative to contexts/, is generated from another and repeats it: the anatomy slices (which repeat slots.yaml), the section
 * indexes (each repeating its SECTIONED_DOCS source) and the indexes of choices (the pick files). The search corpus lists none of them.
 */
export const isRepeating = (file: string): boolean => REPEATING.has(file) || isPickIndex(file)
