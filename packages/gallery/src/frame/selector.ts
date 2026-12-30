// The selector words a sample's actions use: css, `:has-text()`, `:text-is()`, `:visible`, `text=`, `role=`, `>> nth=`. This file reads the words; runner.ts finds with them.

/** The parts of a selector between a separator that stands outside quotes, brackets and parentheses. */
export function splitTop(text: string, separator: string): string[] {
    const parts: string[] = []
    let depth = 0
    let quote = ""
    let last = 0
    for (let index = 0; index < text.length; index += 1) {
        const letter = text[index] ?? ""
        if (quote !== "") {
            if (letter === quote) quote = ""
        } else if (letter === '"' || letter === "'") quote = letter
        else if (letter === "(" || letter === "[") depth += 1
        else if (letter === ")" || letter === "]") depth -= 1
        else if (depth === 0 && text.startsWith(separator, index)) {
            parts.push(text.slice(last, index))
            last = index + separator.length
            index += separator.length - 1
        }
    }
    parts.push(text.slice(last))
    return parts.map((part) => part.trim())
}

/** A selector without its `>> nth=`, and that number. */
export function withNth(selector: string): { readonly selector: string; readonly nth: number | null } {
    const parts = splitTop(selector, ">>")
    const last = parts.at(-1) ?? ""
    const nth = parts.length > 1 && last.startsWith("nth=") ? Number(last.slice("nth=".length)) : null
    return { selector: (nth === null ? parts : parts.slice(0, -1)).join(" "), nth }
}

export interface Pseudo {
    readonly head: string
    readonly tail: string
    readonly kind: "has-text" | "text-is" | "visible"
    readonly text: string
}

/** The first word css does not know in a selector, with what stands before and after it. */
export function pseudoOf(selector: string): Pseudo | null {
    const found = /:(has-text|text-is)\(\s*(["'])(.*?)\2\s*\)|:visible/u.exec(selector)
    if (found === null) return null
    const head = selector.slice(0, found.index)
    return {
        head: /[\s>+~]$/u.test(head) || head === "" ? `${head}*` : head,
        tail: selector.slice(found.index + found[0].length),
        kind: found[1] === "has-text" || found[1] === "text-is" ? found[1] : "visible",
        text: found[3] ?? "",
    }
}

/** `role=button[name="Save"]` or `[name=/sav/i]`. */
export function roleOf(words: string): { readonly role: string; readonly name: RegExp | string | null } {
    const found = /^(\w+)(?:\[name=(?:\/(.*)\/(\w*)|(["'])(.*)\4)\])?$/u.exec(words)
    const name = found?.[2] !== undefined ? new RegExp(found[2], found[3]) : (found?.[5] ?? null)
    return { role: found?.[1] ?? words, name }
}

export const spaced = (text: string | null | undefined): string => (text ?? "").replaceAll(/\s+/gu, " ").trim()
