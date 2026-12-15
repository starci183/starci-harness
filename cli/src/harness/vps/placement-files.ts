import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { DECLARATION, readDeclaration, STACK_ROOT } from "@starci/hfs/runtime/scripts/lib/stack-declaration.mjs"
import { parseDocument } from "yaml"
import { Refusal, UsageError } from "../../shared/errors.js"
import { configDir, MACHINE_NAME } from "../machines.js"
import { parseAppPlacement } from "./app-placement.js"
import type { AppPlacement } from "./app-placement.js"
import { parseVpsSpec } from "./spec-v2.js"
import type { VpsSpec } from "./spec-v2.js"

/** Placement inputs are declarations, never a state file, an envelope or a server login. */
const declaration = (path: string): unknown => {
    if (!existsSync(path)) throw new Refusal("PLACEMENT_FILE_MISSING", `no declaration at ${path}`)
    try {
        const stat = lstatSync(path)
        if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Refusal("PLACEMENT_FILE_INVALID", `expected a regular YAML file up to 2 MiB at ${path}`)
        const doc = parseDocument(readFileSync(path, "utf8"), { uniqueKeys: true })
        if (doc.errors.length > 0 || doc.warnings.length > 0) throw new Refusal("PLACEMENT_FILE_INVALID", `invalid YAML at ${path} (check syntax, duplicate keys and tags)`)
        return doc.toJS({ maxAliasCount: 100 }) as unknown
    } catch (error) {
        if (error instanceof Refusal) throw error
        throw new Refusal("PLACEMENT_FILE_INVALID", `could not read YAML at ${path}`)
    }
}

export const placementPath = (id: string, dir = configDir()): string => {
    if (!MACHINE_NAME.test(id)) throw new UsageError("expected a VPS id, not a path")
    return join(dir, "vps", `${id}.yaml`)
}

export const placementIds = (dir = configDir()): string[] => {
    const root = join(dir, "vps")
    if (!existsSync(root)) return []
    return readdirSync(root).filter((name) => name.endsWith(".yaml")).map((name) => {
        const id = name.slice(0, -5)
        placementPath(id, dir)
        return id
    }).sort((a, b) => a.localeCompare(b))
}

export const readPlacement = (id: string, dir = configDir()): VpsSpec => {
    const path = placementPath(id, dir)
    return parseVpsSpec(declaration(path), path)
}

/** A broken local declaration cannot fall through to the older fleet file. */
export const localPlacement = (id: string): VpsSpec | undefined =>
    existsSync(placementPath(id)) ? readPlacement(id) : undefined

export const readAppPlacement = (cwd: string, repo: string): AppPlacement => {
    const path = resolve(cwd, repo, STACK_ROOT, DECLARATION)
    if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) throw new Refusal("PLACEMENT_FILE_MISSING", `expected a regular stack declaration at ${path}`)
    const { doc } = readDeclaration(path)
    if (doc === undefined) throw new Refusal("PLACEMENT_FILE_INVALID", `invalid stack declaration at ${path}`)
    return parseAppPlacement(doc, path)
}
