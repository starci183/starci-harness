import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { defaultCatalog } from "../host-config/catalog.js"
import type { Catalog, CatalogPlatform } from "../host-config/catalog.js"
import { loadHostRoles, placementOf } from "../host-roles.js"
import type { HostRoles } from "../host-roles.js"

const name = z.string().max(63).regex(/^[a-z](?:[a-z0-9-]*[a-z0-9])?$/)
const domain = z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/)
const absolute = z.string().regex(/^\/[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/).refine((path) => !path.slice(1).split("/").some((part) => part === "" || part === "." || part === ".."))
const limits = z.strictObject({ cpus: z.number().positive(), memoryGiB: z.number().positive() })
const size = z.strictObject({ vcpu: z.int().positive(), memoryGiB: z.int().positive(), diskGiB: z.int().positive() })
const platform = z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("docker"), swarm: z.boolean() }),
    z.strictObject({ kind: z.literal("libvirt"), bridge: name.optional(), baseImage: absolute.optional() }),
    z.strictObject({ kind: z.literal("k3s"), on: name, size, ingressPort: z.int().min(1).max(65535).optional() }),
])

const addon = z.strictObject({
    on: name,
    use: z.string().regex(/^[a-z][a-z0-9.-]+$/),
    enabled: z.boolean().default(true),
    limits: limits.optional(),
    components: z.array(name).min(1).optional(),
    stack: name.optional(),
    domain: domain.optional(),
    retention: z.record(name, z.string().regex(/^[1-9][0-9]*[hdw]$/)).optional(),
    adopt: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,120}$/).optional(),
    domains: z.array(domain).min(1).optional(),
    data: absolute.optional(),
    network: name.optional(),
    entrypoint: name.optional(),
    certresolver: name.optional(),
})

/** The local config/vps/<id>.yaml shape. The file name selects the inventory entry. Projects own clusters and CI. */
export const vpsSpecSchema = z.strictObject({
    schema: z.literal("starci/vps-install@2"),
    shared: z.boolean().default(true),
    zone: domain.optional(),
    coexist: z.strictObject({
        sshd: z.enum(["keep", "harden"]),
        firewall: z.enum(["append", "own"]),
        docker: z.enum(["adopt", "own"]),
        web: z.enum(["secondary-ip", "own"]),
        fallback: z.enum(["tunnel", "none"]),
    }).optional(),
    resources: z.strictObject({
        cpuThreads: z.int().positive(),
        memoryGiB: z.int().positive(),
        reserve: limits.extend({ diskGiB: z.int().nonnegative().default(0) }),
    }),
    k3ses: z.boolean().default(false),
    platforms: z.record(name, platform),
    addons: z.record(name, addon),
    verify: z.array(z.url().regex(/^https:\/\/[a-z0-9.-]+(?:\/[^?#\s\\]*)?$/)).default([]),
})

/** A validated host declaration with resource units in GiB and CPU threads. */
export type VpsSpec = z.infer<typeof vpsSpecSchema>

type Addon = z.infer<typeof addon>
type Capacity = z.infer<typeof limits>
interface Stack {
    name: string
    on: string
    use: string
    cpus?: number
    memoryGiB?: number
}

interface Resolution {
    stacks: Stack[]
    overhead: Capacity
    uses: Set<string>
}

function requireSpec(ok: boolean, at: string, reason: string): asserts ok {
    if (!ok) throw new Refusal("VPS_INSTALL_INVALID", at + ": " + reason)
}

const claim = (seen: Set<string>, key: string, at: string, label: string): void => {
    requireSpec(!seen.has(key), at, "duplicate " + label)
    seen.add(key)
}

const charge = (spent: Capacity, amount: Capacity): void => {
    spent.cpus += amount.cpus
    spent.memoryGiB += amount.memoryGiB
}

const checkBudget = (spent: Capacity, total: Capacity, at: string): void => {
    for (const key of ["cpus", "memoryGiB"] as const) {
        const available = total[key]
        requireSpec(spent[key] <= available + 1e-9, at, "declared " + key + " exceed capacity")
    }
}

const checkMonitor = (spec: Addon, at: string, target: CatalogPlatform, catalog: Catalog): void => {
    const components = spec.components
    requireSpec(components !== undefined && components.length === new Set(components).size, at, "monitor needs distinct components")
    for (const key of Object.keys(spec.retention ?? {})) requireSpec(components.includes(key), at + ".retention", "component is absent")
    for (const component of components) {
        const entry = Object.hasOwn(catalog.entries, component) ? catalog.entries[component] : undefined
        requireSpec(entry !== undefined && entry.install.by === "owner-verb" && entry.install.stack === "starci-monitor" && entry.platforms.includes(target), at + ".components", "invalid monitor component or platform")
    }
}

const checkAddon = (spec: Addon, at: string, target: CatalogPlatform, catalog: Catalog, roles: HostRoles): void => {
    const { use } = spec
    if (spec.network !== undefined || spec.entrypoint !== undefined || spec.certresolver !== undefined) requireSpec(use === "edge.traefik", at, "edge settings require Traefik")
    if (spec.adopt !== undefined) requireSpec(target === "swarm", at + ".adopt", "only Swarm services can be adopted")
    if (spec.data !== undefined) requireSpec(use === "minio" || use === "zot", at + ".data", "unsupported data directory")
    if (use !== "monitor") requireSpec(spec.components === undefined && spec.stack === undefined && spec.domain === undefined && spec.retention === undefined, at, "monitor settings require the monitor addon")
    const entry = Object.hasOwn(catalog.entries, use) ? catalog.entries[use] : undefined
    if (use === "monitor") checkMonitor(spec, at, target, catalog)
    else if (use === "edge.traefik" || use === "starci.buildkit") {
        const remote = placementOf(roles, use, "remote")
        requireSpec(remote !== undefined && target !== "k3s" && (remote.kind === "host-compose" || target === "swarm"), at + ".on", "incompatible service platform")
    } else {
        requireSpec(entry !== undefined && entry.category !== "ci" && entry.install.by !== "owner-verb", at + ".use", "unknown or unsupported shared addon")
        requireSpec(entry.platforms.includes(target), at + ".on", "incompatible catalog platform")
    }
    const embedded = entry?.install.by === "builtin" || entry?.install.by === "part-of"
    requireSpec(embedded === (spec.limits === undefined), at + ".limits", "only standalone services require resource limits")
}

const guestBudgets = (spec: VpsSpec, overhead: Capacity): Map<string, Capacity> => {
    const all = Object.values(spec.platforms)
    if (spec.k3ses) requireSpec(all.filter((p) => p.kind === "libvirt").length === 1, "platforms", "k3ses requires exactly one libvirt pool")
    requireSpec(all.filter((p) => p.kind === "docker").length <= 1, "platforms", "duplicate default Docker daemon")
    const guests = new Map<string, Capacity>()
    for (const [id, p] of Object.entries(spec.platforms)) {
        if (p.kind !== "k3s") continue
        requireSpec(spec.platforms[p.on]?.kind === "libvirt", "platforms." + id + ".on", "k3s requires a libvirt parent")
        charge(overhead, { cpus: p.size.vcpu, memoryGiB: p.size.memoryGiB })
        guests.set(id, { cpus: 0, memoryGiB: 0 })
    }
    return guests
}

const resolve = (spec: VpsSpec, catalog: Catalog, roles: HostRoles): Resolution => {
    const { reserve, cpuThreads, memoryGiB } = spec.resources
    const overhead = { cpus: reserve.cpus, memoryGiB: reserve.memoryGiB }
    const guests = guestBudgets(spec, overhead)
    const uses = new Set<string>()
    const declared = new Set<string>()
    const paths = new Set<string>()
    const routes = new Set<string>()
    const stacks: Stack[] = []
    for (const [id, item] of Object.entries(spec.addons)) {
        const { use, on, limits: budget } = item
        const at = "addons." + id
        const p = Object.hasOwn(spec.platforms, on) ? spec.platforms[on] : undefined
        requireSpec(p !== undefined && p.kind !== "libvirt", at + ".on", "expected an existing Docker or k3s platform")
        claim(declared, use, at, "addon tool")
        checkAddon(item, at, p.kind === "docker" && p.swarm ? "swarm" : p.kind, catalog, roles)
        if (item.data !== undefined) claim(paths, item.data, at, "data directory")
        if (!item.enabled) continue
        uses.add(use)
        stacks.push({ name: id, on, use, ...budget })
        for (const route of item.domains ?? []) claim(routes, route, at, "domain")
        if (item.domain !== undefined) for (const component of item.components ?? []) claim(routes, component + "." + item.domain, at, "monitor domain")
        // The host has already paid for the VM. Its addons consume the guest's budget only.
        if (budget !== undefined) charge(guests.get(on) ?? overhead, budget)
    }
    for (const [id, total] of guests) {
        const p = spec.platforms[id]
        if (p?.kind === "k3s") checkBudget(total, { cpus: p.size.vcpu, memoryGiB: p.size.memoryGiB }, "platforms." + id)
    }
    checkBudget(overhead, { cpus: cpuThreads, memoryGiB }, "resources")
    for (const use of uses) {
        for (const dep of catalog.entries[use]?.requires ?? []) requireSpec(uses.has(dep), "addons", use + " requires enabled " + dep)
    }
    for (const endpoint of spec.verify) requireSpec(routes.has(new URL(endpoint).hostname), "verify", "expected a declared domain of an enabled addon")
    return { stacks, overhead, uses }
}

/** Check every placement and return enabled services and the host budget before application VMs and runners. */
export const resolveVpsAddons = (spec: VpsSpec): Resolution => resolve(spec, defaultCatalog(), loadHostRoles())

/** Validate shape and references without echoing invalid user input (including credential-bearing URLs). */
export const parseVpsSpec = (raw: unknown, file: string): VpsSpec => {
    const parsed = vpsSpecSchema.safeParse(raw)
    if (!parsed.success) {
        const details = parsed.error.issues.map((issue) => (issue.path.join(".") || "file") + " (" + issue.code + ")")
        throw new Refusal("VPS_INSTALL_INVALID", file + ": " + details.join(", "))
    }
    try {
        resolveVpsAddons(parsed.data)
    } catch (error) {
        if (error instanceof Refusal && error.code === "VPS_INSTALL_INVALID") throw new Refusal(error.code, file + ": " + error.message)
        throw error
    }
    return parsed.data
}
