/**
 * The law against text that reads other than it compiles (Sonar text:S6389, "Trojan Source").
 *
 * `no-bidirectional-character` refuses a raw embedding, override, isolate or pop control character anywhere in a file, specs included: it reorders the
 * line a reviewer sees against the line the compiler reads. The escape of the character inside a string, a template or a regular expression passes.
 */
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** U+202A to U+202E and U+2066 to U+2069. */
const BIDI_CONTROLS = /[\u202a-\u202e\u2066-\u2069]/gu

/** No raw bidirectional control character. */
export const noBidirectionalCharacter: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "No raw bidirectional control character." },
        schema: [],
        messages: {
            raw: "A bidirectional control character ({{code}}) reorders how this line reads. Write the escape `\\u{{hex}}` inside a string, template or regular expression, or delete the character anywhere else.",
        },
    },
    create(context) {
        return {
            Program() {
                for (const found of context.sourceCode.text.matchAll(BIDI_CONTROLS)) {
                    const hex = (found[0].codePointAt(0) ?? 0).toString(16).toUpperCase()
                    const start = context.sourceCode.getLocFromIndex(found.index)
                    context.report({ loc: { start, end: start }, messageId: "raw", data: { code: `U+${hex}`, hex } })
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "no-bidirectional-character": noBidirectionalCharacter,
} satisfies Rules

/** A hidden character is a defect. */
export const recommended: Recommended = {
    "starci-be/no-bidirectional-character": "error",
}
