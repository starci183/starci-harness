/** The secrets this program knows, so none reaches the journal, the log or the screen. They live in memory alone. */
export interface KnownSecrets {
    /**
     * From now on this value is masked in every line and refused in every kept value: as it is, line by line, and as JSON, a URL and base64 write the whole of it.
     * Any other form of it is not known (a part, a hash, hex, base64 of a text it stands in), nor is what was written before this call. A value under six
     * characters is left alone: it would mask ordinary words.
     */
    learn(secret: string): void
    /** The text with every known secret masked. */
    mask(text: string): string
    /** True when a text anywhere in the value holds a known secret. */
    holds(value: unknown): boolean
}

const SHORTEST_SECRET = 6

/** What stands in a line where a secret stood. */
const MASK = "[secret]"

const textsOf = (value: unknown): readonly string[] => {
    if (typeof value === "string") return [value]
    if (typeof value !== "object" || value === null) return []
    return Object.entries(value).flatMap(([key, held]) => [key, ...textsOf(held)])
}

/** True when bytes stand anywhere in the value: no secret in them would be seen, and JSON makes a list of numbers of them. */
export const holdsBytes = (value: unknown): boolean => {
    if (typeof value !== "object" || value === null) return false
    return ArrayBuffer.isView(value) || value instanceof ArrayBuffer || Object.values(value).some(holdsBytes)
}

/** The same text as JSON and a URL write it, and as base64 writes the whole of it. */
const formsOf = (text: string): readonly string[] => {
    const bytes = Buffer.from(text, "utf8")
    // through the bytes and back: half a character of a broken text has no form in a URL
    return [text, JSON.stringify(text).slice(1, -1), encodeURIComponent(bytes.toString("utf8")), bytes.toString("base64"), bytes.toString("base64url")]
}

/** An empty list of secrets. */
export const knownSecrets = (): KnownSecrets => {
    const known = new Set<string>()
    return {
        learn: (secret) => {
            // a program prints a key line by line, so each line of one is a secret as well
            for (const part of [secret, ...secret.split(/\r?\n/u)]) {
                const text = part.trim()
                if (text.length >= SHORTEST_SECRET) for (const form of formsOf(text)) known.add(form)
            }
        },
        // the longest first, so a secret inside another leaves nothing of the longer one behind
        mask: (text) => [...known].sort((left, right) => right.length - left.length).reduce((masked, secret) => masked.replaceAll(secret, MASK), text),
        holds: (value) => textsOf(value).some((text) => [...known].some((secret) => text.includes(secret))),
    }
}
