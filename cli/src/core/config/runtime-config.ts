import { AsyncLocalStorage } from "node:async_hooks"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { parse } from "yaml"
import { Refusal } from "../../shared/errors.js"
import { configDir } from "../services/machines.js"

/** A candidate overlay is visible only to its validation call, including nested readers. */
export const candidateConfig = new AsyncLocalStorage<{ readonly name: string; readonly data: Record<string, unknown> }>()

type Settings = Record<string, unknown>
const object = (value: unknown): value is Settings => typeof value === "object" && value !== null && !Array.isArray(value)

const read = (file: string): Settings => {
    const value: unknown = parse(readFileSync(file, "utf8"))
    if (!object(value)) throw new Refusal("OPS_INVALID", `${file} must contain a mapping`)
    return value
}

const overlay = (defaults: Settings, local: Settings): Settings => {
    const result = { ...defaults }
    for (const [name, value] of Object.entries(local)) {
        if (["__proto__", "prototype", "constructor"].includes(name)) throw new Refusal("OPS_INVALID", `invalid config key ${name}`)
        const base = defaults[name]
        result[name] = object(base) && object(value) ? overlay(base, value) : value
    }
    return result
}

/** Local data is private. Only the shipped defaults are read from the checkout or npm package. */
export const runtimeConfig = (ops: string, name: string, local?: string): Settings => {
    const template = join(dirname(ops), ".config.example", name)
    const defaults = read(template)
    const candidate = candidateConfig.getStore()
    if (candidate?.name === name) return overlay(defaults, candidate.data)
    let folder = local
    if (folder === undefined) {
        try { folder = configDir() } catch (error) {
            if (error instanceof Refusal && error.code === "HOST_STATE_NOT_FOUND") return defaults
            throw error
        }
    }
    const file = join(folder, name)
    if (!existsSync(file)) return defaults
    try {
        return overlay(defaults, read(file))
    } catch (error) {
        throw new Refusal("OPS_INVALID", `${file}: ${String(error)}`)
    }
}
