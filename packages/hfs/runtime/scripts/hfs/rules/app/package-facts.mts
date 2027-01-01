// package-facts.mts - which packages the source files of a side or of the root take, by file.
import path from "node:path"
import { fileURLToPath } from "node:url"
import { isProductionFile } from "../../architecture/typescript.mjs"
import { loadTypescript } from "../../../lib/package-at.mjs"
import type { Use } from "../../tree/package-uses.mjs"
import { currentReading, SourceReading } from "../../tree/source-reading.mjs"
import { readText } from "../read.mjs"

export const applicationSource = (name: string) => /\.[cm]?[jt]sx?$/iu.test(name) &&
    !/(?:^|\/)(?:__tests__|__mocks__|tests?|node_modules|__generated__|dist|coverage|\.next)\//u.test(name)

export function collectPackageFacts(root: string, files: string[]) {
    const rows = new Map<string, { uses: readonly Use[] }>()
    const ts = loadTypescript(root, path.dirname(fileURLToPath(import.meta.url)))
    if (!ts) throw new Error("HFS needs TypeScript to inspect package imports")
    const reading = currentReading() ?? new SourceReading()
    for (const name of files) {
        const file = path.resolve(root, name)
        if (applicationSource(name) && isProductionFile(root, file) && readText(root, name) !== null) rows.set(name, { uses: reading.usesOf(ts, file) })
    }
    return rows
}
