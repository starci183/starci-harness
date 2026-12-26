/** The longest text that is read; what stands behind it is dropped unread. */
const READ_AT_MOST = 4000

/** The longest text that leaves. */
const KEEP_AT_MOST = 1000

/** Invisible characters somebody could split an address with. */
const INVISIBLE = /[\u200b-\u200f\u2060\ufeff]/gu

/**
 * What is taken out of a text, in this order: a rule may rely on what the ones before it removed. Every quantifier that could look for its end
 * from each position is bounded, so a text made to be slow is not.
 */
const RULES: readonly (readonly [pattern: RegExp, put: string])[] = [
    // Quotes of what somebody sent: the parser of JSON and Postgres repeat it word for word.
    [/(Unexpected (?:token|non-whitespace|end)[^,]{0,60}),[^]*?is not valid JSON/gu, "$1, [value] is not valid JSON"],
    [/\)=\([^)]*(?:\)|$)/gu, ")=([value])"],
    [/(Failing row contains )[^]*$/gu, "$1[value]"],
    // The query of an address goes whole, to the next space, and before the credentials: the mark a credential leaves would end the match and
    // keep what stands behind it. A value in quotes right behind a `=` belongs to it.
    [/\?[^\s"'<>=]{1,200}=(?:(?<==)(?:"[^"]*"?|'[^']*'?)|[^\s"'<>]|'(?=[\w%&=]))*/gu, "?[query]"],
    // Credentials.
    [/\b([a-z][a-z0-9+.-]{1,20}:\/\/)[^\s/@]{1,300}@/giu, "$1[secret]@"],
    [/\beyJ[\w-]{5,}\.[\w-]+(?:\.[\w-]*)?/gu, "[secret]"],
    [/\bbearer\s+[\w.~+/=-]{4,}/giu, "Bearer [secret]"],
    [/\b(basic|digest|negotiate)\s+[\w.~+/=-]{16,}/giu, "$1 [secret]"],
    [/\b(?:(?:sk|pk|rk|whsec)[-_][\w-]{8,}|gh[pousr]_\w{16,}|github_pat_\w{16,}|glpat-[\w-]{10,}|xox[a-z]-[\w-]{10,}|AKIA[A-Z0-9]{12,}|AIza[\w-]{20,}|npm_\w{20,}|SG\.[\w.-]{20,})/gu, "[secret]"],
    [
        /(["']?)\b([\w-]{0,40}(?:password|passwd|passphrase|pwd|secret|token|api[-_]?key|authorization|cookie|session|credential|private[-_]?key|otp)[\w-]{0,20})\1\s*[:=]\s*(?:"(?:[^"\\]|\\.)*(?:"|$)|'(?:[^'\\]|\\.)*(?:'|$)|[^\s,;&})\]]+)/giu,
        "$2=[secret]",
    ],
    // A value in quotes behind a colon: `invalid input syntax for type uuid: "..."`, and each text of an object written as JSON.
    [/:(\s*)"(?:[^"\\]|\\.)*(?:"|$)/gu, ":$1\"[value]\""],
    [/:(\s*)'(?:[^'\\]|\\.)*(?:'|$)/gu, ":$1'[value]'"],
    // People.
    [/[^\s@<>"'`(),:;=[\]{}|\\/]{1,64}(?:@|%40)(?:[\p{L}\p{N}-]{1,63}\.){1,8}\p{L}{2,63}/giu, "[email]"],
    [/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/giu, "[id]"],
    [/\b[0-9a-f]{24,}\b/giu, "[id]"],
    [/\b(?=[A-Za-z+/=-]{0,200}\d)[A-Za-z0-9+/=-]{40,}/gu, "[secret]"],
    [/\b(?:\d{1,3}\.){3}\d{1,3}\b/gu, "[ip]"],
    [/(?<![\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?::(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})(?![\w:])/giu, "[ip]"],
    // A phone number, an account, a card, a citizen's number: eight digits or more, however they are grouped.
    [/\+?\d(?:[ ().-]{0,2}\d){7,}/gu, "[number]"],
]

/**
 * A text without what names a person or opens a door: credentials, tokens, e-mail addresses, phone and other long numbers, network addresses,
 * query strings and values somebody sent that an error repeats in quotes. A name written into a sentence without quotes cannot be told from the
 * sentence, so an error text is no place for one.
 */
export const scrubText = (text: string, keep: number = KEEP_AT_MOST): string => {
    let clean = text.slice(0, READ_AT_MOST).normalize("NFKC").replace(INVISIBLE, "")
    for (const [pattern, put] of RULES) clean = clean.replace(pattern, put)
    return clean.length > keep ? `${clean.slice(0, keep)}...` : clean
}

const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,64}$/u

/** Eight digits or more and nothing else but dashes: a phone number would pass for an id. */
const NUMBER_ONLY = /^[\d_-]{8,}$/u

/** The internal id of an account, or nothing when the value could be anything else of a person. */
export const accountIdOf = (value: unknown): string | undefined =>
    typeof value === "string" && ACCOUNT_ID.test(value) && !NUMBER_ONLY.test(value) ? value : undefined

const TRACE_WORD = /^[A-Za-z0-9_.:-]{1,128}$/u

/** An id a request brought along. A stranger chooses it, so it leaves only when it can hold no address and no number of a person. */
export const correlationIdOf = (value: unknown): string | undefined => {
    if (typeof value !== "string" || !TRACE_WORD.test(value) || NUMBER_ONLY.test(value)) return undefined
    return value
}

const NAME = /^[A-Za-z0-9_$./:[\]{}()*#-]{1,200}$/u

/** A name of the code (a route template, a job, an event); anything else is `other`. */
export const nameOf = (value: string): string => (NAME.test(value) ? value : "other")
