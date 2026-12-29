import { parseYaml } from "../../../engine/yaml.mjs"
import { found, readText } from "./read.mjs"
import type { Finding } from "./rule-types.mjs"

const groupPath = /^src\/tests\/(integration|e2e|contract)\/[^/]+\/(?:index\.yaml|[^/]+\.\1-spec\.ts)$/u
const folder = (name: string): string => name.slice(0, name.lastIndexOf("/") + 1)
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value)
const fields = (value: unknown, keys: string[]): value is Record<string, unknown> =>
    object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
const text = (value: unknown): boolean => typeof value === "string" && value.trim().length > 0
const strings = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every(text)

function problem(source: string, specs: Set<string>): string | undefined {
    let doc: unknown
    try {
        doc = parseYaml(source)
    } catch {
        return "write valid YAML with unique keys"
    }
    if (!fields(doc, ["version", "purpose", "specs"]) || doc.version !== 1 || !text(doc.purpose) || !object(doc.specs)) {
        return "use version 1, a nonempty purpose and a specs map"
    }
    for (const name of specs) if (!Object.hasOwn(doc.specs, name)) return "add the missing spec " + name
    for (const [name, entry] of Object.entries(doc.specs)) {
        if (!specs.has(name)) return "remove the entry for a missing or foreign spec " + name
        if (!fields(entry, ["rerunWhen", "scenarios", "addWhen"]) || !strings(entry.rerunWhen) || !strings(entry.addWhen)) {
            return name + " needs nonempty lists of text for rerunWhen and addWhen and its scenarios"
        }
        if (!Array.isArray(entry.scenarios) || !entry.scenarios.length ||
            !entry.scenarios.every((item: unknown) => fields(item, ["when", "expect"]) && text(item.when) && text(item.expect))) {
            return name + " needs a nonempty scenarios list with when and expect text in each entry"
        }
    }
    return undefined
}

/** Compare each selected group with its tracked siblings, reading only its index. */
export function scenarioFindings(repoRoot: string, files: string[], selected?: string[], note?: (file: string) => void): Finding[] {
    const scope = selected && new Set(selected.filter(file => groupPath.test(file)).map(folder))
    if (scope?.size === 0) return []
    const groups = new Map<string, Set<string>>()
    for (const file of files) {
        if (!groupPath.test(file)) continue
        const dir = folder(file)
        if (scope && !scope.has(dir)) continue
        const entries = groups.get(dir) ?? new Set<string>()
        entries.add(file.slice(dir.length))
        groups.set(dir, entries)
    }
    const result: Finding[] = []
    for (const [dir, names] of groups) {
        const index = dir + "index.yaml"
        const hasIndex = names.delete("index.yaml")
        note?.(index)
        const issue = !hasIndex ? "add index.yaml beside these specs" : !names.size ? "remove the index of an empty group" : problem(readText(repoRoot, index) ?? "", names)
        if (issue) result.push(found("BE_TEST_TOPOLOGY", index, index + " — " + issue + " (code/be/test/scenario-index)"))
    }
    return result
}
