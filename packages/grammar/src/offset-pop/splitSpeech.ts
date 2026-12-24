/**
 * The written rule for what a bubble holds (contexts/grammar/offset-pop/pick/talk/speech.choose.form.yaml, `speech.choose.form`): content with a code block, a list, a table,
 * a heading, two paragraphs or more, or over 160 characters leaves the bubble; its first sentence stays in it and the rest is `Narration`.
 */

/** The longest content a bubble holds whole. */
export const SPEECH_BUBBLE_MAX_LENGTH = 160

export type SpeechParts =
    /** It fits: the whole content is the bubble. */
    | { readonly kind: "bubble"; readonly text: string }
    /** `lead` is the bubble (absent when the content opens with a block or one long sentence), `rest` is the `Narration`. Both are the source's Markdown. */
    | { readonly kind: "narration"; readonly lead?: string; readonly rest: string }

const BLOCK_LINE = /^(?: {0,3}(?:```|~~~|#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s)| {4,}\S|\t\S)/
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/
/** A sentence ends at `.`, `!`, `?` or `…` followed by a space or the end; "v.v." does not end one. */
const SENTENCE_END = /(?<!v\.v)[.!?…]+["'”’)*_`]*(?=\s|$)/

const isBlockAt = (lines: readonly string[], index: number): boolean => {
    const line = lines[index] ?? ""
    return BLOCK_LINE.test(line) || (line.includes("|") && TABLE_RULE.test(lines[index + 1] ?? "") && (lines[index + 1] ?? "").includes("|"))
}

/** Decides bubble or narration from a message's Markdown source. */
export const splitSpeech = (content: string): SpeechParts => {
    const source = content.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "")
    const lines = source.split("\n")
    const hasBlock = lines.some((_, index) => isBlockAt(lines, index))
    const hasParagraphs = /\n[ \t]*\n/.test(source)
    if (!hasBlock && !hasParagraphs && source.length <= SPEECH_BUBBLE_MAX_LENGTH) return { kind: "bubble", text: source }
    const paragraph: string[] = []
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? ""
        if (line.trim() === "" || isBlockAt(lines, index)) break
        paragraph.push(line)
    }
    const opening = paragraph.join("\n")
    const end = SENTENCE_END.exec(opening)
    const lead = (end === null ? opening : opening.slice(0, end.index + end[0].length)).trim()
    if (lead === "" || lead.length > SPEECH_BUBBLE_MAX_LENGTH) return { kind: "narration", rest: source }
    const rest = source.slice(source.indexOf(lead) + lead.length).replace(/^[ \t]*\n+|^[ \t]+/, "")
    return rest === "" ? { kind: "bubble", text: lead } : { kind: "narration", lead, rest }
}
