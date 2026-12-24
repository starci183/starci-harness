import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal, UsageError } from "../../shared/errors.js"
import { locateInfra } from "../config/infra.js"
import { resolveImages } from "../infra/policy.js"
import { scheduleSchema } from "../../shared/infra/schedule-schema.js"
import { machineSettingCall } from "./machines.js"

/**
 * The host roles of infra/roles.yaml: what a machine can host (contexts/machine/vps/role-catalog.yaml). A machine lists one or more roles in
 * the local settings.yaml (core/services/machines.ts) and may toggle single services; `vps up` and `host doctor --host <name>` work on the union of the
 * services its roles turn on. This module only reads the generic catalog and computes that union; it reaches no machine.
 */

const NAME = /^[a-z][a-z0-9-]*$/
/** A service id: `<role>.<service>`. */
export const SERVICE_ID = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/

const imageSchema = z.union([z.strictObject({ image: z.string().regex(/^[a-z0-9./-]+$/), pin: z.string().min(1) }), z.strictObject({ ref: z.string().regex(/^[a-z0-9./:-]+@sha256:[0-9a-f]{64}$/, "a ref is pinned by digest") })])

const probeSchema = z.discriminatedUnion("kind", [
    z.strictObject({
        kind: z.literal("http"),
        url: z.url(),
        status: z.number().int().min(100).max(599).default(200),
        // On a server the GET runs in a throwaway container on this network; on `local` it runs from this process.
        network: z.string().regex(/^[a-z][a-z0-9_-]*$/).optional(),
        json: z.strictObject({ path: z.string().min(1), equals: z.union([z.string(), z.number(), z.boolean()]) }).optional(),
    }),
    z.strictObject({ kind: z.literal("embed") }),
    z.strictObject({ kind: z.literal("hook"), name: z.string().regex(NAME) }),
    z.strictObject({ kind: z.literal("host") }),
    z.strictObject({ kind: z.literal("replicas") }),
])

const common = {
    kind: z.enum(["swarm-stack", "host-compose", "host-units", "host-schedule"]),
    stack: z.string().regex(NAME),
    match: z.array(z.string().regex(/^[a-z0-9./-]+$/)).default([]),
    images: z.array(imageSchema),
    limits: z.strictObject({ memory: z.string().regex(/^\d+(?:\.\d+)?[MG]$/), cpus: z.string().regex(/^\d+\.\d+$/) }).nullable(),
    secrets: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/)),
    network: z.string().regex(/^[a-z][a-z0-9_-]*$/).nullable(),
    endpoint: z.url().optional(),
    probe: probeSchema,
    waitSeconds: z.number().int().positive().optional(),
}

const placementSchema = z.discriminatedUnion("via", [
    z.strictObject({ ...common, via: z.literal("host-stack"), ids: z.array(z.string().regex(NAME)).min(1) }),
    z.strictObject({ ...common, via: z.literal("vps-service"), name: z.string().regex(NAME) }),
    z.strictObject({ ...common, via: z.literal("vps-monitor"), components: z.array(z.string().regex(NAME)).min(1) }),
    z.strictObject({ ...common, via: z.literal("vps-ci"), components: z.array(z.string().regex(NAME)).min(1) }),
    z.strictObject({ ...common, via: z.literal("vps-ui") }),
    z.strictObject({ ...common, via: z.literal("vps-edge") }),
    z.strictObject({ ...common, via: z.literal("host-compose"), project: z.string().regex(NAME), dir: z.string().min(1) }),
    z.strictObject({ ...common, via: z.literal("gh-runners") }),
    z.strictObject({ ...common, via: z.literal("host-schedule"), schedule: scheduleSchema }),
])

/** A setting key of a service, and the values a setting takes: a string, a number, a boolean or a list of strings. */
const SETTING_KEY = /^[a-z][a-zA-Z0-9]*$/
const settingValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])
/** One value of a service setting. */
export type SettingValue = z.infer<typeof settingValue>
/** The settings of a service: its defaults in the catalog, a machine's overrides in settings.yaml. */
export const settingsSchema = z.record(z.string().regex(SETTING_KEY), settingValue)

const modelSchema = z.strictObject({
    name: z.string().regex(/^[a-z0-9][a-z0-9._-]*:[a-z0-9._-]+$/),
    digest: z.string().regex(/^[0-9a-f]{64}$/, "the model is pinned by its full manifest sha256"),
    quantization: z.string().min(1),
    dimensions: z.number().int().positive(),
    probeText: z.string().min(1),
    minCosine: z.number().min(0).max(1),
})

const serviceSchema = z.strictObject({
    summary: z.string().min(1),
    default: z.boolean(),
    model: modelSchema.optional(),
    // The service's own settings and their defaults; a machine overrides one in its settings.yaml entry (serviceSettings).
    settings: settingsSchema.optional(),
    on: z.strictObject({ local: placementSchema.optional(), remote: placementSchema.optional() }).refine((on) => on.local !== undefined || on.remote !== undefined, "a service runs somewhere: on.local, on.remote or both"),
})

const roleSchema = z.strictObject({
    summary: z.string().min(1),
    engine: z.enum(["swarm", "k3s"]).optional(),
    engines: z.record(z.enum(["swarm", "k3s"]), z.enum(["built", "declared"])).optional(),
    services: z.record(z.string().regex(NAME), serviceSchema),
})

const catalogSchema = z
    .strictObject({
        schema: z.literal("starci/host-roles"),
        waitSeconds: z.number().int().positive(),
        roles: z.record(z.string().regex(NAME), roleSchema),
        local: z.strictObject({ roles: z.array(z.string().regex(NAME)).min(1), services: z.record(z.string().regex(SERVICE_ID), z.boolean()).default({}) }),
    })
    .superRefine((catalog, issues) => {
        for (const [name, role] of Object.entries(catalog.roles)) {
            if (role.engine !== undefined && role.engines?.[role.engine] !== "built") issues.addIssue({ code: "custom", message: `role ${name} runs on engine ${role.engine}, which its engines do not mark built` })
        }
        for (const role of catalog.local.roles) if (catalog.roles[role] === undefined) issues.addIssue({ code: "custom", message: `local names the role ${role}, which is no role` })
        for (const id of Object.keys(catalog.local.services)) if (serviceOf(catalog.roles, id) === undefined) issues.addIssue({ code: "custom", message: `local toggles ${id}, which is no service` })
    })

/** infra/roles.yaml, validated. */
export type HostRoles = z.infer<typeof catalogSchema>
/** One role of the catalog. */
export type HostRole = z.infer<typeof roleSchema>
/** One service of a role. */
export type RoleService = z.infer<typeof serviceSchema>
/** How a service runs on one kind of machine. */
export type Placement = z.infer<typeof placementSchema>
/** The real call `host doctor` makes for a placement. */
export type PlacementProbe = z.infer<typeof probeSchema>
/** A pinned model a service serves. */
export type ServedModel = z.infer<typeof modelSchema>

function serviceOf(roles: Readonly<Record<string, HostRole>>, id: string): RoleService | undefined {
    const [role, service] = id.split(".")
    return role === undefined || service === undefined ? undefined : roles[role]?.services[service]
}

/** Loads and validates infra/roles.yaml (STARCI_INFRA_DIR honoured). */
export const loadHostRoles = (dir: string = locateInfra()): HostRoles => {
    const file = join(dir, "roles.yaml")
    let raw: unknown
    try {
        raw = parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("INFRA_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    const parsed = catalogSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    return parsed.data
}

/** Every service id of the catalog, in file order. */
export const serviceIds = (catalog: HostRoles): string[] => Object.entries(catalog.roles).flatMap(([role, entry]) => Object.keys(entry.services).map((service) => `${role}.${service}`))

/** One service of the catalog by id; an unknown id is refused naming the catalog's. */
export const roleService = (catalog: HostRoles, id: string): RoleService => {
    const found = serviceOf(catalog.roles, id)
    if (found === undefined) throw new Refusal("HOST_SERVICE_UNKNOWN", `${id} is no service of infra/roles.yaml; the services are ${serviceIds(catalog).join(", ")}`)
    return found
}

/** A service id as an app or a flag may write it: `<role>.<service>`, or a bare service name the catalog holds once (`embed`). */
export const canonicalService = (catalog: HostRoles, name: string): string => {
    if (SERVICE_ID.test(name)) {
        roleService(catalog, name)
        return name
    }
    const matches = serviceIds(catalog).filter((id) => id.endsWith(`.${name}`))
    if (matches.length !== 1) throw new Refusal("HOST_SERVICE_UNKNOWN", matches.length === 0 ? `${name} is no service of infra/roles.yaml; the services are ${serviceIds(catalog).join(", ")}` : `${name} names several services (${matches.join(", ")}); write <role>.<service>`)
    return matches[0] ?? name
}

/** What a machine's entry says about roles: the roles it lists and the services it turns on or off against their role's default. */
export interface RoleChoice {
    readonly roles: readonly string[]
    readonly services: Readonly<Record<string, boolean>>
}

/** The stack a component-stack placement (the monitoring stack, the CI stack) deploys through, or undefined for any other deployer. */
export const stackKindOf = (placement: Placement): "monitor" | "ci" | undefined => (placement.via === "vps-monitor" ? "monitor" : placement.via === "vps-ci" ? "ci" : undefined)

/**
 * Refuses a choice that names an unknown role or service, or lists no role at all. A toggle settings.yaml still holds for a
 * service the catalog no longer has (one that moved to another role, or was removed) is refused naming the command that drops it (`name`: the machine).
 */
export const validateChoice = (catalog: HostRoles, choice: RoleChoice, name = "<name>"): void => {
    if (choice.roles.length === 0) throw new Refusal("HOST_ROLES_EMPTY", `a machine hosts at least one role (${Object.keys(catalog.roles).join(", ")})`)
    const unknown = choice.roles.filter((role) => catalog.roles[role] === undefined)
    if (unknown.length > 0) throw new Refusal("HOST_ROLE_UNKNOWN", `${unknown.join(", ")} is no role of infra/roles.yaml; the roles are ${Object.keys(catalog.roles).join(", ")}`)
    const gone = Object.keys(choice.services).filter((id) => serviceOf(catalog.roles, id) === undefined)
    if (gone.length === 0) return
    throw new Refusal("HOST_SERVICE_UNKNOWN", `the machine toggles ${gone.join(", ")}, which ${gone.length === 1 ? "is no service" : "are no services"} of infra/roles.yaml (the services are ${serviceIds(catalog).join(", ")}); drop ${gone.length === 1 ? "it" : "them"} with \`${machineSettingCall(name, "roles", gone.map((id) => `-${id}`).join(","))}\`, adding the role that hosts it now when it moved (\`+<role>\`)`)
}

/** The services a machine hosts: each default-on service of its roles, plus the ones it turns on, minus the ones it turns off; in catalog order. */
export const machineServices = (catalog: HostRoles, choice: RoleChoice): string[] =>
    serviceIds(catalog).filter((id) => {
        const toggled = choice.services[id]
        if (toggled !== undefined) return toggled
        const role = id.split(".")[0] ?? ""
        return choice.roles.includes(role) && roleService(catalog, id).default
    })

/**
 * Applies an expression of roles (`vps add --roles`, `host config set settings.machines.<name>.roles`) to a choice. Plain names replace the role list (`app-host,starci`); `+role` and `-role` add and remove a role;
 * `+role.service` and `-role.service` turn one service on or off against its role's default, beside either. Mixing a plain role list with +/- roles is refused.
 */
export const applyRoles = (catalog: HostRoles, current: RoleChoice | undefined, expression: string): RoleChoice => {
    const parts = expression.split(",").map((part) => part.trim()).filter((part) => part !== "")
    if (parts.length === 0) throw new UsageError(`roles are a comma list (${Object.keys(catalog.roles).join(", ")}): app-host,starci,monitor,edge or +ci,+starci.sonar,-starci.embed`)
    const plain = parts.filter((part) => !part.includes(".") && !part.startsWith("+") && !part.startsWith("-"))
    const signedRoles = parts.filter((part) => !part.includes(".") && (part.startsWith("+") || part.startsWith("-")))
    if (plain.length > 0 && signedRoles.length > 0) throw new UsageError(`${expression} mixes a plain list of roles with +/- roles; write one or the other`)
    // A plain list replaces the roles; +/- roles change them. Service toggles (+role.service, -role.service) go with either.
    let roles = plain.length > 0 ? [] : [...(current?.roles ?? [])]
    let services: Record<string, boolean> = { ...(current?.services ?? {}) }
    // Roles first, so a service toggle is judged against the roles the expression leaves.
    for (const part of parts.filter((one) => !one.includes("."))) {
        const name = part.replace(/^[+-]/, "")
        if (part.startsWith("-")) roles = roles.filter((role) => role !== name)
        else {
            if (catalog.roles[name] === undefined) throw new Refusal("HOST_ROLE_UNKNOWN", `${name} is no role of infra/roles.yaml; the roles are ${Object.keys(catalog.roles).join(", ")}`)
            if (!roles.includes(name)) roles = [...roles, name]
        }
    }
    for (const part of parts.filter((one) => one.includes("."))) {
        const written = part.replace(/^[+-]/, "")
        // `-role.service` of a toggle the entry holds for a service the catalog no longer has drops that toggle: the way out of a retired service.
        if (part.startsWith("-") && SERVICE_ID.test(written) && serviceOf(catalog.roles, written) === undefined && services[written] !== undefined) {
            services = Object.fromEntries(Object.entries(services).filter(([key]) => key !== written))
            continue
        }
        const id = canonicalService(catalog, written)
        const on = !part.startsWith("-")
        const fallback = roles.includes(id.split(".")[0] ?? "") && roleService(catalog, id).default
        // A toggle equal to what the roles give anyway is not stored, so the entry says only what differs.
        services = on === fallback ? Object.fromEntries(Object.entries(services).filter(([key]) => key !== id)) : { ...services, [id]: on }
    }
    const choice = { roles, services }
    validateChoice(catalog, choice)
    return choice
}

/** Where a machine runs: this harness host, or a managed server. */
export type Site = "local" | "remote"

/** The placement of a service on a site, or undefined when it does not run there. */
export const placementOf = (catalog: HostRoles, id: string, site: Site): Placement | undefined => roleService(catalog, id).on[site]

/** The images of a placement as `repo:tag@digest`, pins resolved by contexts/package/stack/pins.yaml. */
export const placementImages = (placement: Placement, infraDir: string = locateInfra()): string[] => {
    const pinned = Object.fromEntries(placement.images.flatMap((image, index) => ("pin" in image ? [[String(index), image]] : [])))
    const resolved = resolveImages(pinned, infraDir)
    return placement.images.map((image, index) => ("ref" in image ? image.ref : (resolved[String(index)] ?? "")))
}

/** The repository of an image ref (`grafana/grafana:13.3.0@sha256:...` is `grafana/grafana`; a docker.io/library prefix is dropped). */
export const imageRepository = (ref: string): string => {
    const bare = ref.split("@")[0] ?? ref
    const slash = bare.lastIndexOf("/")
    const colon = bare.lastIndexOf(":")
    const repo = colon > slash ? bare.slice(0, colon) : bare
    return repo.replace(/^docker\.io\//, "").replace(/^library\//, "")
}

/** The digest of an image ref, or null when it carries none. */
export const imageDigest = (ref: string): string | null => /@(sha256:[0-9a-f]{64})/.exec(ref)?.[1] ?? null

/** The settings a machine runs a service with: the catalog's defaults, each overridden by the machine's settings.yaml entry. */
export const serviceSettings = (catalog: HostRoles, machine: { readonly settings?: Readonly<Record<string, Readonly<Record<string, SettingValue>>>> }, id: string): Record<string, SettingValue> => {
    const defaults = roleService(catalog, id).settings ?? {}
    const own = machine.settings?.[id] ?? {}
    for (const [key, value] of Object.entries(own)) {
        const fallback = defaults[key]
        if (fallback === undefined) throw new Refusal("HOST_SETTING_UNKNOWN", `${id} has no setting ${key}; its settings are ${Object.keys(defaults).join(", ") || "none"}`)
        if (Array.isArray(fallback) !== Array.isArray(value) || (!Array.isArray(fallback) && typeof fallback !== typeof value)) throw new Refusal("HOST_SETTING_INVALID", `${id}.${key} takes a ${Array.isArray(fallback) ? "list" : typeof fallback}, as its default ${JSON.stringify(fallback)}`)
    }
    return { ...defaults, ...own }
}

/**
 * Applies one `<role>.<service>.<key>=<value>` to a machine's settings (`host config set settings.machines.<name>.settings.<role>.<service>.<key> <value>`): the value is read as the default's type (a comma list for a
 * list, a whole number, true or false); `<role>.<service>.<key>` with no `=` drops the override, back to the default.
 */
export const applySetting = (catalog: HostRoles, current: Readonly<Record<string, Readonly<Record<string, SettingValue>>>>, expression: string): Record<string, Record<string, SettingValue>> => {
    const at = expression.indexOf("=")
    const path = at < 0 ? expression : expression.slice(0, at)
    const match = /^([a-z][a-z0-9-]*\.[a-z][a-z0-9-]*)\.([a-z][a-zA-Z0-9]*)$/.exec(path)
    if (match === null) throw new UsageError(`a setting is <role>.<service>.<key> with its value (e.g. ci.gh-runners.count 6); ${expression} is not`)
    const [, id = "", key = ""] = match
    const defaults = roleService(catalog, id).settings ?? {}
    const fallback = defaults[key]
    if (fallback === undefined) throw new Refusal("HOST_SETTING_UNKNOWN", `${id} has no setting ${key}; its settings are ${Object.keys(defaults).join(", ") || "none"}`)
    const rest = Object.fromEntries(Object.entries(current[id] ?? {}).filter(([name]) => name !== key))
    const others = Object.fromEntries(Object.entries(current).filter(([name]) => name !== id))
    if (at < 0) return Object.keys(rest).length === 0 ? { ...others } : { ...others, [id]: rest }
    const raw = expression.slice(at + 1).trim()
    let value: SettingValue
    if (Array.isArray(fallback)) value = raw.split(",").map((item) => item.trim()).filter((item) => item !== "")
    else if (typeof fallback === "number") {
        if (!/^\d+$/.test(raw)) throw new Refusal("HOST_SETTING_INVALID", `${id}.${key} takes a whole number; ${raw} is not`)
        value = Number(raw)
    } else if (typeof fallback === "boolean") {
        if (raw !== "true" && raw !== "false") throw new Refusal("HOST_SETTING_INVALID", `${id}.${key} takes true or false; ${raw} is neither`)
        value = raw === "true"
    } else value = raw
    return { ...others, [id]: { ...rest, [key]: value } }
}
