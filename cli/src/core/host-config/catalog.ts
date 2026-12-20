import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { locateOps } from "../config/ops.js"

/**
 * The addon catalog of host files (contexts/harness/host-config.md "The addon catalog"): a library of ready-made, pinned addon definitions in
 * ops/host-config/catalog/<category>.yaml, one file per category. A host file picks an entry with `use: <id>` on an addon; an entry nothing
 * picks is not installed. Each category owns the wildcard `*.<category>.<zone>` and each tool with a UI is `<id>.<category>.<zone>`; the
 * host file's `categories.<category>.active` names the live tool of a category whose tools would fight, and the others install IDLE (on,
 * reachable, monitored, carrying no live traffic: the category's brand aliases route only to the active one). This module owns the
 * catalog's shape and its lookups; providers/catalog.ts renders and plans an entry.
 */

/** The 13 categories, in the order the plan prints them. */
export const CATEGORIES = ["manage", "ci", "cd", "registry", "git", "secrets", "auth", "monitor", "logs", "backup", "data", "security", "status"] as const
export type Category = (typeof CATEGORIES)[number]

const ID = /^[a-z][a-z0-9-]{0,40}$/
const SIZE = /^[1-9][0-9]*[mg]$/
const PIN = /^[a-z0-9][a-z0-9._-]*$/
const FILE_NAME = /^[a-z][a-z0-9._-]*$/
/** A name that may carry the addon's name: `{{addon}}-server`. */
const TEMPLATED = /^(?:[a-z0-9-]|\{\{addon\}\})+$/

/** Where an entry runs: a swarm stack, plain containers of a docker daemon that is no swarm, or a k3s cluster. */
export const CATALOG_PLATFORMS = ["swarm", "docker", "k3s"] as const
export type CatalogPlatform = (typeof CATALOG_PLATFORMS)[number]

const limits = z.strictObject({ cpus: z.number().positive().max(64), memory: z.string().regex(SIZE, "a size in m or g (256m, 2g)") })
const image = z.strictObject({ image: z.string().regex(/^[a-z0-9._/-]+$/, "a repository without tag"), pin: z.string().regex(PIN, "a key of contexts/stack/pins.yaml images") })

/** One container of a stack or of a containers install: a compose-like service, rendered with the addon's names and limits. */
const service = z.strictObject({
    image,
    command: z.array(z.string()).optional(),
    entrypoint: z.array(z.string()).optional(),
    environment: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string()).optional(),
    /** Compose short volume syntax: `name:/path` is a named volume of the addon (`<addon>_<name>`), `/host/path:/path[:ro]` a bind. */
    volumes: z.array(z.string().regex(/^(?:[^\s:]+:\/[^\s:]*(?::ro)?|\{\{backupBinds\}\})$/, "name:/path, /host:/path[:ro], or {{backupBinds}}")).optional(),
    /** The entry's secrets this service reads, each mounted as a file at the given path. */
    secrets: z.record(z.string().regex(FILE_NAME), z.string().regex(/^\//)).optional(),
    /** The entry's files this service reads, each mounted at the given path (a swarm config named by its content). */
    files: z.record(z.string().regex(/^[a-z][a-z0-9._-]*$/), z.string().regex(/^\//)).optional(),
    mode: z.enum(["replicated", "global"]).default("replicated"),
    capAdd: z.array(z.string().regex(/^[A-Z_]+$/)).optional(),
    user: z.string().regex(/^[0-9a-z:]+$/).optional(),
    /** Reached by other services of the stack only (an internal database); a service with neither ui nor scrape needs no shared network. */
    internal: z.boolean().default(false),
    limits,
})
export type CatalogService = z.infer<typeof service>

/** A secret the entry reads, kept on the target only (a root-only file under /etc/starci-host/<addon>/, never printed, never in an argv):
 * generated there once; sealed by the owner (`needs-seal` until then, unless optional); the same secret of the addon using another entry;
 * a file of the entry rendered there with the other secrets filled in; a file the host already holds; or another secret under a key. `key`
 * is its key in the Kubernetes Secret `<addon>-<name>` a k3s entry reads (default `value`). */
const secret = z.union([
    z.strictObject({ generate: z.enum(["password", "hex32", "base64-32"]), key: z.string().optional() }),
    z.strictObject({ seal: z.string().min(1), example: z.string().optional(), /** The value an install test seals in its throwaway sandbox (default: a fixed dummy). */ test: z.string().optional(), optional: z.boolean().default(false), command: z.string().optional(), key: z.string().optional() }),
    z.strictObject({ from: z.string().regex(ID) }),
    z.strictObject({ template: z.string().regex(/^[a-z][a-z0-9._-]*$/) }),
    z.strictObject({ host: z.string().regex(/^\/[A-Za-z0-9._/-]+$/), keys: z.record(z.string(), z.string()).optional() }),
    z.strictObject({ copy: z.string().regex(ID), key: z.string().min(1) }),
])
export type CatalogSecret = z.infer<typeof secret>

const install = z.discriminatedUnion("by", [
    /** A swarm stack `<addon>` of the entry's services, deployed whole and judged by its render label. */
    z.strictObject({ by: z.literal("stack"), services: z.record(z.string().regex(ID), service) }),
    /** Plain capped containers `<addon>-<name>` of a docker daemon that is no swarm (CI agents that need a daemon of their own). */
    z.strictObject({ by: z.literal("containers"), services: z.record(z.string().regex(ID), service) }),
    /** A Helm chart installed by k3s's own Helm controller (a HelmChart object): no helm binary, judged by the chart version and render. */
    z.strictObject({ by: z.literal("helm"), repo: z.url(), chart: z.string().regex(ID), version: z.string().regex(/^v?[0-9]+\.[0-9]+\.[0-9]+$/), values: z.record(z.string(), z.unknown()).default({}), /** The namespace the release must run in when the chart fixes one (Rancher: cattle-system); default the addon's name. */ namespace: z.string().regex(ID).optional() }),
    /** Release manifests applied with kubectl, each checked against its sha256 on the target before it is applied. */
    z.strictObject({ by: z.literal("manifest"), version: z.string(), /** The namespaces its manifests make (judged as its own, never as strangers). */ namespaces: z.array(z.string().regex(ID)).optional(), manifests: z.array(z.strictObject({ url: z.url(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })).min(1) }),
    /** One of the host-file kinds of slice 1 (the zot registry, the GitHub runner plus BuildKit): the addon carries that kind's fields. */
    z.strictObject({ by: z.literal("provider"), kind: z.enum(["registry", "runner"]) }),
    /** A component of a stack another verb owns (`starci vps monitor up`, `starci vps ci up`): adopted and judged, never deployed here. */
    z.strictObject({ by: z.literal("owner-verb"), verb: z.string().min(1), stack: z.string().regex(ID), service: z.string().regex(ID), image: z.strictObject({ image: z.string().min(1), pin: z.string().regex(PIN) }).optional(), toggle: z.string().min(1) }),
    /** Nothing to install: the harness's own practice (its own apply verb, the owner's sealed secrets). */
    z.strictObject({ by: z.literal("builtin"), note: z.string().min(1) }),
    /** Served by another entry the host uses (gitea's package registry). */
    z.strictObject({ by: z.literal("part-of"), use: z.string().regex(ID), port: z.number().int().min(1).max(65535) }),
])
export type CatalogInstall = z.infer<typeof install>

/** How a tool with a UI signs people in when its host picks Keycloak as the auth tool (`categories.auth.active: keycloak`; contexts/harness/host-config.md
 * "Sign-in through Keycloak"): `oidc` its own OIDC login against a client of its own in the realm `ops` (`callback`: the redirect path on its
 * host), `proxy` no login of its own, so an oauth2-proxy of its own client guards it at the edge (`group`: the components of one addon that share
 * a client), `own` it keeps its own login or the edge basic-auth even then (a forge login, a registry API docker clients reach with basic
 * credentials), `self` it is the sign-in machinery itself. A host that does not pick Keycloak ignores it. */
const sso = z.discriminatedUnion("mode", [
    z.strictObject({ mode: z.literal("oidc"), callback: z.string().regex(/^\/[A-Za-z0-9._/-]*$/, "a path on the tool host") }),
    z.strictObject({ mode: z.literal("proxy"), group: z.string().regex(ID).optional() }),
    z.strictObject({ mode: z.literal("own"), why: z.string().min(1) }),
    z.strictObject({ mode: z.literal("self") }),
])
export type CatalogSso = z.infer<typeof sso>

const entry = z.strictObject({
    title: z.string().min(1),
    why: z.string().min(1),
    platforms: z.array(z.enum(CATALOG_PLATFORMS)).min(1),
    install,
    /** The UI or API: the service (a stack service, a container, or the Kubernetes Service of the release) and port the tool host reaches; who guards it. */
    ui: z.strictObject({ service: z.string().regex(TEMPLATED), namespace: z.string().regex(ID).optional(), port: z.number().int().min(1).max(65535), auth: z.enum(["app", "basic", "public"]) }).optional(),
    /** Further host names of the tool, `<name>.<category zone>` (an agent's gRPC door): h2c when the backend speaks HTTP/2 in the clear. */
    /** How its UI signs in when the host picks Keycloak; every UI that is not public declares it. */
    sso: sso.optional(),
    doors: z.array(z.strictObject({ name: z.string().regex(ID), service: z.string().regex(TEMPLATED), port: z.number().int().min(1).max(65535), scheme: z.enum(["http", "h2c"]).default("http"), auth: z.enum(["app", "basic", "public"]) })).optional(),
    /** The entries a host must use beside it (an agent's server, the store a collector writes to). */
    requires: z.array(z.string().regex(ID)).optional(),
    /** How the plan and status judge it up: running replicas, ready workloads, and the HTTP path its UI answers on. */
    /** untilOwner: the owner step before its workloads turn ready (OpenBao stays sealed until `bao operator init`): deployed is enough until then. */
    health: z.strictObject({ path: z.string().regex(/^\//).optional(), note: z.string().min(1), untilOwner: z.string().min(1).optional() }),
    /** What a backup keeps: named volumes (`volume:<name>`), paths on the host, or a database dump; empty for a stateless tool. */
    backup: z.array(z.string().min(1)),
    /** How the monitor sees it: the endpoint scraped (swarm labels, or the k3s pod annotation the agents read), the dashboard, the alerts. */
    monitor: z.strictObject({
        scrape: z.strictObject({ service: z.string().regex(TEMPLATED), port: z.number().int().min(1).max(65535), path: z.string().regex(/^\//).default("/metrics") }).optional(),
        dashboard: z.string().min(1),
        alerts: z.array(z.string().regex(/^[A-Z][A-Za-z0-9]+$/)),
    }),
    /** What IDLE means for it when it is not its category's active tool. */
    idle: z.string().min(1),
    /** What promoting it to active takes beyond moving the aliases (an image copy, credentials reissued). */
    promote: z.string().optional(),
    /** The total a chart or manifest install asks of its cluster (its pods' limits); a stack or containers install sums its services'. */
    limits: limits.optional(),
    secrets: z.record(z.string().regex(FILE_NAME), secret).optional(),
    /** A root script run on the host after the deploy, idempotent (an admin made once, a layout applied once); {{secrets}} is the addon's secret folder. */
    postDeploy: z.string().optional(),
    /** Files the services mount, rendered with the addon's names ({{host}}, {{zone}}, {{addon}}, {{server}}). */
    files: z.record(z.string().regex(/^[a-z][a-z0-9._-]*$/), z.string()).optional(),
})
export type CatalogEntryRaw = z.infer<typeof entry>

const file = z.strictObject({
    schema: z.literal("starci/host-catalog"),
    category: z.enum(CATEGORIES),
    title: z.string().min(1),
    /** The label under the host's zone the category's tools live at: its own name, or another category's zone it shares (logs: monitor). */
    zone: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
    entries: z.record(z.string().regex(ID), entry),
})

/** One entry, resolved: its id and category with its fields. */
export interface CatalogEntry extends CatalogEntryRaw {
    readonly id: string
    readonly category: Category
}

/** The whole catalog: every entry by id, and each category's title and zone label. */
export interface Catalog {
    readonly dir: string
    readonly entries: Readonly<Record<string, CatalogEntry>>
    readonly categories: Readonly<Record<Category, { readonly title: string; readonly zone: string }>>
}

/** ops/host-config/catalog of an ops folder. */
export const catalogDir = (opsDir: string = locateOps()): string => join(opsDir, "host-config", "catalog")

/** Reads and checks every category file; refuses `HOST_CATALOG_INVALID` naming the file and the problem, or an id that two files declare. */
export const loadCatalog = (opsDir?: string): Catalog => {
    const dir = catalogDir(opsDir)
    if (!existsSync(dir)) throw new Refusal("HOST_CATALOG_INVALID", `no catalog folder ${dir}`)
    const entries: Record<string, CatalogEntry> = {}
    const categories = {} as Record<Category, { title: string; zone: string }>
    for (const name of readdirSync(dir).filter((item) => item.endsWith(".yaml")).sort((a, b) => a.localeCompare(b))) {
        const path = join(dir, name)
        const parsed = file.safeParse(parse(readFileSync(path, "utf8")))
        if (!parsed.success) throw new Refusal("HOST_CATALOG_INVALID", `${path}: ${z.prettifyError(parsed.error)}`)
        if (name !== `${parsed.data.category}.yaml`) throw new Refusal("HOST_CATALOG_INVALID", `${path} declares category ${parsed.data.category}; a category file is <category>.yaml`)
        categories[parsed.data.category] = { title: parsed.data.title, zone: parsed.data.zone }
        for (const [id, raw] of Object.entries(parsed.data.entries)) {
            if ((raw.install.by === "helm" || raw.install.by === "manifest") && raw.limits === undefined) throw new Refusal("HOST_CATALOG_INVALID", `${path}: ${id} installs by ${raw.install.by} and declares no limits { cpus, memory } for the budget`)
            if (raw.ui !== undefined && raw.ui.auth !== "public" && raw.sso === undefined) throw new Refusal("HOST_CATALOG_INVALID", `${path}: ${id} has a UI (auth: ${raw.ui.auth}) and declares no sso { mode: oidc | proxy | own | self }`)
            if (entries[id] !== undefined) throw new Refusal("HOST_CATALOG_INVALID", `${path}: ${id} is declared by ${entries[id].category}.yaml too; an id is one tool`)
            entries[id] = { ...raw, id, category: parsed.data.category }
        }
    }
    const missing = CATEGORIES.filter((category) => !(category in categories))
    if (missing.length > 0) throw new Refusal("HOST_CATALOG_INVALID", `${dir} lacks the categories ${missing.join(", ")}`)
    return { dir, entries, categories }
}

let cached: Catalog | undefined
/** The catalog of this CLI's ops folder, read once. */
export const defaultCatalog = (): Catalog => {
    cached ??= loadCatalog()
    return cached
}

/** The zone of a category on a host: `<label>.<zone>`, the wildcard `*.<label>.<zone>` its one DNS record. */
export const categoryZone = (catalog: Catalog, category: Category, zone: string): string => `${catalog.categories[category].zone}.${zone}`

/** The tool host of an entry with a UI: `<id>.<category zone>`. */
export const toolHost = (catalog: Catalog, entryValue: CatalogEntry, zone: string): string => `${entryValue.id}.${categoryZone(catalog, entryValue.category, zone)}`

/** The services an install renders (a stack's or a containers install's), else none. */
export const servicesOf = (entryValue: CatalogEntry): Readonly<Record<string, CatalogService>> => (entryValue.install.by === "stack" || entryValue.install.by === "containers" ? entryValue.install.services : {})

/** The pin keys an entry renders. */
export const pinsOf = (entryValue: CatalogEntry): { readonly image: string; readonly pin: string }[] =>
    entryValue.install.by === "owner-verb" ? (entryValue.install.image === undefined ? [] : [entryValue.install.image]) : Object.values(servicesOf(entryValue)).map((entryService) => entryService.image)

/** The entry an owner verb's stack runs as one service (`starci-monitor` + `blackbox` is blackbox-exporter): a monitor addon's component. */
export const componentEntry = (catalog: Catalog, stack: string, componentName: string): CatalogEntry | undefined =>
    Object.values(catalog.entries).find((entryValue) => entryValue.install.by === "owner-verb" && entryValue.install.stack === stack && entryValue.install.service === componentName)

/** The size in MiB of `256m` or `2g`. */
const mib = (size: string): number => Number(size.slice(0, -1)) * (size.endsWith("g") ? 1024 : 1)

/** What an entry asks of its platform: the sum of its services' limits (a global service counted once: one node), else the chart's declared limits. */
export const entryLimits = (entryValue: CatalogEntry): { readonly cpus: number; readonly memoryMib: number } => {
    const services = Object.values(servicesOf(entryValue))
    if (services.length > 0) return services.reduce((sum, entryService) => ({ cpus: sum.cpus + entryService.limits.cpus, memoryMib: sum.memoryMib + mib(entryService.limits.memory) }), { cpus: 0, memoryMib: 0 })
    return entryValue.limits === undefined ? { cpus: 0, memoryMib: 0 } : { cpus: entryValue.limits.cpus, memoryMib: mib(entryValue.limits.memory) }
}
