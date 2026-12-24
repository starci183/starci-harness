import { AsyncLocalStorage } from "node:async_hooks"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { Refusal } from "../../shared/errors.js"
import { resourceDefaults } from "./defaults.js"
import { exampleFile } from "./infra.js"
import { configDir } from "../services/machines.js"
import { readHostSettings } from "./host-settings.js"
import type { HostSettings } from "./host-settings.js"
import { parseHeavyRules } from "../../shared/heavy/rules.js"
import type { HeavyRules } from "../../shared/heavy/rules.js"

/** A candidate overlay is visible only to its validation call, including nested readers. */
export const candidateConfig = new AsyncLocalStorage<{ readonly name: string; readonly data: Record<string, unknown> }>()

type Settings = Record<string, unknown>
const object = (value: unknown): value is Settings => typeof value === "object" && value !== null && !Array.isArray(value)

const read = (file: string): Settings => {
    const value: unknown = parse(readFileSync(file, "utf8"))
    if (!object(value)) throw new Refusal("INFRA_INVALID", `${file} must contain a mapping`)
    return value
}

const overlay = (defaults: Settings, local: Settings): Settings => {
    const result = { ...defaults }
    for (const [name, value] of Object.entries(local)) {
        if (["__proto__", "prototype", "constructor"].includes(name)) throw new Refusal("INFRA_INVALID", `invalid config key ${name}`)
        const base = defaults[name]
        result[name] = object(base) && object(value) ? overlay(base, value) : value
    }
    return result
}

/** Read one optional override. No checkout templates or private files are required. */
export const runtimeConfig = (name: string, local?: string): Settings => {
    // telegram.yaml has its defaults in its tracked example; the resource files have theirs in defaults.ts, which their examples repeat.
    const fromExample = name === "telegram.yaml"
    if (!fromExample && !Object.hasOwn(resourceDefaults, name)) throw new Refusal("CONFIG_KEY_UNKNOWN", name)
    const defaults: Settings = fromExample ? read(exampleFile(name)) : structuredClone(resourceDefaults[name as keyof typeof resourceDefaults])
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
        throw new Refusal("INFRA_INVALID", `${file}: ${String(error)}`)
    }
}

/**
 * The rules of heavy work as they stand now: `.config/heavy.yaml` over the shipped defaults, with the disk marks of settings.yaml `host`, the one machine-level
 * place every CLI copy reads, over both. Read fresh at each call, so what the owner changes reaches a command already in the queue.
 */
export const readHeavyRules = (settings: () => Pick<HostSettings, "diskFloorMb" | "diskWarnMb" | "source"> = readHostSettings): HeavyRules => {
    const rules = parseHeavyRules(runtimeConfig("heavy.yaml"))
    const { diskFloorMb, diskWarnMb, source } = settings()
    return { ...rules, diskWarnMb: diskWarnMb ?? rules.diskWarnMb, ...(diskFloorMb === undefined ? {} : { diskFloorMb, diskFloorSource: `host.diskFloorMb (${source})` }) }
}
