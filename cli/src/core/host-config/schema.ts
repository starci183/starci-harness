import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { CATEGORIES, categoryZone, componentEntry, defaultCatalog, toolHost } from "./catalog.js"
import type { Catalog, CatalogEntry } from "./catalog.js"

/**
 * The host file of an app repository, `.starcistacks/hosts/<host>.yaml` (contexts/harness/host-config.md): one VPS, its `platforms` (the engines
 * it runs: a docker daemon, swarm or not; a k3s cluster in a VM or bare; libvirt) and its `addons` (the functions it carries, each with its
 * domains, each on exactly ONE platform named by `on:`). Moving a function to another VPS is changing its `on:` to a platform of that VPS's file.
 * This module owns the shape and its typed problems; `starci host plan|apply|status <host>` read the file only through `loadHostConfig`.
 */

/** Every problem a host file can have; each names one rule of contexts/harness/host-config.md "Validation". */
export type HostConfigCode =
    | "HOST_CONFIG_MISSING"
    | "HOST_CONFIG_UNREADABLE"
    | "HOST_CONFIG_INVALID"
    | "HOST_CONFIG_NAME_MISMATCH"
    | "HOST_ADDON_PLATFORM_MISSING"
    | "HOST_ADDON_PLATFORM_MULTIPLE"
    | "HOST_ADDON_PLATFORM_UNKNOWN"
    | "HOST_ADDON_KIND_UNKNOWN"
    | "HOST_ADDON_KIND_MISMATCH"
    | "HOST_ADDON_REF_UNKNOWN"
    | "HOST_SWARM_TWICE"
    | "HOST_DOCKER_DEFAULT_TWICE"
    | "HOST_DOCKER_SECOND_ROOTFUL"
    | "HOST_DOMAIN_TWICE"
    | "HOST_SSH_PORT_TWICE"
    | "HOST_EDGE_PLATFORM"
    | "HOST_ADDON_DOMAIN_NAME"
    | "HOST_CATALOG_UNKNOWN"
    | "HOST_CATALOG_PLATFORM"
    | "HOST_CATALOG_TWICE"
    | "HOST_CATALOG_REQUIRES"
    | "HOST_CATALOG_ZONE"
    | "HOST_CATALOG_COMPONENT"
    | "HOST_CATEGORY_UNKNOWN"
    | "HOST_CATEGORY_ACTIVE"

/** One problem: its code, where in the file (a dotted path), and what is wrong. */
export interface HostConfigProblem {
    readonly code: HostConfigCode
    readonly at: string
    readonly message: string
}

/** A refused host file: the first problem's code, every problem listed. */
export class HostConfigError extends Refusal {
    public readonly problems: readonly HostConfigProblem[]

    public constructor(file: string, problems: readonly HostConfigProblem[]) {
        const first = problems[0]
        super(first?.code ?? "HOST_CONFIG_INVALID", `${file}:\n${problems.map((problem) => `  ${problem.code} at ${problem.at}: ${problem.message}`).join("\n")}`)
        this.name = "HostConfigError"
        this.problems = problems
    }
}

const NAME = /^[a-z][a-z0-9-]{0,40}$/
const DOMAIN = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/
const SIZE = /^[1-9][0-9]*(?:Mi|Gi|Ti)$/
const MEMORY = /^[1-9][0-9]*[mg]$/
const IPV4 = /^(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(?:\.(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])){3}$/
const ABS_PATH = /^\/[A-Za-z0-9._/-]+$/
const HOME_PATH = /^~\/[A-Za-z0-9._/-]+$/
const SSH_ALIAS = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,120}$/
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const EXPOSE = /^[a-z0-9][a-z0-9_-]*:[1-9][0-9]{0,4}$/
const UNIT = /^[a-z0-9][a-z0-9@._-]*\.service$/

const name = z.string().regex(NAME, "a lower-case name: a letter, then letters, digits and dashes")
const domains = z.array(z.string().regex(DOMAIN, "a domain name, lower case; a wildcard only as its first label (*.t1.example.vn)")).default([])
const limits = z.strictObject({ cpus: z.number().positive().max(512), memory: z.string().regex(MEMORY, "a size in m or g (2g, 512m)") })

const vmShell = z.strictObject({
    name: name.optional(),
    cpu: z.number().int().min(1).max(256),
    ram: z.string().regex(SIZE, "a size in Mi, Gi or Ti"),
    disk: z.string().regex(SIZE, "a size in Mi, Gi or Ti"),
    ip: z.string().regex(IPV4, "an IPv4 address"),
})

const dockerPlatform = z.strictObject({
    kind: z.literal("docker"),
    swarm: z.boolean(),
    /** Absent: the host's own daemon (/var/run/docker.sock), adopted as it runs. Present: a daemon of its own the platform installs. */
    socket: z.string().regex(ABS_PATH).optional(),
    dataRoot: z.string().regex(ABS_PATH).optional(),
    rootless: z.boolean().optional(),
    unit: z.string().regex(UNIT, "a systemd service unit name").optional(),
    limits: limits.optional(),
})
const k3sPlatform = z.strictObject({
    kind: z.literal("k3s"),
    /** A k3s server in a libvirt VM on this host; absent means bare on the host. */
    vm: vmShell.optional(),
    version: z.string().regex(/^v[0-9]+\.[0-9]+\.[0-9]+\+k3s[0-9]+$/, "a k3s release (v1.37.3+k3s1)").optional(),
    /** How the host reaches the VM's kubectl: a login and a key FILE on the host (its path only; the key is never read). */
    ssh: z.strictObject({ user: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/), key: z.string().regex(HOME_PATH, "a path under the host user's home (~/.ssh/<file>)") }).optional(),
    ingressPort: z.number().int().min(1).max(65535).default(30080),
})
const libvirtPlatform = z.strictObject({
    kind: z.literal("libvirt"),
    /** The host's uplink interface, the one the public address is on. */
    uplink: z.string().regex(/^[a-z0-9.-]{1,15}$/).default("eth0"),
    /** The NAT network every `net: nivo` machine and a k3s VM sit on. */
    bridge: z.string().regex(/^[a-z0-9.-]{1,15}$/).default("virbr0"),
    baseImage: z.string().regex(ABS_PATH).default("/var/lib/libvirt/images/noble-base.img"),
    firewall: z
        .strictObject({ rules: z.string().regex(ABS_PATH), apply: z.string().regex(ABS_PATH), unit: z.string().regex(UNIT) })
        .default({ rules: "/etc/nivo-vm-fw.rules", apply: "/usr/local/sbin/nivo-vm-fw", unit: "nivo-vm-forward.service" }),
})
const platform = z.discriminatedUnion("kind", [dockerPlatform, k3sPlatform, libvirtPlatform])

const machine = z.strictObject({
    /** The libvirt domain name when it differs from the machine's key (a VM renamed when handed over). */
    domain: name.optional(),
    cpu: z.number().int().min(1).max(256),
    ram: z.string().regex(SIZE),
    disk: z.string().regex(SIZE),
    net: z.enum(["nivo", "isolated"]),
    ip: z.string().regex(IPV4, "an IPv4 address"),
    /** The bridge of an isolated machine's own network (virbr-<x>); a `nivo` machine is on the platform's bridge. */
    bridge: z.string().regex(/^[a-z0-9.-]{1,15}$/).optional(),
    ssh: z.number().int().min(1024).max(65535),
    domains,
    /** The first labels a wildcard domain gets a real certificate for (app, api); every other name takes the default certificate. */
    names: z.array(z.string().regex(/^[a-z0-9-]{1,63}$/)).default([]),
    edgeService: name.optional(),
})

/** One component of a monitoring stack: its pinned image, and what the plan judges of it. */
const component = z.strictObject({
    /** Absent for a component the catalog knows (prometheus, tempo...): its pin of contexts/stack/pins.yaml is the declared image. */
    image: z.string().regex(/^[a-z0-9./-]+:[A-Za-z0-9._-]+$/, "<repository>:<tag>").optional(),
    retention: z.string().regex(/^[1-9][0-9]*[hdw]$/, "a duration: 30d, 12h, 2w").optional(),
    /** Its UI or API is served at <component>.<addon domain>, always behind auth. */
    expose: z.boolean().default(false),
    /** Who guards it: `app` (its own login, Grafana), else `basic` (an edge basic-auth middleware whose password is made on the host). */
    auth: z.enum(["basic", "app", "public"]).optional(),
    /** A host name of its own instead of <component>.<domain> (a public status page); only a `public` component is open without auth. */
    host: z.string().regex(DOMAIN).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    routes: z.array(z.string().regex(/^[a-z0-9-]+$/)).optional(),
    limits: limits.optional(),
})

const aliases = z.array(z.strictObject({ domain: z.string().regex(DOMAIN), deprecated: z.boolean().default(false) }))

/** Every addon field; which ones an addon carries decides its kind (addonKind). */
const addon = z.strictObject({
    on: z.union([z.string(), z.array(z.string())]).optional(),
    /** The catalog entry the addon is (ops/host-config/catalog): its install, limits, domains, auth, health, backup and monitor wiring. */
    use: z.string().regex(/^[a-z][a-z0-9-]{0,40}$/).optional(),
    /** A catalog addon that already runs on the host as this swarm service (`<stack>_<service>`): judged and routed, never deployed. */
    adopt: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,120}$/).optional(),
    domains,
    /** Brand names routed to the addon like its domains (registry.nivo.vn for a shared registry); `deprecated` ones are flagged by the plan. */
    aliases: aliases.optional(),
    edgeService: name.optional(),
    // stacks: swarm stacks the addon adopts
    stacks: z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}$/)).optional(),
    expose: z.string().regex(EXPOSE, "<service>:<port> of the addon's stack").optional(),
    // monitor: a stack of components; monitor-agent: the agents that ship to a monitor (shipTo: <host>/<addon>)
    stack: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}$/).optional(),
    /** The zone of an addon with several UIs: each exposed component is <component>.<domain>, one wildcard DNS record *.<domain>. */
    domain: z.string().regex(DOMAIN, "a domain name").optional(),
    components: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,40}$/), component).optional(),
    targets: z.array(name).optional(),
    /** The memory the whole monitor may take (12g); plan prints the components' limits against it and the host's memory. */
    budget: z.string().regex(MEMORY, "a size in m or g").optional(),
    shipTo: z.string().regex(/^[a-z][a-z0-9-]{0,40}\/[a-z][a-z0-9-]{0,40}$/, "<host>/<monitor addon>").optional(),
    // registry
    image: z.enum(["zot"]).optional(),
    data: z.string().regex(ABS_PATH).optional(),
    accounts: z.array(z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)).optional(),
    /** Per-app namespaces of a shared registry: <app>/** is pushed by the robot <app>-push and pulled by <app>-pull, nothing else. */
    namespaces: z.array(z.string().regex(/^[a-z][a-z0-9-]{0,25}$/)).optional(),
    /** The off-host copies of encrypted database dumps, per namespace: <namespace>/<repository> is written by the robot <namespace>-backup alone, which
     * can neither delete nor overwrite a copy, read by <namespace>-backup-read (a machine that only pulls copies holds that one), and is the one kind of repository the registry expires (keepDays, never fewer than the keepLast newest). */
    backups: z
        .array(
            z.strictObject({
                namespace: z.string().regex(/^[a-z][a-z0-9-]{0,24}$/),
                repository: z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/).default("db-backup"),
                keepDays: z.number().int().min(1).max(3650),
                keepLast: z.number().int().min(1).max(1000),
            }),
        )
        .min(1)
        .optional(),
    /** A bearer-only pull mirror: zot verifies an outside token service's JWTs (Docker token authentication) and holds no account; it goes with mirror:. */
    bearer: z
        .strictObject({
            /** The token endpoint clients are sent to by the 401 challenge. */
            realm: z.string().regex(/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~/-]*)?$/, "an https URL of the token service"),
            /** The service the challenge names and the audience a token must carry. */
            service: z.string().regex(DOMAIN, "a domain name"),
            /** The only iss a token may carry. */
            issuer: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.:/_-]{0,200}$/, "the token issuer"),
            /** The token service's public certificate (or bare public key) on the host, mounted read-only. */
            cert: z.string().regex(ABS_PATH),
        })
        .optional(),
    /** What a pull mirror serves: zot's sync extension copies <prefix> from a registry addon of this host, on demand and every poll, with one of its accounts. */
    mirror: z
        .strictObject({
            from: name,
            /** The host name of `from` the sync reaches over TLS (base.registry.starci.org): one of its domains. Its swarm name has an
             * underscore, which no image reference admits, so zot's sync could not parse it. */
            upstream: z.string().regex(DOMAIN, "a domain name"),
            account: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
            prefixes: z.array(z.string().regex(/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\/\*\*$/, "a repository prefix ending in /** (nivo/**)")).min(1),
            poll: z.string().regex(/^[1-9][0-9]*[smh]$/, "a duration: 5m, 30s, 1h").default("5m"),
        })
        .optional(),
    // runner
    runner: z.enum(["github"]).optional(),
    repos: z.array(z.string().regex(REPO, "<owner>/<name>")).optional(),
    labels: z.array(z.string().regex(LABEL)).optional(),
    count: z.number().int().min(1).max(16).optional(),
    pushTo: name.optional(),
    cache: z.string().regex(SIZE).optional(),
    runnerLimits: limits.optional(),
    // apps (k3s)
    apps: z.array(z.string().regex(/^[a-z][a-z0-9-]{0,40}$/)).optional(),
    namespace: name.optional(),
    release: name.optional(),
    // machines (libvirt)
    machines: z.record(name, machine).optional(),
    limits: limits.optional(),
})

const edge = z.strictObject({
    on: name,
    stack: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}$/),
    network: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,62}$/).default("edge"),
    entrypoint: z.string().regex(/^[a-z0-9]+$/).default("websecure"),
    certresolver: z.string().regex(/^[a-z0-9]+$/).default("le"),
})

const file = z.strictObject({
    host: name,
    ssh: z.string().regex(SSH_ALIAS, "an ssh destination or alias of this machine's ssh config"),
    publicIp: z.string().regex(IPV4, "an IPv4 address"),
    /** A shared host: nothing undeclared is ever touched (other stacks, a proxy, the firewall's other rules). */
    shared: z.boolean().default(true),
    /** The memory the host keeps free: apply refuses a plan whose new reservations would leave less available. */
    memoryFloor: z.string().regex(MEMORY, "a size in m or g").default("15g"),
    /** What the host's tooling may hold in all (the catalog's categories, the capped daemons and VMs): the plan prints the budget against it. */
    budgetTarget: z.string().regex(MEMORY, "a size in m or g").optional(),
    edge: edge.optional(),
    /** The root of the catalog's categories: each category is `*.<category>.<zone>`, each tool `<tool>.<category>.<zone>`. */
    zone: z.string().regex(DOMAIN, "a domain name").optional(),
    /** Per category: its ACTIVE tool (the one its aliases route to; the others install IDLE) and its brand aliases. */
    categories: z.record(z.string(), z.strictObject({ active: z.string().regex(/^[a-z][a-z0-9-]{0,40}$/).optional(), aliases: aliases.optional() })).optional(),
    platforms: z.record(name, platform),
    addons: z.record(name, addon),
})

export type DockerPlatform = z.infer<typeof dockerPlatform>
export type K3sPlatform = z.infer<typeof k3sPlatform>
export type LibvirtPlatform = z.infer<typeof libvirtPlatform>
export type Platform = z.infer<typeof platform>
export type PlatformKind = Platform["kind"]
export type Machine = z.infer<typeof machine>
export type Limits = z.infer<typeof limits>
export type EdgeConfig = z.infer<typeof edge>
export type Component = z.infer<typeof component>
type RawAddon = z.infer<typeof addon>

/** What an addon is, read from the fields it carries. */
export type AddonKind = "stacks" | "registry" | "runner" | "apps" | "machines" | "monitor" | "monitor-agent" | "catalog"

/** The platform kind (and for docker, swarm or not) each addon kind runs on. */
export const ADDON_PLATFORM: Readonly<Record<AddonKind, { readonly on: readonly { readonly kind: PlatformKind; readonly swarm?: boolean }[]; readonly what: string }>> = {
    stacks: { on: [{ kind: "docker", swarm: true }], what: "swarm stacks it adopts (stacks:)" },
    registry: { on: [{ kind: "docker", swarm: true }], what: "a registry swarm stack (image:)" },
    runner: { on: [{ kind: "docker", swarm: false }], what: "a CI runner plus BuildKit, plain containers (runner:)" },
    apps: { on: [{ kind: "k3s" }], what: "apps of a Helm release (apps:)" },
    machines: { on: [{ kind: "libvirt" }], what: "VM shells (machines:)" },
    monitor: { on: [{ kind: "docker", swarm: true }], what: "a monitoring swarm stack of components (components:)" },
    "monitor-agent": { on: [{ kind: "docker", swarm: true }, { kind: "k3s" }], what: "the agents that ship to a monitor (shipTo:)" },
    catalog: { on: [{ kind: "docker", swarm: true }, { kind: "docker", swarm: false }, { kind: "k3s" }], what: "a catalog entry (use:), on the platforms its entry lists" },
}

/** The words of a platform requirement: `docker with swarm: true`, `k3s`. */
const wantsText = (wants: (typeof ADDON_PLATFORM)[AddonKind]): string => wants.on.map((entry) => `${entry.kind}${entry.swarm === undefined ? "" : ` with swarm: ${String(entry.swarm)}`}`).join(" or ")

const KIND_FIELDS: Readonly<Record<Exclude<AddonKind, "catalog">, keyof RawAddon>> = { registry: "image", runner: "runner", apps: "apps", machines: "machines", stacks: "stacks", monitor: "components", "monitor-agent": "shipTo" }
const FIELDS_OF: Readonly<Record<AddonKind, readonly (keyof RawAddon)[]>> = {
    stacks: ["stacks", "expose"],
    monitor: ["stack", "domain", "components", "targets", "budget"],
    "monitor-agent": ["shipTo", "components", "namespace"],
    registry: ["image", "data", "accounts", "namespaces", "backups", "limits", "expose", "bearer", "mirror", "cache"],
    runner: ["runner", "repos", "labels", "count", "pushTo", "cache", "limits", "runnerLimits"],
    apps: ["apps", "namespace", "release"],
    machines: ["machines"],
    catalog: ["adopt", "limits"],
}
const COMMON_FIELDS: readonly (keyof RawAddon)[] = ["on", "use", "domains", "aliases", "edgeService"]

/** The robot that writes a namespace's backups. */
export const backupRobot = (namespace: string): string => `${namespace}-backup`
/** The robot that only reads them. */
export const backupReader = (namespace: string): string => `${namespace}-backup-read`

/** A registry's accounts: the declared ones, then a push and a pull robot per namespace, then the writing and the reading robot of each namespace's backups. */
export const registryAccounts = (addon: Pick<RawAddon, "accounts" | "namespaces" | "backups">): string[] => [
    ...(addon.accounts ?? []),
    ...(addon.namespaces ?? []).flatMap((ns) => [`${ns}-push`, `${ns}-pull`]),
    ...(addon.backups ?? []).flatMap((backup) => [backupRobot(backup.namespace), backupReader(backup.namespace)]),
]

/** One addon, resolved: its kind, its one platform, and its fields with their defaults. */
export interface Addon extends Omit<RawAddon, "on" | "domains"> {
    readonly name: string
    readonly kind: AddonKind
    readonly on: string
    readonly domains: readonly string[]
    /** The catalog entry of `use:`, resolved. */
    readonly entry?: CatalogEntry
    /** Whether it is its category's ACTIVE tool, IDLE beside it, or alone in its category (no active named): the aliases follow the active one. */
    readonly role?: "active" | "idle" | "alone"
}

/** A validated host file. */
export interface HostConfig {
    readonly file: string
    readonly host: string
    readonly ssh: string
    readonly publicIp: string
    readonly shared: boolean
    readonly memoryFloor: string
    readonly budgetTarget?: string | undefined
    readonly edge: EdgeConfig | undefined
    readonly platforms: Readonly<Record<string, Platform>>
    readonly addons: readonly Addon[]
    /** The root of the catalog's category zones (`starci.org`). */
    readonly zone: string | undefined
    /** Each category's active tool and aliases, as declared. */
    readonly categories: Readonly<Record<string, { readonly active?: string | undefined; readonly aliases?: readonly { readonly domain: string; readonly deprecated: boolean }[] | undefined }>>
    /** The catalog the file was read against. */
    readonly catalog: Catalog
}

/** The size in MiB of `8Gi`, `512Mi`, `1Ti`, `2g`, `512m`. */
export const mebibytes = (size: string): number => {
    const match = /^([0-9]+)(Mi|Gi|Ti|m|g)$/.exec(size)
    if (match === null) return Number.NaN
    const scale: Readonly<Record<string, number>> = { Mi: 1, m: 1, Gi: 1024, g: 1024, Ti: 1024 * 1024 }
    return Number(match[1]) * (scale[match[2] ?? ""] ?? Number.NaN)
}

const FIELD_KINDS = Object.keys(KIND_FIELDS) as Exclude<AddonKind, "catalog">[]

/** The kind a catalog entry makes: a slice-1 kind its install names (zot is a registry), else `catalog`. */
const catalogKind = (entryValue: CatalogEntry): AddonKind => (entryValue.install.by === "provider" ? entryValue.install.kind : "catalog")

// use names a catalog entry, whose kind joins the kinds its fields make (zot's registry fields make the same kind); shipTo makes an agent,
// whose optional components name the agents it runs; components alone make a monitor.
const kindOf = (raw: RawAddon, entryValue: CatalogEntry | undefined): AddonKind[] => {
    const byFields: AddonKind[] = raw.shipTo !== undefined ? ["monitor-agent", ...FIELD_KINDS.filter((kind) => kind !== "monitor-agent" && kind !== "monitor" && raw[KIND_FIELDS[kind]] !== undefined)] : FIELD_KINDS.filter((kind) => raw[KIND_FIELDS[kind]] !== undefined)
    return entryValue === undefined ? byFields : [...new Set<AddonKind>([catalogKind(entryValue), ...byFields])]
}

/** The platform names of a catalog entry's platform kinds: `swarm` is docker with swarm, `docker` docker without, `k3s` k3s. */
const fitsCatalog = (entryValue: CatalogEntry, target: Platform): boolean => entryValue.platforms.some((p) => (p === "k3s" ? target.kind === "k3s" : target.kind === "docker" && target.swarm === (p === "swarm")))

/** The categories of every entry a host uses: an addon's `use:`, and a monitor addon's components the catalog knows. */
export const usedEntries = (addons: readonly Pick<Addon, "entry" | "components" | "name" | "stack">[], catalog: Catalog): { readonly entry: CatalogEntry; readonly addon: string; readonly component?: string }[] => [
    ...addons.flatMap((entry) => (entry.entry === undefined ? [] : [{ entry: entry.entry, addon: entry.name }])),
    ...addons.flatMap((entry) =>
        Object.keys(entry.components ?? {}).flatMap((componentName) => {
            const known = componentEntry(catalog, entry.stack ?? entry.name, componentName)
            return known === undefined ? [] : [{ entry: known, addon: entry.name, component: componentName }]
        }),
    ),
]

/** The catalog rules: an id used once, its requirements used, a zone for its hosts, each category's active tool used; each catalog addon gets its role and the tool hosts it is reached at (its derived host, its category's aliases when active). */
const checkCatalog = (doc: z.infer<typeof file>, addons: readonly Addon[], catalog: Catalog): { readonly problems: HostConfigProblem[]; readonly addons: Addon[] } => {
    const problems: HostConfigProblem[] = []
    const used = usedEntries(addons, catalog)
    const byId = new Map<string, string[]>()
    for (const item of used) byId.set(item.entry.id, [...(byId.get(item.entry.id) ?? []), item.component === undefined ? item.addon : `${item.addon}.components.${item.component}`])
    for (const [id, owners] of byId) if (owners.length > 1) problems.push({ code: "HOST_CATALOG_TWICE", at: "addons", message: `${id} is used by ${owners.join(" and ")}; a host runs a catalog tool once` })
    for (const item of used) {
        for (const required of item.entry.requires ?? []) {
            if (!byId.has(required)) problems.push({ code: "HOST_CATALOG_REQUIRES", at: `addons.${item.addon}`, message: `${item.entry.id} needs ${required} on the same host: add an addon with use: ${required}` })
        }
    }
    const withHosts = addons.filter((entry) => entry.entry?.ui !== undefined || (entry.entry?.doors ?? []).length > 0)
    if (withHosts.length > 0 && doc.zone === undefined) problems.push({ code: "HOST_CATALOG_ZONE", at: "zone", message: `${withHosts.map((entry) => entry.name).join(", ")} have UIs: name the root of the category zones (zone: starci.org), each tool is <tool>.<category>.<zone>` })
    const categories = doc.categories ?? {}
    for (const [category, declared] of Object.entries(categories)) {
        if (!(CATEGORIES as readonly string[]).includes(category)) {
            problems.push({ code: "HOST_CATEGORY_UNKNOWN", at: `categories.${category}`, message: `${category} is no category (${CATEGORIES.join(", ")})` })
            continue
        }
        if (declared.active !== undefined) {
            const activeEntry = catalog.entries[declared.active]
            if (activeEntry?.category !== category) problems.push({ code: "HOST_CATEGORY_ACTIVE", at: `categories.${category}.active`, message: `${declared.active} is no tool of the ${category} category` })
            else if (!byId.has(declared.active)) problems.push({ code: "HOST_CATEGORY_ACTIVE", at: `categories.${category}.active`, message: `${declared.active} is the active ${category} tool but no addon uses it` })
        } else if ((declared.aliases ?? []).length > 0) problems.push({ code: "HOST_CATEGORY_ACTIVE", at: `categories.${category}`, message: "aliases route to the category's active tool: name it (active: <tool>)" })
    }
    const resolved = addons.map((entry): Addon => {
        if (entry.entry === undefined) return entry
        const declared = categories[entry.entry.category]
        const role = declared?.active === undefined ? "alone" : declared.active === entry.entry.id ? "active" : "idle"
        const aliasDomains = role === "active" ? (declared?.aliases ?? []).map((alias) => alias.domain) : []
        // A slice-1 kind (zot) is reached at its derived tool host like at its declared domains; a generic catalog addon's hosts are derived by catalogHosts.
        const derived = entry.kind !== "catalog" && entry.entry.ui !== undefined && doc.zone !== undefined ? [toolHost(catalog, entry.entry, doc.zone)] : []
        return { ...entry, role, domains: [...new Set([...entry.domains, ...derived, ...(entry.kind === "catalog" ? [] : aliasDomains)])] }
    })
    return { problems, addons: resolved }
}

/** One host name of a catalog addon: its tool host, a door of it, or a category alias when it is active; with where it lands and who guards it. */
export interface CatalogHost {
    readonly host: string
    readonly service: string
    readonly namespace?: string
    readonly port: number
    readonly auth: "app" | "basic" | "public"
    readonly scheme: "http" | "h2c"
    readonly alias: boolean
}

/** The host names of a generic catalog addon (kind catalog); a slice-1 kind (zot) carries them in its domains instead. */
export const catalogHosts = (config: Pick<HostConfig, "zone" | "categories" | "catalog">, addon: Pick<Addon, "kind" | "entry" | "role" | "name">): CatalogHost[] => {
    const entryValue = addon.entry
    if (entryValue === undefined || addon.kind !== "catalog" || config.zone === undefined) return []
    const fill = (text: string): string => text.replaceAll("{{addon}}", addon.name)
    const zone = categoryZone(config.catalog, entryValue.category, config.zone)
    const hosts: CatalogHost[] = []
    if (entryValue.ui !== undefined) {
        const ui = entryValue.ui
        const base = { service: fill(ui.service), ...(ui.namespace === undefined ? {} : { namespace: ui.namespace }), port: ui.port, auth: ui.auth, scheme: "http" as const }
        hosts.push({ ...base, host: toolHost(config.catalog, entryValue, config.zone), alias: false })
        if (addon.role === "active") for (const alias of config.categories[entryValue.category]?.aliases ?? []) hosts.push({ ...base, host: alias.domain, alias: true })
    }
    for (const door of entryValue.doors ?? []) hosts.push({ host: `${door.name}.${zone}`, service: fill(door.service), port: door.port, auth: door.auth, scheme: door.scheme, alias: false })
    return hosts
}

/** The cross-field rules a schema cannot state: one platform per addon, the kind fits it, names resolve, nothing claimed twice. */
const crossCheck = (doc: z.infer<typeof file>, fileName: string, catalog: Catalog): { readonly problems: HostConfigProblem[]; readonly addons: Addon[] } => {
    const problems: HostConfigProblem[] = []
    const add = (code: HostConfigCode, at: string, message: string): void => {
        problems.push({ code, at, message })
    }
    if (fileName !== `${doc.host}.yaml`) add("HOST_CONFIG_NAME_MISMATCH", "host", `the file is ${fileName} but names host ${doc.host}; a host file is <host>.yaml`)
    const dockers = Object.entries(doc.platforms).filter((entry): entry is [string, DockerPlatform] => entry[1].kind === "docker")
    const swarms = dockers.filter(([, p]) => p.swarm)
    if (swarms.length > 1) add("HOST_SWARM_TWICE", "platforms", `${swarms.map(([n]) => n).join(" and ")} are both swarm: one host runs one swarm; split by declaring the platform on another host's file`)
    const defaults = dockers.filter(([, p]) => p.socket === undefined)
    if (defaults.length > 1) add("HOST_DOCKER_DEFAULT_TWICE", "platforms", `${defaults.map(([n]) => n).join(" and ")} both name the host's own daemon (no socket); a second daemon names its socket and dataRoot`)
    for (const [platformName, p] of dockers) {
        if (p.socket === undefined) continue
        if (p.dataRoot === undefined) add("HOST_CONFIG_INVALID", `platforms.${platformName}.dataRoot`, "a daemon of its own (socket:) names its dataRoot")
        if (p.rootless === false) add("HOST_DOCKER_SECOND_ROOTFUL", `platforms.${platformName}.rootless`, "a second daemon on a host runs rootless: a rootful one would fight the host daemon over its bridge and iptables")
        if (p.swarm) add("HOST_SWARM_TWICE", `platforms.${platformName}.swarm`, "only the host's own daemon is a swarm; a daemon of its own runs swarm: false")
    }
    if (doc.edge !== undefined) {
        const edgePlatform = doc.platforms[doc.edge.on]
        if (edgePlatform?.kind !== "docker" || !edgePlatform.swarm) add("HOST_EDGE_PLATFORM", "edge.on", `the edge stack runs on a docker platform with swarm: true; ${doc.edge.on} is not one`)
    }
    const addons: Addon[] = []
    for (const [addonName, raw] of Object.entries(doc.addons)) {
        const at = `addons.${addonName}`
        const entryValue = raw.use === undefined ? undefined : catalog.entries[raw.use]
        if (raw.use !== undefined && entryValue === undefined) {
            add("HOST_CATALOG_UNKNOWN", `${at}.use`, `${raw.use} is no entry of the catalog (${catalog.dir}); \`starci host catalog\` lists them`)
            continue
        }
        const kinds = kindOf(raw, entryValue)
        const kind = kinds.length === 1 ? kinds[0] : undefined
        if (kind === undefined) {
            add("HOST_ADDON_KIND_UNKNOWN", at, kinds.length === 0 ? `the addon says what it is by use: <catalog id> or one of ${Object.values(KIND_FIELDS).join(", ")}` : `the addon is ${kinds.join(" and ")} at once; one addon is one function`)
            continue
        }
        const foreign = (Object.keys(raw) as (keyof RawAddon)[]).filter((field) => raw[field] !== undefined && !COMMON_FIELDS.includes(field) && !FIELDS_OF[kind].includes(field) && !(field === "domains" && raw.domains.length === 0))
        if (foreign.length > 0) add("HOST_ADDON_KIND_MISMATCH", at, `${foreign.join(", ")} ${foreign.length === 1 ? "is" : "are"} no field of a ${kind} addon (${FIELDS_OF[kind].join(", ")})`)
        if (raw.on === undefined) {
            add("HOST_ADDON_PLATFORM_MISSING", `${at}.on`, `every addon names the ONE platform it runs on with on: <platform> (${Object.keys(doc.platforms).join(", ")})`)
            continue
        }
        if (Array.isArray(raw.on)) {
            add("HOST_ADDON_PLATFORM_MULTIPLE", `${at}.on`, `an addon runs on exactly one platform; it names ${raw.on.length === 0 ? "none" : raw.on.join(", ")}: split it into one addon per platform`)
            continue
        }
        const target = doc.platforms[raw.on]
        if (target === undefined) {
            add("HOST_ADDON_PLATFORM_UNKNOWN", `${at}.on`, `${raw.on} is no platform of this host (${Object.keys(doc.platforms).join(", ") || "none declared"})`)
            continue
        }
        if (entryValue !== undefined && !fitsCatalog(entryValue, target)) {
            add("HOST_CATALOG_PLATFORM", `${at}.on`, `${entryValue.id} runs on ${entryValue.platforms.join(" or ")}; ${raw.on} is ${target.kind}${target.kind === "docker" ? ` with swarm: ${String(target.swarm)}` : ""}`)
        }
        if (entryValue?.install.by === "owner-verb" && Object.values(doc.addons).some((other) => other.stack === (entryValue.install as { stack: string }).stack && other.components !== undefined)) {
            add("HOST_CATALOG_COMPONENT", `${at}.use`, `${entryValue.id} is a component of the ${(entryValue.install as { stack: string }).stack} stack this file's monitor addon adopts: list it under that addon's components instead`)
        }
        if (raw.adopt !== undefined && entryValue?.install.by !== "stack") add("HOST_CONFIG_INVALID", `${at}.adopt`, "only a catalog entry installed as a swarm stack can be adopted from a running service")
        const wants = ADDON_PLATFORM[kind]
        if (!wants.on.some((entry) => entry.kind === target.kind && (entry.swarm === undefined || (target.kind === "docker" && target.swarm === entry.swarm)))) {
            add("HOST_ADDON_KIND_MISMATCH", `${at}.on`, `a ${kind} addon (${wants.what}) runs on ${wantsText(wants)}; ${raw.on} is ${target.kind}${target.kind === "docker" ? ` with swarm: ${String(target.swarm)}` : ""}`)
        }
        if (kind === "monitor") {
            if (raw.stack === undefined) add("HOST_CONFIG_INVALID", `${at}.stack`, "a monitor addon names the swarm stack its components run in")
            const exposed = Object.entries(raw.components ?? {}).filter(([, c]) => c.expose)
            if (exposed.length > 0 && raw.domain === undefined) add("HOST_CONFIG_INVALID", `${at}.domain`, `${exposed.map(([n]) => n).join(", ")} ${exposed.length === 1 ? "is" : "are"} exposed: name the addon's zone (domain: ${addonName}.<zone>), each UI is <component>.<domain>`)
            if (raw.domains.length > 0) add("HOST_ADDON_DOMAIN_NAME", `${at}.domains`, "an addon with several UIs owns one zone (domain:) and derives <component>.<domain>; it lists no domains")
        }
        if (raw.domain !== undefined && !raw.domain.startsWith(`${addonName}.`)) add("HOST_ADDON_DOMAIN_NAME", `${at}.domain`, `an addon's zone is <addon>.<zone>: ${raw.domain} does not start with ${addonName}.`)
        if (kind === "monitor-agent" && raw.shipTo?.split("/")[0] === doc.host) {
            const central = doc.addons[raw.shipTo.split("/")[1] ?? ""]
            if (central?.components === undefined) add("HOST_ADDON_REF_UNKNOWN", `${at}.shipTo`, `${raw.shipTo} is no monitor addon of this host`)
        }
        if (kind === "registry" && raw.image === undefined && entryValue === undefined) add("HOST_ADDON_KIND_UNKNOWN", `${at}.image`, "a registry addon names its image (zot) or use: zot")
        if (kind === "registry" && raw.mirror === undefined && (raw.data === undefined || registryAccounts(raw).length === 0)) add("HOST_CONFIG_INVALID", at, "a registry addon names its data folder and at least one account or namespace")
        if (kind === "registry" && (raw.bearer === undefined) !== (raw.mirror === undefined)) add("HOST_CONFIG_INVALID", at, "a pull mirror is bearer-only: bearer: and mirror: go together")
        if (kind === "registry" && raw.mirror === undefined && raw.cache !== undefined) add("HOST_ADDON_KIND_MISMATCH", `${at}.cache`, "cache is the disk a pull mirror (mirror:) may fill; a registry of its own has none")
        for (const [index, backup] of (kind === "registry" ? (raw.backups ?? []) : []).entries()) {
            if (!(raw.namespaces ?? []).includes(backup.namespace)) add("HOST_ADDON_REF_UNKNOWN", `${at}.backups.${String(index)}`, `${backup.namespace} is no namespace of this registry (${(raw.namespaces ?? []).join(", ") || "none declared"})`)
            if ((raw.backups ?? []).findIndex((other) => other.namespace === backup.namespace) !== index) add("HOST_CONFIG_INVALID", `${at}.backups.${String(index)}`, `${backup.namespace} declares its backups twice; one robot writes one repository`)
            for (const robot of [backupRobot(backup.namespace), backupReader(backup.namespace)].filter((entry) => (raw.accounts ?? []).includes(entry))) add("HOST_CONFIG_INVALID", `${at}.accounts`, `${robot} is a robot of the backups of ${backup.namespace}; an account of that name would read and write more`)
        }
        if (kind === "registry" && raw.mirror !== undefined) {
            if (registryAccounts(raw).length > 0) add("HOST_CONFIG_INVALID", at, "a pull mirror holds no account: its clients bring the bearer token's grants (drop accounts: and namespaces:)")
            if (raw.data === undefined || raw.cache === undefined) add("HOST_CONFIG_INVALID", at, "a pull mirror names its own data folder and the disk it may fill (data:, cache:)")
            const from = doc.addons[raw.mirror.from]
            if (from === undefined || (from.image === undefined && from.use !== "zot") || from.mirror !== undefined) add("HOST_ADDON_REF_UNKNOWN", `${at}.mirror.from`, `${raw.mirror.from} is no registry addon of its own on this host`)
            else {
                if (!registryAccounts(from).includes(raw.mirror.account)) add("HOST_ADDON_REF_UNKNOWN", `${at}.mirror.account`, `${raw.mirror.account} is no account of ${raw.mirror.from} (${registryAccounts(from).join(", ")})`)
                if (from.on !== raw.on) add("HOST_CONFIG_INVALID", `${at}.on`, `a pull mirror reaches ${raw.mirror.from} over the swarm network: it runs on ${String(from.on)} too`)
                const theirs = from.data ?? ""
                if (raw.data !== undefined && (raw.data === theirs || raw.data.startsWith(`${theirs}/`) || raw.data === `${theirs}.accounts` || theirs.startsWith(`${raw.data}/`))) add("HOST_CONFIG_INVALID", `${at}.data`, `a pull mirror keeps its own storage: ${raw.data} overlaps ${raw.mirror.from}'s ${theirs}`)
            }
        }
        if (kind === "runner" && (raw.repos === undefined || raw.repos.length === 0)) add("HOST_CONFIG_INVALID", `${at}.repos`, "a runner addon names the repositories it registers to (<owner>/<name>)")
        if (kind === "runner" && raw.limits === undefined) add("HOST_CONFIG_INVALID", `${at}.limits`, "a runner addon is capped: limits { cpus, memory }")
        if (kind === "apps" && (raw.namespace === undefined || raw.release === undefined)) add("HOST_CONFIG_INVALID", at, "an apps addon names the namespace and the Helm release its apps run in")
        if (kind === "stacks" && raw.domains.length > 0 && raw.expose === undefined) add("HOST_CONFIG_INVALID", `${at}.expose`, "a stacks addon with domains names the <service>:<port> its domains reach")
        // An alias is served like a domain: the edge routes it to the addon, the duplicate check claims it.
        addons.push({ ...raw, domains: [...raw.domains, ...(raw.aliases ?? []).map((alias) => alias.domain)], name: addonName, kind, on: raw.on, ...(entryValue === undefined ? {} : { entry: entryValue }) })
    }
    const catalogProblems = checkCatalog(doc, addons, catalog)
    for (const problem of catalogProblems.problems) add(problem.code, problem.at, problem.message)
    addons.splice(0, addons.length, ...catalogProblems.addons)
    const names = new Set(addons.map((entry) => entry.name))
    for (const entry of addons) {
        for (const ref of [...(entry.targets ?? []), ...(entry.pushTo === undefined ? [] : [entry.pushTo])]) {
            if (!names.has(ref)) add("HOST_ADDON_REF_UNKNOWN", `addons.${entry.name}`, `${ref} is no addon of this host`)
        }
        const source = entry.mirror === undefined ? undefined : addons.find((other) => other.name === entry.mirror?.from)
        if (entry.mirror !== undefined && source !== undefined && !source.domains.includes(entry.mirror.upstream)) add("HOST_ADDON_REF_UNKNOWN", `addons.${entry.name}.mirror.upstream`, `${entry.mirror.upstream} is no domain of ${source.name} (${source.domains.join(", ")})`)
        if (entry.pushTo !== undefined && addons.find((other) => other.name === entry.pushTo)?.mirror !== undefined) add("HOST_ADDON_REF_UNKNOWN", `addons.${entry.name}.pushTo`, `${entry.pushTo} is a pull mirror; nothing pushes to it`)
        if (entry.pushTo !== undefined && addons.find((other) => other.name === entry.pushTo)?.kind !== "registry") add("HOST_ADDON_REF_UNKNOWN", `addons.${entry.name}.pushTo`, `${entry.pushTo} is no registry addon`)
    }
    const owners = new Map<string, string>()
    const ports = new Map<number, string>()
    for (const entry of addons) {
        const claims = [...entry.domains.map((domain) => [domain, entry.name] as const), ...exposedHosts(entry).map(({ host }) => [host, entry.name] as const), ...catalogHosts({ zone: doc.zone, categories: doc.categories ?? {}, catalog }, entry).map(({ host }) => [host, entry.name] as const), ...Object.entries(entry.machines ?? {}).flatMap(([machineName, m]) => m.domains.map((domain) => [domain, `${entry.name}.${machineName}`] as const))]
        for (const [domain, owner] of claims) {
            const before = owners.get(domain)
            if (before !== undefined) add("HOST_DOMAIN_TWICE", `addons.${entry.name}`, `${domain} is claimed by ${before} and ${owner}; a domain follows exactly one addon`)
            owners.set(domain, owner)
        }
        for (const [machineName, m] of Object.entries(entry.machines ?? {})) {
            const before = ports.get(m.ssh)
            if (before !== undefined) add("HOST_SSH_PORT_TWICE", `addons.${entry.name}.machines.${machineName}.ssh`, `port ${String(m.ssh)} is forwarded to ${before} already`)
            ports.set(m.ssh, machineName)
            if (m.net === "isolated" && m.bridge === undefined) add("HOST_CONFIG_INVALID", `addons.${entry.name}.machines.${machineName}.bridge`, "an isolated machine names the bridge of its own network")
        }
    }
    return { problems, addons }
}

/** The ports of the monitoring components the plan knows; another component names its port. */
export const COMPONENT_PORTS: Readonly<Record<string, number>> = { grafana: 3000, prometheus: 9090, alertmanager: 9093, loki: 3100, tempo: 3200, pyroscope: 4040, victoriametrics: 8428, ingest: 8080, gatus: 8080, glitchtip: 8000, opencost: 9090 }

/** Who guards an exposed component the file does not say: Grafana its own login, the ingest gateway itself (it checks every push's token at
 * its app's verify URL, ops/vps/monitor/ingest.yaml; a basic-auth in front would refuse the installs' Bearer tokens), else the edge basic-auth. */
const defaultAuth = (componentName: string): "basic" | "app" | "public" => (componentName === "grafana" ? "app" : componentName === "ingest" ? "public" : "basic")

/** The derived host names of an addon's exposed components: `<component>.<domain>`, with the port and who guards it. */
export const exposedHosts = (addon: Pick<Addon, "domain" | "components">): { readonly component: string; readonly host: string; readonly port: number; readonly auth: "basic" | "app" | "public" }[] =>
    addon.domain === undefined
        ? []
        : Object.entries(addon.components ?? {})
              .filter(([, c]) => c.expose)
              .map(([componentName, c]) => ({ component: componentName, host: c.host ?? `${componentName}.${addon.domain ?? ""}`, port: c.port ?? COMPONENT_PORTS[componentName] ?? 80, auth: c.auth ?? defaultAuth(componentName) }))

/** Parses and validates one host file's text; refuses with every problem at once. */
export const parseHostConfig = (text: string, filePath: string, catalog: Catalog = defaultCatalog()): HostConfig => {
    let raw: unknown
    try {
        raw = parse(text)
    } catch (error: unknown) {
        throw new HostConfigError(filePath, [{ code: "HOST_CONFIG_UNREADABLE", at: "(file)", message: error instanceof Error ? error.message : String(error) }])
    }
    const parsed = file.safeParse(raw)
    if (!parsed.success) {
        throw new HostConfigError(filePath, parsed.error.issues.map((issue) => ({ code: "HOST_CONFIG_INVALID" as const, at: issue.path.join(".") || "(root)", message: issue.message })))
    }
    const { problems, addons } = crossCheck(parsed.data, basename(filePath), catalog)
    if (problems.length > 0) throw new HostConfigError(filePath, problems)
    const doc = parsed.data
    return { file: filePath, host: doc.host, ssh: doc.ssh, publicIp: doc.publicIp, shared: doc.shared, memoryFloor: doc.memoryFloor, budgetTarget: doc.budgetTarget, edge: doc.edge, platforms: doc.platforms, addons, zone: doc.zone, categories: doc.categories ?? {}, catalog }
}

/** The host file of `<app>/.starcistacks/hosts/<host>.yaml`. */
export const hostConfigPath = (appDir: string, host: string): string => join(appDir, ".starcistacks", "hosts", `${host}.yaml`)

/** Loads `<app>/.starcistacks/hosts/<host>.yaml`, or the file `--file` names. */
export const loadHostConfig = (appDir: string, host: string, explicit?: string, catalog?: Catalog): HostConfig => {
    if (!NAME.test(host)) throw new HostConfigError(host, [{ code: "HOST_CONFIG_INVALID", at: "(argument)", message: `${host} is no host name` }])
    const path = explicit ?? hostConfigPath(appDir, host)
    if (!existsSync(path)) throw new HostConfigError(path, [{ code: "HOST_CONFIG_MISSING", at: "(file)", message: `no host file; declare the machine in .starcistacks/hosts/${host}.yaml (contexts/harness/host-config.md)` }])
    return parseHostConfig(readFileSync(path, "utf8"), path, catalog)
}

/** The addons running on one platform. */
export const addonsOn = (config: HostConfig, platformName: string): readonly Addon[] => config.addons.filter((entry) => entry.on === platformName)
