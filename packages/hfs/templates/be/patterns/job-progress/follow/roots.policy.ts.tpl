/** The roots a follower asked for, from `?roots=a,b` or `?roots=a&roots=b`: each once, none empty. The follow service refuses none and too many. */
export const rootsOf = (value: unknown): ReadonlyArray<string> => {
    const parts = (Array.isArray(value) ? value : [value]).flatMap((part) => (typeof part === "string" ? part.split(",") : []))
    return [...new Set(parts.map((part) => part.trim()).filter((part) => part !== ""))]
}
