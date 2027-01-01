// Which addresses of an app its proxy (`proxy.ts`, or `middleware.ts`) leaves alone: the proxy is what puts the locale before an address, and its `matcher` leaves out the files.
import fs from "node:fs"

const STRING = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|` + "`[^`]*`"
const COMMENT = String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/`
const MATCHER = new RegExp(String.raw`\bmatcher\s*:\s*\[?((?:${STRING}|${COMMENT}|\s|,)+)`, "gu")

/** The patterns a proxy's `config.matcher` writes as plain strings; Next itself reads them without running the file. */
export function matchersOf(source: string): string[] {
    return [...source.matchAll(MATCHER)].flatMap((found) =>
        [...(found[1] ?? "").matchAll(new RegExp(`${COMMENT}|(${STRING})`, "gu"))].flatMap((one) => (one[1] === undefined ? [] : [one[1].slice(1, -1).replaceAll(/\\(.)/gu, "$1")])),
    )
}

/** `/:name`, `/:name*`, `/:name(\\d+)` of a matcher as a regular expression over the path. */
function covers(matcher: string, pathname: string): boolean {
    const pattern = matcher.replaceAll(/\/:\w+(\([^)]*\))?([*+?]?)/gu, (_all, own: string | undefined, times: string) => `(?:/${own ?? "[^/]+"})${times}`)
    try {
        return new RegExp(`^${pattern}/?$`, "u").test(pathname)
    } catch {
        return true
    }
}

/** Whether an address that names a file passes by the app's proxy. Without a matcher that can be read, no address does. */
export function leavesAlone(app: string, pathname: string): boolean {
    if (!/\.[^./]+$/u.test(pathname)) return false
    const file = ["src/proxy.ts", "src/middleware.ts", "proxy.ts", "middleware.ts", "src/proxy.js", "src/middleware.js", "proxy.js", "middleware.js"].map((name) => `${app}/${name}`).find((one) => fs.existsSync(one))
    const matchers = file === undefined ? [] : matchersOf(fs.readFileSync(file, "utf8"))
    return matchers.length > 0 && !matchers.some((matcher) => covers(matcher, pathname))
}
