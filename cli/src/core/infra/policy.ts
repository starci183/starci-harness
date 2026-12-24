import { existsSync, readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { configDir, LOCAL, machineSealedFile, readMachines } from "../services/machines.js"
import { locateInfra } from "../config/infra.js"
import { harnessHomeOf } from "../config/secret-env.js"

/**
 * The infra/ folder of the fleet (vps/policy.yaml and the monitor, ci and services folders): STARCI_INFRA_DIR, else the infra/ of the harness
 * home of `cwd` (harnessHomeOf: the checkout itself or an ancestor's `.claude`), else the repository's infra/ above a CLI built in a checkout.
 * The copy a published CLI carries beside itself is never it; with none of them it is refused.
 */
export const locateFleetInfra = (cwd: string = process.cwd()): string => {
    const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
    const home = harnessHomeOf(cwd)
    const candidates = [process.env.STARCI_INFRA_DIR, home === undefined ? undefined : join(home, "infra"), join(packageRoot, "..", "infra")].filter((path): path is string => path !== undefined && path !== "")
    const found = candidates.find((path) => existsSync(join(path, "roles.yaml")) && existsSync(join(path, "vps", "policy.yaml")))
    if (found === undefined) throw new Refusal("INFRA_FLEET_NOT_FOUND", `no harness infra/ folder holds the fleet (looked in ${candidates.join(", ")}): run from the harness checkout (or below the folder whose .claude is one) or set STARCI_INFRA_DIR; the copy a published CLI carries has no inventory`)
    return found
}

/**
 * The public age recipients of the fleet: the file @starci/hfs ships is its one owner, read from the checkout that holds `infraDir`, else from the
 * installed @starci/hfs.
 */
export const recipientPolicyFile = (infraDir: string): string => {
    const own = join(dirname(infraDir), "packages", "hfs", "runtime", "knowledge", "hfs", "sops-recipients.yaml")
    return existsSync(own) ? own : createRequire(import.meta.url).resolve("@starci/hfs/runtime/knowledge/hfs/sops-recipients.yaml")
}

/** A server id: the file name of its inventory entry and the label of its DNS names. */
const ID = /^[a-z][a-z0-9-]{0,30}[a-z0-9]$/
/** A subdomain label, or a template of one that names `{id}`. */
const LABEL = /^(?:[a-z0-9-]|\{id\})+$/
const PORT_RULE = /^(?:\d{1,5}\/(?:tcp|udp)|ssh)$/

const imageRef = z.strictObject({ image: z.string().regex(/^[a-z0-9./-]+$/), pin: z.string().min(1) })
const family = z.enum(["debian", "rhel"])
const firewallKind = z.enum(["ufw", "firewalld", "csf"])
const ingressMode = z.enum(["tunnel", "edge"])

const SIZE = z.string().regex(/^\d+(?:\.\d+)?[MG]$/)
/** A release download pinned by its exact version and the sha256 its publisher prints; the url names the version. */
const pinnedDownload = z
    .strictObject({ version: z.string().regex(/^\d+\.\d+\.\d+$/), url: z.url().startsWith("https://"), sha256: z.string().regex(/^[0-9a-f]{64}$/) })
    .refine((pin) => pin.url.includes(pin.version), "a pinned download's url names its version")

const policySchema = z.strictObject({
    schema: z.literal("starci/vps"),
    inventory: z.strictObject({ dir: z.string().min(1), example: z.string().regex(/\.yaml$/), cloudflare: z.string().regex(/\.enc\.yaml$/) }),
    ssh: z.strictObject({
        connectTimeoutSeconds: z.number().int().positive(),
        commandTimeoutSeconds: z.number().int().positive(),
        keyTypes: z.array(z.enum(["ed25519", "ecdsa", "rsa"])).min(1),
    }),
    osFamilies: z.record(z.string().regex(/^[a-z]+$/), family),
    bootstrap: z.strictObject({
        coexist: z.strictObject({
            panels: z.record(z.string().regex(/^[a-z]+$/), z.string().regex(/^\/[A-Za-z0-9/_.-]+$/)),
            ports: z.array(z.number().int().min(1).max(65535)).min(1),
            sshdKeep: z.array(z.string().regex(/^[A-Za-z0-9]+$/)),
        }),
        opsUser: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/),
        sshd: z.record(z.string().regex(/^[A-Za-z0-9]+$/), z.string().regex(/^[A-Za-z0-9-]+$/)),
        firewall: z.strictObject({ byFamily: z.record(family, firewallKind), openPorts: z.array(z.string().regex(PORT_RULE)).min(1) }),
        intrusion: z.strictObject({ maxRetry: z.number().int().positive(), findTimeMinutes: z.number().int().positive(), banTimeMinutes: z.number().int().positive() }),
        autoUpdates: z.boolean(),
    }),
    docker: z.strictObject({ pin: z.string().min(1), repository: z.record(family, z.url()) }),
    swarm: z.strictObject({ advertise: z.literal("host"), autolock: z.boolean(), network: z.string().regex(/^[a-z][a-z0-9-]*$/) }),
    edge: z.strictObject({ stack: z.string().regex(/^[a-z][a-z0-9-]*$/), proxy: imageRef, resolver: z.string().regex(/^[a-z][a-z0-9]*$/) }),
    monitor: z.strictObject({ stack: z.string().regex(/^[a-z][a-z0-9-]*$/), network: z.string().regex(/^[a-z][a-z0-9_-]*$/), components: z.string().regex(/\.yaml$/) }),
    // The CI stack of a server that hosts the role ci: the same shape as the monitoring stack, built by the same machinery (vps/monitor.ts StackName).
    ci: z.strictObject({ stack: z.string().regex(/^[a-z][a-z0-9-]*$/), network: z.string().regex(/^[a-z][a-z0-9_-]*$/), components: z.string().regex(/\.yaml$/) }),
    // The catalog of opt-in shared services (infra/vps/services/<name>/components.yaml) and the room `vps service up` always leaves to the apps.
    services: z.strictObject({
        dir: z.string().min(1),
        capacity: z.strictObject({ keepMemory: z.string().regex(/^\d+(?:\.\d+)?[MG]$/), keepCpus: z.number().min(0), keepDisk: z.string().regex(/^\d+(?:\.\d+)?[MG]$/) }),
    }),
    ui: z.strictObject({ stack: z.string().regex(/^[a-z][a-z0-9-]*$/), server: imageRef, agent: imageRef, subdomain: z.string().regex(LABEL), port: z.number().int().min(1).max(65535) }),
    ingress: z.strictObject({
        domain: z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/),
        defaultMode: ingressMode,
        tunnel: z.strictObject({ name: z.string().regex(/^(?:[a-z0-9-]|\{id\})+$/), connector: imageRef, sshSubdomain: z.string().regex(LABEL) }),
        tokenScopes: z.strictObject({ tunnel: z.array(z.string().min(1)).min(1), edge: z.array(z.string().min(1)).min(1) }),
        api: z.url(),
    }),
    grant: z.strictObject({
        userPrefix: z.string().regex(/^[a-z][a-z0-9-]*-$/),
        keyType: z.literal("ed25519"),
        groups: z.array(z.string().regex(/^[a-z_][a-z0-9_-]*$/)),
        member: z.string().regex(/^[a-z][a-z0-9-]*$/),
    }),
    // The GitHub Actions runners of the service ci.gh-runners (vps/runner.ts): their user, its disk image, the pinned downloads, rootless Docker, the caps.
    runner: z.strictObject({
        user: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/),
        home: z.string().regex(/^\/[A-Za-z0-9/_.-]+$/),
        image: z.string().regex(/^\/[A-Za-z0-9/_.-]+\.img$/),
        folder: z.literal("actions-runner-{repo}-{n}"),
        name: z.literal("{id}-{n}"),
        maxCount: z.number().int().min(1),
        work: z.string().regex(/^[A-Za-z0-9_.-]+$/),
        release: pinnedDownload,
        tools: z.strictObject({ commands: z.record(z.string().regex(/^[a-z0-9.]+$/), z.record(family, z.string().regex(/^[a-z0-9][a-z0-9.+-]*$/))), gh: pinnedDownload, node: pinnedDownload }),
        rootless: z.strictObject({ extras: z.string().regex(/^[a-z0-9-]+$/), packages: z.record(family, z.array(z.string().regex(/^[a-z0-9][a-z0-9.+-]*$/))), subids: z.number().int().min(65536) }),
        capacity: z.strictObject({ memoryPerJob: SIZE, cpusPerJob: z.number().positive(), diskPerJob: SIZE, keepDisk: SIZE, keepMemory: SIZE, maxShareBesideApps: z.number().gt(0).max(1), weight: z.number().int().min(1).max(10000) }),
        prune: z.strictObject({ onCalendar: z.string().regex(/^[A-Za-z0-9 :*,./-]+$/), commands: z.array(z.string().regex(/^docker [a-z]+ prune [ -~]+$/)).min(1) }),
    }),
    health: z.strictObject({
        failedLoginsHours: z.number().int().positive(),
        failedLoginsAlert: z.number().int().positive(),
        diskAlertPercent: z.number().int().min(1).max(100),
        memoryAlertPercent: z.number().int().min(1).max(100),
    }),
})

/** infra/vps/policy.yaml, validated: the managed-VPS policy (no host, no secret). */
export type VpsPolicy = z.infer<typeof policySchema>
/** An OS family a server belongs to. */
export type OsFamily = z.infer<typeof family>
/** A firewall a server runs. */
export type FirewallKind = z.infer<typeof firewallKind>
/** How a server is reached under the owner's domain. */
export type IngressMode = z.infer<typeof ingressMode>

/** A host: an IPv4 or IPv6 address, or a DNS name. */
const HOST = /^(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-fA-F:]+|[a-z0-9-]+(?:\.[a-z0-9-]+)+)$/

/** An IPv4 or IPv6 address, never a name: the content of an A or AAAA record. */
export const IP_ADDRESS = /^(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-fA-F:]*:[0-9a-fA-F:]*)$/

const serverSchema = z.strictObject({
    schema: z.literal("starci/vps-server"),
    id: z.string().regex(ID, "an id is lower-case letters, digits and dashes, 2 to 32 long"),
    host: z.string().regex(HOST, "a host is an IP address or a DNS name"),
    sshPort: z.number().int().min(1).max(65535),
    // The login user its sealed VPS_USER opens (no secret); `vps add --roles` imports it into settings.yaml with the address and port.
    user: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/, "a login user is a POSIX account name").optional(),
    os: z.string().regex(/^[a-z]+$/),
    provider: z.string().min(1),
    panel: z.strictObject({ kind: z.enum(["none", "cpanel", "directadmin", "cyberpanel", "aapanel", "plesk", "other"]), url: z.url().nullable() }),
    swarm: z.strictObject({ role: z.enum(["manager", "worker", "none"]) }),
    projects: z.array(z.string().regex(/^[a-z0-9][a-z0-9._-]*$/)),
    // edgeAddress: the address Traefik answers 80/443 on, the target of every edge A/AAAA record; absent, the host (a box with one address).
    ingress: z.strictObject({ mode: ingressMode, edgeAddress: z.string().regex(IP_ADDRESS, "an edge address is an IP address").optional() }).optional(),
    firewall: firewallKind.optional(),
    // The monitoring components this server turns on or off against their defaults (infra/vps/monitor/components.yaml).
    monitor: z.strictObject({ components: z.record(z.string().regex(/^[a-z][a-z0-9-]*$/), z.boolean()) }).optional(),
    // Choices for the shared services this server runs (infra/vps/services/<name>/components.yaml): component toggles and, by explicit choice only, a model variant.
    services: z.record(z.string().regex(/^[a-z][a-z0-9-]*$/), z.strictObject({ components: z.record(z.string().regex(/^[a-z][a-z0-9-]*$/), z.boolean()).optional(), model: z.string().regex(/^[a-z0-9][a-z0-9.-]*$/).optional() })).optional(),
})

/** One server of the inventory (its `<id>.yaml`), validated. */
export type VpsServer = z.infer<typeof serverSchema>

/** A loaded server with the facts the policy derives for it. */
export interface ManagedServer extends VpsServer {
    readonly family: OsFamily
    readonly firewallKind: FirewallKind
    readonly ingressMode: IngressMode
    /** The sealed file of its keys, present or not. */
    readonly sealedFile: string
    /**
     * A machine of settings.yaml (core/services/machines.ts) that is no file of the inventory logs in with its own key file as its user, the host keys
     * read from the user's known_hosts; an inventory server logs in with its sealed login instead.
     */
    readonly login?: { readonly user: string; readonly keyFile: string }
    /**
     * Why a machine of settings.yaml has no key-file login (no `sshKey`, or no `user`), and where its sealed login would be when it was imported
     * from an inventory file this checkout does not hold. Such a machine logs in only when its own sealed file holds a login (vps/fleet.ts loginOf).
     */
    readonly loginGap?: string
}

const readYaml = (file: string): unknown => {
    try {
        return parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("INFRA_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
}

/** Loads and validates infra/vps/policy.yaml from infra/ (STARCI_INFRA_DIR honoured). */
export const loadVpsPolicy = (dir: string = locateInfra()): VpsPolicy => {
    const file = join(dir, "vps", "policy.yaml")
    const parsed = policySchema.safeParse(readYaml(file))
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    // byFamily and repository are records over the family enum, so the schema already holds one entry per family.
    return parsed.data
}

/** The inventory folder of the policy, absolute (under `.config/` by default). */
export const inventoryDir = (policy: VpsPolicy, baseDir: string = configDir()): string => join(baseDir, policy.inventory.dir)

/** The sealed Cloudflare token file of the policy, absolute (under `.config/` by default). */
export const cloudflareFile = (policy: VpsPolicy, baseDir: string = configDir()): string => join(baseDir, policy.inventory.cloudflare)

/** Fills `{id}` of a policy template with a server id. */
export const forServer = (template: string, id: string): string => template.replaceAll("{id}", id)

/** Validates one server document against the policy; `file` names it in a refusal. */
export const parseServer = (policy: VpsPolicy, raw: unknown, file: string, dir: string): ManagedServer => {
    const parsed = serverSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("VPS_SERVER_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    const server = parsed.data
    const expected = file.replace(/^.*[\\/]/, "").replace(/\.yaml$/, "")
    if (expected !== server.id && !(expected === "server.example" && server.id === "example")) throw new Refusal("VPS_SERVER_INVALID", `${file} declares id ${server.id}; a server file is named after its id`)
    const osFamily = policy.osFamilies[server.os]
    if (osFamily === undefined) throw new Refusal("VPS_SERVER_INVALID", `${file}: os ${server.os} is no OS infra/vps/policy.yaml osFamilies knows (${Object.keys(policy.osFamilies).join(", ")})`)
    return { ...server, family: osFamily, firewallKind: server.firewall ?? policy.bootstrap.firewall.byFamily[osFamily], ingressMode: server.ingress?.mode ?? policy.ingress.defaultMode, sealedFile: join(dir, `${server.id}.enc.yaml`) }
}

/**
 * The address an edge server's names point at: its file's `ingress.edgeAddress`, else its host. A box with several addresses whose
 * Traefik binds one of them (another web server holding the host's 80/443) names that one; `vps edge address` sets it, `vps doctor` judges it.
 */
export const edgeAddressOf = (server: Pick<ManagedServer, "host" | "ingress">): string => server.ingress?.edgeAddress ?? server.host

/** The ids of the inventory files: every `<id>.yaml` of its folder but the example and the sealed files. */
const fileIds = (policy: VpsPolicy, dir: string): string[] => {
    if (!existsSync(dir)) return []
    const exampleName = basename(policy.inventory.example)
    return readdirSync(dir)
        .filter((name) => name.endsWith(".yaml") && !name.endsWith(".enc.yaml") && name !== exampleName && name !== "example.yaml")
        .map((name) => name.slice(0, -".yaml".length))
}

/** The servers settings.yaml adds (contexts/harness/host.md "Machines"): every machine but `local` with a host, that no inventory file names. */
const machineIds = (files: readonly string[]): string[] =>
    Object.entries(readMachines().doc.machines)
        .filter(([name, machine]) => name !== LOCAL && machine.host !== undefined && !files.includes(name) && (machine.server === undefined || !files.includes(machine.server)))
        .map(([name]) => name)

/** The ids of the inventory: every `<id>.yaml` of its folder but the example and the sealed files, and every server settings.yaml adds. */
export const serverIds = (policy: VpsPolicy, dir: string): string[] => {
    const files = fileIds(policy, dir)
    return [...files, ...machineIds(files)].sort((left, right) => left.localeCompare(right))
}

/** Why a settings.yaml machine has no key-file login, naming the inventory file that kept its sealed login when it was imported from one. */
const machineLoginGap = (id: string, machine: { readonly user?: string | undefined; readonly sshKey?: string | undefined; readonly server?: string | undefined }, dir: string): string => {
    const lacks = [...(machine.user === undefined ? ["user"] : []), ...(machine.sshKey === undefined ? ["sshKey"] : [])].join(" and ")
    const imported = machine.server === undefined ? "" : `; it was imported from the managed server ${machine.server}, whose inventory files (${machine.server}.yaml and ${machine.server}.enc.yaml, the sealed login; gitignored, so they travel with no checkout) are not in ${dir}`
    return `settings.yaml gives ${id} no ${lacks}${imported}`
}

/**
 * A machine of settings.yaml as a managed server: its host, port, os and login from settings.yaml, the policy's defaults for the rest, and its keys
 * sealed in .config/vps/servers/<name>.enc.yaml. A machine imported from an inventory file is that file's server.
 */
const machineServer = (policy: VpsPolicy, id: string, dir: string): ManagedServer | undefined => {
    const machine = readMachines().doc.machines[id]
    if (machine === undefined || id === LOCAL || machine.host === undefined) return undefined
    if (machine.server !== undefined && machine.server !== id && existsSync(join(dir, `${machine.server}.yaml`))) return parseServer(policy, readYaml(join(dir, `${machine.server}.yaml`)), join(dir, `${machine.server}.yaml`), dir)
    const os = machine.os ?? "ubuntu"
    const osFamily = policy.osFamilies[os]
    if (osFamily === undefined) throw new Refusal("VPS_SERVER_INVALID", `settings.yaml machine ${id}: os ${os} is no OS infra/vps/policy.yaml osFamilies knows (${Object.keys(policy.osFamilies).join(", ")})`)
    return {
        schema: "starci/vps-server",
        id,
        host: machine.host,
        sshPort: machine.port ?? 22,
        os,
        provider: "settings.yaml",
        panel: { kind: "none", url: null },
        swarm: { role: "manager" },
        projects: [],
        family: osFamily,
        firewallKind: policy.bootstrap.firewall.byFamily[osFamily],
        ingressMode: policy.ingress.defaultMode,
        sealedFile: machineSealedFile(id),
        ...(machine.user !== undefined && machine.sshKey !== undefined ? { login: { user: machine.user, keyFile: machine.sshKey } } : { loginGap: machineLoginGap(id, machine, dir) }),
    }
}

/** Loads one server of the inventory; an unknown id is refused naming the known ones. */
export const loadServer = (policy: VpsPolicy, id: string, dir: string = inventoryDir(policy)): ManagedServer => {
    if (!ID.test(id)) throw new Refusal("VPS_SERVER_UNKNOWN", `${id} is no server id (lower-case letters, digits and dashes)`)
    const file = join(dir, `${id}.yaml`)
    if (`${id}.yaml` === basename(policy.inventory.example) || id === "example") throw new Refusal("VPS_SERVER_UNKNOWN", `${id} is the placeholder example of ${dir}, no server`)
    if (!existsSync(file)) {
        const machine = machineServer(policy, id, dir)
        if (machine !== undefined) return machine
        const known = serverIds(policy, dir)
        throw new Refusal("VPS_SERVER_UNKNOWN", `no server ${id} in ${dir}${known.length === 0 ? " (the inventory is empty: `starci vps add <id>` adds one)" : `; the servers are ${known.join(", ")}`}`)
    }
    return parseServer(policy, readYaml(file), file, dir)
}

/** Loads every server of the inventory. */
export const loadInventory = (policy: VpsPolicy, dir: string = inventoryDir(policy)): ManagedServer[] => serverIds(policy, dir).map((id) => loadServer(policy, id, dir))

const pinsSchema = z.looseObject({
    images: z.record(z.string(), z.looseObject({ version: z.string().min(1) })),
    hosts: z.record(z.string(), z.looseObject({ version: z.string().min(1) })).optional(),
})

/** The versions the policy takes from contexts/stack/pins.yaml: every image by `repo:tag@digest`, the docker engine by version. */
export interface VpsPins {
    readonly docker: string
    readonly uiServer: string
    readonly uiAgent: string
    readonly connector: string
    readonly edge: string
}

/** contexts/stack/pins.yaml beside the infra folder. */
const pinsFile = (infraDir: string): string => join(dirname(infraDir), "contexts", "stack", "pins.yaml")

/** Resolves image refs of a policy file by contexts/stack/pins.yaml: each as `repo:tag@digest`; a pin without a digest, or one the file lacks, is refused by name. */
export const resolveImages = <K extends string>(refs: Readonly<Record<K, { readonly image: string; readonly pin: string }>>, infraDir: string = locateInfra()): Record<K, string> => {
    const file = pinsFile(infraDir)
    const parsed = pinsSchema.safeParse(readYaml(file))
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is not in the shape infra/vps/policy.yaml reads: ${z.prettifyError(parsed.error)}`)
    const out = {} as Record<K, string>
    for (const [key, ref] of Object.entries(refs) as [K, { readonly image: string; readonly pin: string }][]) {
        const version = parsed.data.images[ref.pin]?.version
        if (version === undefined) throw new Refusal("INFRA_INVALID", `the image pin ${ref.pin} of ${key} is not in ${file} images`)
        if (!/@sha256:[0-9a-f]{64}$/.test(version)) throw new Refusal("INFRA_INVALID", `${file} images.${ref.pin} is pinned without a digest; a managed server runs digests only`)
        out[key] = `${ref.image}:${version}`
    }
    return out
}

/** Resolves the policy's pins; an image pinned without a digest, or a pin the file lacks, is refused by name. */
export const resolvePins = (policy: VpsPolicy, infraDir: string = locateInfra()): VpsPins => {
    const file = pinsFile(infraDir)
    const parsed = pinsSchema.safeParse(readYaml(file))
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is not in the shape infra/vps/policy.yaml reads: ${z.prettifyError(parsed.error)}`)
    const image = (ref: { readonly image: string; readonly pin: string }): string => {
        const version = parsed.data.images[ref.pin]?.version
        if (version === undefined) throw new Refusal("INFRA_INVALID", `infra/vps/policy.yaml names image pin ${ref.pin}, which ${file} images lacks`)
        if (!/@sha256:[0-9a-f]{64}$/.test(version)) throw new Refusal("INFRA_INVALID", `${file} images.${ref.pin} is pinned without a digest; a managed server runs digests only`)
        return `${ref.image}:${version}`
    }
    const docker = parsed.data.hosts?.[policy.docker.pin]?.version
    if (docker === undefined || !/^\d+\.\d+\.\d+$/.test(docker)) throw new Refusal("INFRA_INVALID", `infra/vps/policy.yaml names docker pin ${policy.docker.pin}, which ${file} hosts lacks as an exact x.y.z version`)
    return { docker, uiServer: image(policy.ui.server), uiAgent: image(policy.ui.agent), connector: image(policy.ingress.tunnel.connector), edge: image(policy.edge.proxy) }
}
