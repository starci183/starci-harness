import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { describe, it } from "node:test"

const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)"([^"]+)"/gu
const COMMENT = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gmu

/** Every package a file brings along, through all files of ours it leads to; what is imported as a type alone is gone after the build. */
const packagesOf = async (entry: URL, seen = new Set<string>()): Promise<ReadonlySet<string>> => {
    const packages = new Set<string>()
    if (seen.has(entry.href)) return packages
    seen.add(entry.href)
    const code = (await readFile(entry, "utf8")).replace(COMMENT, "").replace(/(?:import|export) type [^"]*"[^"]+"/gu, "")
    for (const [, name = ""] of code.matchAll(IMPORT)) {
        if (!name.startsWith(".")) packages.add(name)
        else for (const inner of await packagesOf(new URL(name, entry), seen)) packages.add(inner)
    }
    return packages
}

describe("what a web app gets", () => {
    it("is no Nest and nothing of Node in a page", async () => {
        const packages = await packagesOf(new URL("index.ts", import.meta.url))
        assert.deepEqual([...packages].sort(), ["@sentry/browser", "@sentry/core", "web-vitals/onCLS.js", "web-vitals/onINP.js", "web-vitals/onLCP.js"])
    })

    it("is no Nest on the server of Next", async () => {
        const packages = await packagesOf(new URL("../next/index.ts", import.meta.url))
        assert.ok(packages.has("@sentry/core"))
        assert.deepEqual([...packages].filter((name) => name.startsWith("@nestjs") || name.startsWith("node:")), [])
    })
})
