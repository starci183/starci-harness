import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join, posix } from "node:path"
import { parse, stringify } from "yaml"
import { z } from "zod"
import { Refusal } from "../errors.js"
import type { DesiredFile } from "./drift.js"
import { forServer, resolveImages } from "./policy.js"
import type { ManagedServer, VpsPolicy } from "./policy.js"
import { fqdnOf, routerOf, SWARM_DNS_SEARCH } from "./plan.js"
import type { StepSecret, VpsPlan } from "./plan.js"
import { shellQuote } from "./ssh.js"

/**
 * The CI stack of a managed VPS (`starci vps up`, infra/vps/ci/components.yaml, contexts/machine/ci/stack.yaml). Every component is one
 * entry and one toggle. The plan assembles the stack file and the config files of exactly the components that run, names every config and
 * secret by its content's hash, and prints the memory budget of what runs. Nothing here reaches a server; a secret's value reaches it only on
 * the step's stdin (ssh.ts), never in the plan. The monitoring is no stack of this kind: its centre is the Helm chart charts/monitor and a
 * host runs the collector (collector.ts).
 */

const NAME = /^[a-z][a-z0-9-]*$/
const SIZE = /^(\d+(?:\.\d+)?)([MG])$/
const loose = z.record(z.string(), z.unknown())
const rollout = z.strictObject({
    parallelism: z.number().int().positive(),
    delay: z.string().optional(),
    order: z.enum(["stop-first", "start-first"]),
    failure_action: z.enum(["rollback", "pause", "continue"]),
    monitor: z.string(),
})

/** The kinds of secret a component reads, each a swarm secret named by its value's hash. */
export const CI_SECRETS = {
    jenkins: "CI_JENKINS_PASSWORD",
} as const satisfies Record<string, StepSecret>

/** A CI secret kind. */
export type CiSecret = keyof typeof CI_SECRETS

const componentSchema = z.strictObject({
    default: z.boolean(),
    purpose: z.string().min(1),
    why: z.string().min(1),
    requires: z.array(z.string().regex(NAME)).optional(),
    image: z.strictObject({ image: z.string().regex(/^[a-z0-9./-]+$/), pin: z.string().min(1) }),
    resources: z.strictObject({ memory: z.string().regex(SIZE), cpus: z.string().regex(/^\d+\.\d+$/), reserveMemory: z.string().regex(SIZE), reserveCpus: z.string().regex(/^\d+\.\d+$/) }),
    update: rollout.extend({ failure_action: z.literal("rollback") }),
    rollback: rollout.extend({ failure_action: z.enum(["pause", "continue"]) }),
    retention: z.record(z.string(), z.union([z.string(), z.number()])),
    networks: z.array(z.enum(["edge", "ci"])).min(1),
    volumes: z.record(z.string().regex(NAME), z.string().regex(/^\//)).optional(),
    configs: z.record(z.string(), z.string().regex(/^\//)).optional(),
    secrets: z.partialRecord(z.enum(Object.keys(CI_SECRETS) as [CiSecret, ...CiSecret[]]), z.string().regex(/^[a-z][a-z0-9_]*$/)).optional(),
    door: z.strictObject({ subdomain: z.string().regex(/^(?:[a-z0-9-]|\{id\})+$/), port: z.number().int(), localPort: z.number().int() }).optional(),
    service: loose.optional(),
})

const fileSchema = z.looseObject({ schema: z.literal("starci/vps-ci"), components: z.record(z.string().regex(NAME), componentSchema) })

/** One component of the CI stack, as components.yaml declares it. */
export type CiComponent = z.infer<typeof componentSchema>

const componentOf = (components: Readonly<Record<string, CiComponent>>, name: string): CiComponent => {
    const component = components[name]
    if (component === undefined) throw new Refusal("VPS_CI_COMPONENT", `${name} is no CI component; the components are ${Object.keys(components).join(", ")}`)
    return component
}

/** The folder of the stack's files: infra/vps/ci beside its components file. */
export const ciDir = (policy: VpsPolicy, infraDir: string): string => join(infraDir, posix.dirname(policy.ci.components))

/** Loads and validates infra/vps/ci/components.yaml. */
export const loadCiComponents = (policy: VpsPolicy, infraDir: string): Record<string, CiComponent> => {
    const file = join(infraDir, policy.ci.components)
    let raw: unknown
    try {
        raw = parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("INFRA_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    const parsed = fileSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    const missing = Object.entries(parsed.data.components).flatMap(([name, component]) => (component.requires ?? []).filter((needed) => parsed.data.components[needed] === undefined).map((needed) => `${name} requires ${needed}, which is no component`))[0]
    if (missing !== undefined) throw new Refusal("INFRA_INVALID", `${file}: ${missing}`)
    return parsed.data.components
}

/** The components a server runs: each default, turned on or off by the run's toggles; a requirement turned off is refused. */
export const selectComponents = (components: Readonly<Record<string, CiComponent>>, toggles: Readonly<Record<string, boolean>> = {}): string[] => {
    for (const name of Object.keys(toggles)) if (components[name] === undefined) throw new Refusal("VPS_CI_COMPONENT", `the run names the CI component ${name}; the components are ${Object.keys(components).join(", ")}`)
    const on = Object.keys(components).filter((name) => toggles[name] ?? components[name]?.default === true)
    const missing = on.flatMap((name) => (components[name]?.requires ?? []).filter((needed) => !on.includes(needed)).map((needed) => `${name} needs ${needed}`))
    if (missing.length > 0) throw new Refusal("VPS_CI_REQUIRES", `the CI components turned on need others that are off: ${missing.join("; ")}`)
    return on
}

const megabytes = (size: string): number => {
    const [, value = "0", unit = "M"] = SIZE.exec(size) ?? []
    return Number(value) * (unit === "G" ? 1024 : 1)
}

/** One row of the memory budget. */
export interface BudgetRow {
    readonly component: string
    readonly memoryMb: number
    readonly reserveMb: number
    readonly cpus: number
}

/** The memory and CPU budget of the components that run: their limits (the most the stack can take) and reservations. */
export const ciBudget = (components: Readonly<Record<string, CiComponent>>, selected: readonly string[]): { readonly rows: readonly BudgetRow[]; readonly memoryMb: number; readonly reserveMb: number; readonly cpus: number } => {
    const rows = selected.map((name): BudgetRow => {
        const resources = componentOf(components, name).resources
        return { component: name, memoryMb: megabytes(resources.memory), reserveMb: megabytes(resources.reserveMemory), cpus: Number(resources.cpus) }
    })
    const sum = (key: "memoryMb" | "reserveMb" | "cpus"): number => Math.round(rows.reduce((total, row) => total + row[key], 0) * 100) / 100
    return { rows, memoryMb: sum("memoryMb"), reserveMb: sum("reserveMb"), cpus: sum("cpus") }
}

/** Where the stack runs: a managed server (its door under the owner's domain) or the local swarm of this machine. */
export type CiTarget = { readonly kind: "server"; readonly server: ManagedServer } | { readonly kind: "local" }

/** The rendered stack: its files (relative path to content), the stack file among them, and the secret kinds it reads. */
export interface CiRender {
    readonly files: Readonly<Record<string, string>>
    readonly secrets: readonly CiSecret[]
    readonly doors: readonly { readonly component: string; readonly url: string; readonly target: string }[]
}

/** The env name the stack file reads a secret's swarm name from. */
export const secretEnvOf = (secret: CiSecret): string => `STARCI_CI_${secret.toUpperCase()}`

const TOKEN = /\{\{([A-Za-z0-9_.-]+)\}\}/g

const fill = (text: string, tokens: Readonly<Record<string, string>>, where: string): string =>
    text.replaceAll(TOKEN, (_whole, key: string) => {
        const value = tokens[key]
        if (value === undefined) throw new Refusal("INFRA_INVALID", `${where} names {{${key}}}, which the monitoring plan does not fill`)
        return value
    })

/** Fills every string of a parsed value. */
const fillDeep = (value: unknown, tokens: Readonly<Record<string, string>>, where: string): unknown => {
    if (typeof value === "string") return fill(value, tokens, where)
    if (Array.isArray(value)) return value.map((item) => fillDeep(item, tokens, where))
    if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillDeep(item, tokens, where)]))
    return value
}

const hash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12)

/** The longest name swarm takes for a config or a secret ("only 64 [a-zA-Z0-9-_.] characters allowed"). */
export const SWARM_NAME_MAX = 64

/**
 * The swarm name of a config: `<base>_<hash>`, the base cut so the whole stays within SWARM_NAME_MAX (a longer one is refused by the daemon at
 * `docker stack deploy`, as `starci_monitor_grafana_dashboards_nivo_instance_json_<hash>` was, 65 characters). The hash keeps it unique.
 */
export const swarmConfigName = (base: string, digest: string): string => `${base.slice(0, SWARM_NAME_MAX - digest.length - 1).replace(/[_.-]+$/, "")}_${digest}`

const readText = (dir: string, rel: string): string => {
    try {
        return readFileSync(join(dir, rel), "utf8")
    } catch {
        throw new Refusal("INFRA_INVALID", `the monitoring file ${rel} is not in ${dir}`)
    }
}

/** The door of a component: its public https name on a server, its local address on the local swarm. */
const doorOf = (policy: VpsPolicy, target: CiTarget, door: NonNullable<CiComponent["door"]>): { readonly url: string; readonly secure: string; readonly fqdn: string | null } => {
    if (target.kind === "local") return { url: `http://localhost:${String(door.localPort)}`, secure: "false", fqdn: null }
    const fqdn = fqdnOf(policy, forServer(door.subdomain, target.server.id))
    return { url: `https://${fqdn}`, secure: "true", fqdn }
}

/**
 * Renders the stack of the selected components: `stack.yml` and every config file it mounts, under the paths the plan writes them to.
 * `images` maps each selected component to its pinned `repo:tag@digest`.
 */
export const renderCi = (policy: VpsPolicy, dir: string, components: Readonly<Record<string, CiComponent>>, selected: readonly string[], images: Readonly<Record<string, string>>, target: CiTarget): CiRender => {
    const self = policy.ci
    const local = target.kind === "local"
    const base = { stack: self.stack, network: self.network, server: target.kind === "local" ? "local" : target.server.id, ...Object.fromEntries(Object.entries(policy.health).map(([key, value]) => [`health.${key}`, String(value)])) }
    const doors = selected.flatMap((name) => {
        const door = components[name]?.door
        return door === undefined ? [] : [{ component: name, url: doorOf(policy, target, door).url, target: `${self.stack}_${name}:${String(door.port)}` }]
    })
    const tokensOf = (name: string): Record<string, string> => {
        const component = componentOf(components, name)
        const door = component.door === undefined ? undefined : doorOf(policy, target, component.door)
        return { ...base, ...Object.fromEntries(Object.entries(component.retention).map(([key, value]) => [`retention.${key}`, String(value)])), ...(door === undefined ? {} : { "door.url": door.url, "door.secure": door.secure }) }
    }
    const files: Record<string, string> = {}
    for (const name of selected) for (const rel of Object.keys(components[name]?.configs ?? {})) files[rel] = fill(readText(dir, rel), tokensOf(name), rel)

    // The configs of the stack, each named by its content's hash, so a change is a new config and a rollback finds the old one.
    const configKey = (rel: string): string => rel.replaceAll(/[^a-z0-9]+/gi, "_").toLowerCase()
    const configs: Record<string, { file: string; name: string }> = {}
    const mountsOf = (name: string): { source: string; target: string; mode: number }[] =>
        Object.entries(components[name]?.configs ?? {}).map(([rel, mount]) => {
            const key = configKey(rel)
            configs[key] = { file: `./${rel}`, name: swarmConfigName(`${self.stack.replaceAll("-", "_")}_${key}`, hash(files[rel] ?? "")) }
            return { source: key, target: mount, mode: 0o444 }
        })

    const secrets = new Set<CiSecret>()
    const networks = new Set<string>()
    const volumes = new Set<string>()
    const services: Record<string, unknown> = {}
    for (const name of selected) {
        const component = componentOf(components, name)
        const service = fillDeep(component.service ?? {}, tokensOf(name), `components.yaml ${name}.service`) as Record<string, unknown>
        const text = JSON.stringify(service)
        if (/\$(?!\$)/.test(text.replaceAll("$$", ""))) throw new Refusal("INFRA_INVALID", `components.yaml ${name}.service holds a single $; write $$ for a $ the container sees`)
        const mounted = Object.entries(component.secrets ?? {}) as [CiSecret, string][]
        for (const [secret] of mounted) secrets.add(secret)
        const ownNetworks = component.networks.filter((network) => !(local && network === "edge"))
        for (const network of ownNetworks) networks.add(network)
        for (const volume of Object.keys(component.volumes ?? {})) volumes.add(volume)
        const door = component.door
        const doorFound = door === undefined ? undefined : doorOf(policy, target, door)
        const router = doorFound?.fqdn === null || doorFound === undefined ? undefined : routerOf(doorFound.fqdn)
        const edgeLabels = router === undefined || door === undefined || target.kind !== "server" || target.server.ingressMode !== "edge" || doorFound?.fqdn == null ? [] : [
            "traefik.enable=true",
            `traefik.http.routers.${router}.rule=Host(\`${doorFound.fqdn}\`)`,
            `traefik.http.routers.${router}.entrypoints=websecure`,
            `traefik.http.routers.${router}.tls.certresolver=${policy.edge.resolver}`,
            `traefik.http.routers.${router}.service=${router}`,
            `traefik.http.services.${router}.loadbalancer.server.port=${String(door.port)}`,
        ]
        const volumeMounts = Object.entries(component.volumes ?? {}).map(([volume, mount]) => `${volume}:${mount}`)
        const configMounts = mountsOf(name)
        services[name] = {
            image: images[name],
            ...service,
            ...(volumeMounts.length + ((service.volumes as unknown[] | undefined)?.length ?? 0) > 0 ? { volumes: [...((service.volumes as unknown[] | undefined) ?? []), ...volumeMounts] } : {}),
            ...(configMounts.length > 0 ? { configs: configMounts } : {}),
            ...(mounted.length > 0 ? { secrets: mounted.map(([, file]) => file).map((file) => ({ source: file, target: file, mode: 0o444 })) } : {}),
            ...(local && door !== undefined ? { ports: [{ target: door.port, published: door.localPort, protocol: "tcp", mode: "host" }] } : {}),
            networks: ownNetworks,
            dns_search: [...SWARM_DNS_SEARCH],
            deploy: {
                mode: "replicated",
                replicas: 1,
                placement: { constraints: ["node.role == manager"] },
                resources: { limits: { memory: component.resources.memory, cpus: component.resources.cpus }, reservations: { memory: component.resources.reserveMemory, cpus: component.resources.reserveCpus } },
                update_config: component.update,
                rollback_config: component.rollback,
                restart_policy: { condition: "any", delay: "5s" },
                ...(edgeLabels.length > 0 ? { labels: edgeLabels } : {}),
            },
        }
    }
    const networkSpec: Record<string, Record<string, unknown>> = {
        ci: { external: true, name: policy.ci.network },
        edge: { external: true, name: policy.swarm.network },
    }
    const fileOf = (secret: CiSecret): string => selected.map((name) => components[name]?.secrets?.[secret]).find((file) => file !== undefined) ?? secret
    const stack = {
        version: "3.8",
        services,
        networks: Object.fromEntries([...networks].sort((left, right) => left.localeCompare(right)).map((network) => [network, networkSpec[network]])),
        ...(volumes.size > 0 ? { volumes: Object.fromEntries([...volumes].sort((left, right) => left.localeCompare(right)).map((volume) => [volume, {}])) } : {}),
        ...(Object.keys(configs).length > 0 ? { configs } : {}),
        ...(secrets.size > 0 ? { secrets: Object.fromEntries([...secrets].map((secret) => [fileOf(secret), { external: true, name: `\${${secretEnvOf(secret)}}` }])) } : {}),
    }
    // Docker reads a stack file as YAML 1.1, where a bare `no` or `on` is a boolean: the file is written for that reader.
    files["stack.yml"] = `# Written by \`starci vps up\`: the components this server runs, nothing else.\n` + stringify(stack, { lineWidth: 0, version: "1.1" })
    return { files, secrets: [...secrets], doors }
}

/** The files a run of the stack writes under `base` before it redeploys (its `cmp -s` of each), for the read-only config drift of `vps up`. */
export const ciDesiredFiles = (render: CiRender, base: string): DesiredFile[] => Object.entries(render.files).map(([rel, content]) => ({ path: `${base}/${rel}`, label: `ci/${rel}`, content }))

/**
 * The run of a stack on a server or on this machine's swarm: the CI network, the secrets named by the hash of their values, the files and the stack,
 * deployed again only when a file or a secret changed. `base` is where the files go (/opt/starci/ci on a server).
 */
export const ciUpPlan = (policy: VpsPolicy, target: CiTarget, render: CiRender, budget: ReturnType<typeof ciBudget>, base: string): VpsPlan => {
    const marker = "STARCI_EOF"
    const self = policy.ci
    const network = shellQuote(self.network)
    const stack = shellQuote(self.stack)
    const writes = Object.entries(render.files).map(([rel, content]) => {
        if (content.includes(marker)) throw new Refusal("VPS_PLAN_INVALID", `${rel} holds ${marker}`)
        const file = shellQuote(`${base}/${rel}`)
        return [`mkdir -p "$(dirname ${file})"`, `cat > ${file}.starci-new <<'${marker}'`, content.trimEnd(), marker, `if ! cmp -s ${file}.starci-new ${file}; then mv ${file}.starci-new ${file}; C=changed; else rm -f ${file}.starci-new; fi`].join("\n")
    })
    const secretLines = render.secrets.flatMap((secret) => {
        const variable = CI_SECRETS[secret]
        const env = secretEnvOf(secret)
        return [
            `export ${env}="${self.stack.replaceAll("-", "_")}_${secret.toLowerCase()}_$(printf '%s' "$${variable}" | sha256sum | cut -c1-12)"`,
            `if ! docker secret inspect "$${env}" >/dev/null 2>&1; then printf '%s' "$${variable}" | docker secret create --label starci.ci=secret "$${env}" - >/dev/null; C=changed; fi`,
        ]
    })
    const name = target.kind === "local" ? "local" : target.server.id
    return {
        verb: "ci stack",
        server: name,
        steps: [
            {
                id: "ci-network",
                summary: `the attachable overlay network ${self.network} of the CI stack, which a build agent on the same swarm joins`,
                root: true,
                secrets: [],
                script: `[ "$(docker info --format '{{.Swarm.LocalNodeState}}')" = active ] || { echo "no swarm: run ${target.kind === "local" ? "docker swarm init" : "starci vps up"} first" >&2; exit 7; }\ndocker network inspect ${network} >/dev/null 2>&1 && { echo unchanged; exit 0; }\ndocker network create --driver overlay --attachable ${network} >/dev/null\necho changed`,
            },
            {
                id: "ci-stack",
                summary: `the ${self.stack} stack: ${budget.rows.map((row) => row.component).join(", ")} (memory limits ${String(budget.memoryMb)} MB, reservations ${String(budget.reserveMb)} MB, CPU limits ${String(budget.cpus)})`,
                root: true,
                secrets: render.secrets.map((secret) => CI_SECRETS[secret]),
                script: [
                    "C=unchanged",
                    // chmod is a no-op where the folder system has no modes (the local swarm on Windows).
                    `mkdir -p ${shellQuote(base)}; chmod 700 ${shellQuote(base)} 2>/dev/null || true`,
                    ...secretLines,
                    ...writes,
                    `docker stack ls --format '{{.Name}}' | grep -qx ${stack} || C=changed`,
                    // --prune removes a component turned off. Configs and secrets of an older hash stay, so a rollback finds them.
                    `if [ "$C" = changed ]; then docker stack deploy --quiet --prune -c ${shellQuote(`${base}/stack.yml`)} ${stack} >/dev/null; fi`,
                    'echo "$C"',
                ].join("\n"),
            },
        ],
        notes: [
            ...render.doors.map((door) => (target.kind === "local" ? `${door.component} answers on ${door.url}` : `${door.component} answers on ${door.url} once \`starci vps domain add ${target.server.id} ${door.url.replace(/^https:\/\//, "").split(".")[0] ?? ""} --to ${door.target} --execute\` opened its door; put a Cloudflare Access application in front of it as for the UI`)),
            `memory budget: ${budget.rows.map((row) => `${row.component} ${String(row.memoryMb)}M`).join(", ")}; total limits ${String(budget.memoryMb)} MB (reservations ${String(budget.reserveMb)} MB)`,
        ],
    }
}

/** The images of the selected components, pinned by contexts/package/stack/pins.yaml. */
export const ciImages = (components: Readonly<Record<string, CiComponent>>, selected: readonly string[], infraDir: string): Record<string, string> =>
    resolveImages(Object.fromEntries(selected.map((name) => [name, componentOf(components, name).image])), infraDir)
