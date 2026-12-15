import assert from "node:assert/strict"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { parseVpsSpec, resolveVpsAddons, vpsSpecSchema } from "./spec.js"

const file = ".config/vps/box-1.yaml"
const limits = { cpus: 1, memoryGiB: 2 }
const host = {
    schema: "starci/vps-install",
    resources: { cpuThreads: 8, memoryGiB: 16, reserve: limits },
    k3ses: true,
    platforms: {
        engine: { kind: "docker", swarm: true },
        guests: { kind: "libvirt" },
        tools: { kind: "k3s", on: "guests", size: { vcpu: 2, memoryGiB: 4, diskGiB: 40 } },
    },
    addons: {
        dashboard: { use: "rancher", on: "tools", domains: ["dashboard.example.org"], limits },
        metrics: { use: "monitor", on: "engine", components: ["prometheus", "grafana"], retention: { prometheus: "7d" }, limits },
        images: { use: "zot", on: "engine", data: "/srv/registry", limits },
        archive: { use: "restic", on: "engine", limits, enabled: false },
    },
    verify: ["https://dashboard.example.org/healthz"],
}

const rejected = (raw: unknown): void => {
    assert.throws(() => parseVpsSpec(raw, file), (error: unknown) => error instanceof Refusal && error.code === "VPS_INSTALL_INVALID" && error.message.includes(file))
}

void test("VPS charges each shared guest once and omits disabled services", () => {
    const spec = parseVpsSpec(host, file)
    assert.equal(spec.shared, true)
    assert.equal(spec.resources.reserve.diskGiB, 0)
    const { overhead, stacks, uses } = resolveVpsAddons(spec)
    assert.deepEqual(overhead, { cpus: 5, memoryGiB: 10 })
    assert.deepEqual(uses, new Set(["rancher", "monitor", "zot"]))
    assert.deepEqual(stacks.map(({ name }) => name), ["dashboard", "metrics", "images"])
    const minimal = parseVpsSpec({ schema: host.schema, resources: host.resources, platforms: { engine: host.platforms.engine }, addons: { metrics: host.addons.metrics } }, file)
    assert.equal(minimal.k3ses, false)
    assert.deepEqual(minimal.verify, [])
})

void test("VPS rejects mixed legacy, CI, credential and unknown keys without reflecting their values", () => {
    rejected({ ...host, schema: "starci/another" })
    rejected({ ...host, schema: host.schema + "@1" })
    rejected({ ...host, schema: host.schema + "@2" })
    rejected({ ...host, buildKeys: [] })
    rejected({ ...host, ci: {} })
    rejected({ ...host, stacks: {} })
    rejected({ ...host, k3ses: "true" })
    rejected({ ...host, resources: { ...host.resources, reserve: { ...limits, diskGiB: -1 } } })
    assert.equal(vpsSpecSchema.safeParse({ ...host, login: {} }).success, false)
    const invalid = { ...host, verify: ["https://hidden@example.org/path"] }
    assert.throws(() => parseVpsSpec(invalid, file), (error: unknown) => error instanceof Refusal && !error.message.includes("hidden"))
})

void test("VPS refuses ambiguous provisioning and invalid placement, including disabled placements", () => {
    const { platforms, addons } = host
    for (const pool of [
        { ...platforms, guests: platforms.engine },
        { ...platforms, guests2: platforms.guests },
        { ...platforms, another: platforms.engine },
        { ...platforms, tools: { ...platforms.tools, on: "engine" } },
    ]) rejected({ ...host, platforms: pool })
    for (const item of [
        { use: "github-runner", on: "engine", limits },
        { use: "jenkins", on: "engine", limits },
        { use: "unlisted", on: "engine", limits },
        { use: "minio", on: "tools", limits, enabled: false },
        { use: "minio", on: "guests", limits },
        { use: "minio", on: "missing", limits },
        { use: "minio", on: "engine", network: "edge", limits },
        { use: "minio", on: "engine", limits, data: addons.images.data },
        { use: "minio", on: "engine", limits, data: "/srv/../other" },
        { use: "minio", on: "engine", limits, domains: addons.dashboard.domains },
        { use: "minio", on: "engine" },
        { use: "starci.buildkit", on: "tools", limits },
        { use: "grafana", on: "engine", limits },
        { ...addons.images, data: "/srv/another" },
    ]) rejected({ ...host, addons: { ...addons, extra: item } })
})

void test("VPS enforces aggregate per-guest and physical capacity and enabled dependencies", () => {
    const { addons } = host
    rejected({ ...host, resources: { ...host.resources, cpuThreads: 4 } })
    rejected({ ...host, resources: { ...host.resources, memoryGiB: 9 } })
    rejected({ ...host, addons: { ...addons, second: { use: "headlamp", on: "tools", limits: { cpus: 2, memoryGiB: 1 } } } })
    rejected({ ...host, addons: { ...addons, second: { use: "headlamp", on: "tools", limits: { cpus: 1, memoryGiB: 3 } } } })
    const backup = { ...addons, archive: { ...addons.archive, enabled: true } }
    const gateway = { use: "pushgateway", on: "engine", limits }
    rejected({ ...host, addons: backup })
    rejected({ ...host, addons: { ...backup, gateway: { ...gateway, enabled: false } } })
    const valid = parseVpsSpec({ ...host, addons: { ...backup, gateway } }, file)
    assert.equal(resolveVpsAddons(valid).uses.has("restic"), true)
})

void test("VPS checks monitor components, role placements and verification ownership", () => {
    const { addons } = host
    for (const components of [[], ["grafana", "grafana"], ["prometheus", "rancher"], ["prometheus", "constructor"], ["grafana"]]) {
        rejected({ ...host, addons: { ...addons, metrics: { ...addons.metrics, components } } })
    }
    for (const verify of [["http://dashboard.example.org/"], ["https://elsewhere.example.org/"], ["https://dashboard.example.org/path?other=1"]]) rejected({ ...host, verify })
    rejected({ ...host, addons: { ...addons, dashboard: { ...addons.dashboard, enabled: false } } })
    const extras = { edge: { use: "edge.traefik", on: "engine", limits }, build: { use: "starci.buildkit", on: "engine", limits } }
    const resolved = resolveVpsAddons(parseVpsSpec({ ...host, addons: { ...addons, ...extras } }, file))
    assert.equal(resolved.uses.has("edge.traefik"), true)
    assert.equal(resolved.uses.has("starci.buildkit"), true)
})
