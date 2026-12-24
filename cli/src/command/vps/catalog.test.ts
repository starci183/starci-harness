// The addon catalog (infra/catalog): every entry loads, every pin resolves to a digest and every alert an entry names is a
// rule of the monitoring stack.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { parse } from "yaml"
import { CATEGORIES, defaultCatalog, entryLimits, pinsOf } from "./catalog.js"
import { locateInfra } from "../../shared/config/infra.js"
import { resolveImages } from "../../shared/infra/policy.js"

const catalog = defaultCatalog()
const infraDir = locateInfra()
const pinned = resolveImages(Object.fromEntries(Object.values(catalog.entries).flatMap((entryValue) => pinsOf(entryValue)).map((ref) => [ref.pin, ref])), infraDir)

void test("the catalog: 13 categories, each with tools; every entry's platforms, limits and pins resolve to digests", () => {
    assert.equal(CATEGORIES.length, 13)
    for (const category of CATEGORIES) assert.ok(Object.values(catalog.entries).some((entryValue) => entryValue.category === category), `${category} has a tool`)
    for (const entryValue of Object.values(catalog.entries)) {
        for (const ref of pinsOf(entryValue)) assert.match(pinned[ref.pin] ?? "", /@sha256:[0-9a-f]{64}$/, `${entryValue.id} pin ${ref.pin}`)
        if (entryValue.install.by === "helm" || entryValue.install.by === "manifest") assert.ok(entryLimits(entryValue).memoryMib > 0, `${entryValue.id} declares its limits`)
        assert.ok(entryValue.idle.length > 0)
    }
})

void test("every alert an entry names is a rule of the monitoring stack (alerts.yml or a component's alerts)", () => {
    const rules = new Set<string>()
    const collect = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(collect)
        else if (value !== null && typeof value === "object") {
            const record = value as Record<string, unknown>
            if (typeof record.alert === "string") rules.add(record.alert)
            Object.values(record).forEach(collect)
        }
    }
    collect(parse(readFileSync(join(infraDir, "vps", "monitor", "alerts.yml"), "utf8")))
    collect(parse(readFileSync(join(infraDir, "vps", "monitor", "components.yaml"), "utf8")))
    for (const entryValue of Object.values(catalog.entries)) for (const alert of entryValue.monitor.alerts) assert.ok(rules.has(alert), `${entryValue.id} names ${alert}`)
    const dashboards = parse(readFileSync(join(infraDir, "vps", "monitor", "components.yaml"), "utf8")) as { components: Record<string, { dashboards?: string[] }> }
    assert.ok(dashboards.components.grafana?.dashboards?.includes("grafana/dashboards/deployments.json"))
})
