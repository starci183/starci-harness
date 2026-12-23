// The key of a static file and its address: plain values, which a server component can read too.

/** A key is a relative path of plain segments: no scheme, no query, no `..`, no empty segment. */
const KEY = /^[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/

/** True when `key` is a well-formed statics key. */
export const isStaticsKey = (key: string): boolean => KEY.test(key) && !key.split("/").some((segment) => segment === "." || segment === "..")

/** The URL of a key under a base URL, or `null` for a malformed key. */
export const staticsUrl = (baseUrl: string, key: string): string | null =>
    isStaticsKey(key) ? `${baseUrl.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}` : null
