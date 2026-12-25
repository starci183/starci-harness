import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../errors.js"
import type { DesiredFile } from "./drift.js"
import { resolveImages } from "./policy.js"
import type { ManagedServer, VpsPolicy } from "./policy.js"
import type { PlanStep, VpsPlan } from "./plan.js"
import { shellQuote } from "./ssh.js"

/**
 * The host collector of the monitoring (contexts/machine/monitoring/collector.yaml): the compose project of infra/vps/services/collector on a
 * Docker host, which pushes the host's, its containers' and its apps' metrics, logs and traces to the one ingest door of the monitoring
 * centre (the Helm chart charts/monitor). Never a Swarm stack; the host roles catalog deploys it as `monitor.collector` (kind host-compose).
 * Nothing here reaches a server; the push token reaches it only on the step's stdin, never in the plan.
 */

const NAME = /^[a-z][a-z0-9-]*$/
const ABSOLUTE = /^\/[A-Za-z0-9._/-]+$/
const DNS = /^[a-z0-9][a-z0-9_.-]*$/

/** The services of the collector, each with its pinned image and its limits. */
export const COLLECTOR_SERVICES = ["socket-proxy", "node-exporter", "cadvisor", "alloy"] as const

const member = z.strictObject({
    image: z.strictObject({ image: z.string().regex(/^[a-z0-9./-]+$/), pin: z.string().min(1) }),
    limits: z.strictObject({ cpus: z.string().regex(/^\d+\.\d+$/), memory: z.string().regex(/^\d+M$/) }),
})

const serviceSchema = z.strictObject({
    schema: z.literal("starci/host-compose-service"),
    name: z.literal("collector"),
    kind: z.literal("host-compose"),
    role: z.string().regex(NAME),
    purpose: z.string().min(1),
    project: z.string().regex(NAME),
    dir: z.string().regex(ABSOLUTE),
    network: z.string().regex(NAME),
    alias: z.string().regex(NAME),
    door: z.string().regex(DNS),
    sealed: z.string().regex(/^[a-z][A-Za-z0-9]*$/),
    services: z.record(z.enum(COLLECTOR_SERVICES), member),
})

/** The collector service of the infra folder, with its folder and its two templates. */
export interface CollectorService extends z.infer<typeof serviceSchema> {
    readonly folder: string
    readonly composeTemplate: string
    readonly configTemplate: string
}

/** The folder of the service in an infra tree. */
export const collectorFolder = (infraDir: string): string => join(infraDir, "vps", "services", "collector")

const readText = (file: string): string => {
    if (!existsSync(file)) throw new Refusal("INFRA_INVALID", `${file} is missing: the collector is the folder's service.yaml, compose.yaml and config.alloy`)
    return readFileSync(file, "utf8")
}

/** Loads and validates infra/vps/services/collector. */
export const loadCollector = (infraDir: string): CollectorService => {
    const folder = collectorFolder(infraDir)
    const file = join(folder, "service.yaml")
    const parsed = serviceSchema.safeParse(parse(readText(file)))
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    return { ...parsed.data, folder, composeTemplate: readText(join(folder, "compose.yaml")), configTemplate: readText(join(folder, "config.alloy")) }
}

/** The two files the host holds. */
export interface CollectorRender {
    readonly compose: string
    readonly config: string
}

const fill = (template: string, tokens: Readonly<Record<string, string>>, name: string): string =>
    template.replace(/\{\{([A-Za-z0-9._-]+)\}\}/g, (_all, key: string) => {
        const value = tokens[key]
        if (value === undefined) throw new Refusal("INFRA_INVALID", `${name} names {{${key}}}, which the collector does not fill`)
        return value
    })

/**
 * Fills the templates for a server: its id, the centre's door (`monitor.door`, else the service's), the edge it scrapes (`monitor.edge`,
 * else the edge stack's proxy) and the edge network.
 */
export const renderCollector = (policy: VpsPolicy, server: ManagedServer, service: CollectorService, infraDir: string): CollectorRender => {
    const images = resolveImages(Object.fromEntries(COLLECTOR_SERVICES.map((name) => [name, service.services[name].image])), infraDir)
    const tokens: Record<string, string> = {
        project: service.project,
        network: service.network,
        alias: service.alias,
        server: server.id,
        door: server.monitor?.door ?? service.door,
        "edge.host": server.monitor?.edge ?? `tasks.${policy.edge.stack}_proxy`,
        "edge.network": policy.swarm.network,
        ...Object.fromEntries(COLLECTOR_SERVICES.flatMap((name) => [
            [`image.${name}`, images[name] ?? ""],
            [`cpus.${name}`, service.services[name].limits.cpus],
            [`memory.${name}`, service.services[name].limits.memory],
        ])),
    }
    return { compose: fill(service.composeTemplate, tokens, "compose.yaml"), config: fill(service.configTemplate, tokens, "config.alloy") }
}

/** The files a run writes, for the read-only config drift. */
export const collectorDesiredFiles = (service: CollectorService, render: CollectorRender): DesiredFile[] => [
    { path: `${service.dir}/compose.yaml`, label: `${service.project}/compose.yaml`, content: render.compose },
    { path: `${service.dir}/config.alloy`, label: `${service.project}/config.alloy`, content: render.config },
]

const MARKER = "STARCI_EOF"

const writeFile = (file: string, content: string): string => {
    if (content.includes(MARKER)) throw new Refusal("VPS_PLAN_INVALID", `a file the plan writes holds ${MARKER}`)
    const quoted = shellQuote(file)
    return [`cat > ${quoted}.starci-new <<'${MARKER}'`, content.trimEnd(), MARKER, `if cmp -s ${quoted}.starci-new ${quoted}; then rm -f ${quoted}.starci-new; else mv ${quoted}.starci-new ${quoted}; C=changed; fi`].join("\n")
}

const step = (id: string, summary: string, script: string, secrets: PlanStep["secrets"] = []): PlanStep => ({ id, summary, root: true, script: script.trim(), secrets })

const composeOf = (service: CollectorService): string => `docker compose -p ${shellQuote(service.project)} -f ${shellQuote(`${service.dir}/compose.yaml`)}`

/** Writes the project, its push token among it, and brings it up; a changed file or token recreates the collector that read it. */
export const collectorUpPlan = (service: CollectorService, render: CollectorRender, edgeNetwork: string, serverId: string): VpsPlan => {
    const dir = shellQuote(service.dir)
    const token = shellQuote(`${service.dir}/push-token`)
    const compose = composeOf(service)
    const networks = [service.network, edgeNetwork].map((network) => {
        const quoted = shellQuote(network)
        return `docker network inspect ${quoted} >/dev/null 2>&1 || { if [ "$SWARM" = active ]; then docker network create --driver overlay --attachable ${quoted} >/dev/null; else docker network create ${quoted} >/dev/null; fi; C=changed; }`
    })
    return {
        verb: "collector up",
        server: serverId,
        steps: [
            step("collector-networks", `the networks ${service.network} and ${edgeNetwork} the collector joins`, ["C=unchanged", "SWARM=$(docker info --format '{{.Swarm.LocalNodeState}}')", ...networks, 'echo "$C"'].join("\n")),
            step(
                "collector",
                `the compose project ${service.project} under ${service.dir}: ${COLLECTOR_SERVICES.join(", ")}`,
                [
                    "C=unchanged",
                    `mkdir -p ${dir}; chmod 700 ${dir}`,
                    writeFile(`${service.dir}/compose.yaml`, render.compose),
                    writeFile(`${service.dir}/config.alloy`, render.config),
                    `(umask 077; printf '%s' "$MONITOR_PUSH_TOKEN" > ${token}.starci-new)`,
                    `if cmp -s ${token}.starci-new ${token}; then rm -f ${token}.starci-new; else mv ${token}.starci-new ${token}; C=changed; fi`,
                    // compose does not see a change inside a mounted file, so a changed one recreates its reader.
                    `if [ "$C" = changed ]; then ${compose} up -d --force-recreate --remove-orphans >/dev/null; else [ "$(${compose} ps --status running -q | wc -l)" = ${String(COLLECTOR_SERVICES.length)} ] || { ${compose} up -d >/dev/null; C=changed; }; fi`,
                    'echo "$C"',
                ].join("\n"),
                ["MONITOR_PUSH_TOKEN"],
            ),
        ],
        notes: [`the collector publishes no port; it pushes to the door of the monitoring centre with the sealed ${service.sealed}`],
    }
}

/** The collector down; its send position and queue volume stays. */
export const collectorDownPlan = (service: CollectorService, serverId: string): VpsPlan => ({
    verb: "collector down",
    server: serverId,
    steps: [step("down", `the compose project ${service.project} down (its volume kept)`, `[ -f ${shellQuote(`${service.dir}/compose.yaml`)} ] || { echo unchanged; exit 0; }\nif [ -z "$(${composeOf(service)} ps -q || true)" ]; then echo unchanged; exit 0; fi\n${composeOf(service)} down >/dev/null\necho changed`)],
    notes: ["no app stack is touched; the networks stay while an app stack is on them"],
})

/** The read-only doctor's call: every container runs and the last five minutes hold no refused push. Its last line is `ok ...` or `fail ...`. */
export const collectorPingScript = (service: CollectorService): string => {
    const compose = composeOf(service)
    return `
N=$(${compose} ps --status running -q 2>/dev/null | wc -l)
REFUSED=$(${compose} logs --since 5m alloy 2>/dev/null | grep -cE 'status(_code)?=(401|403)|server returned HTTP status (401|403)' || true)
if [ "$N" != ${String(COLLECTOR_SERVICES.length)} ]; then echo "fail $N of ${String(COLLECTOR_SERVICES.length)} containers run"
elif [ "$REFUSED" != 0 ]; then echo "fail the door refused this host's token $REFUSED times in 5 minutes"
else echo "ok ${String(COLLECTOR_SERVICES.length)} containers run, no refused push in 5 minutes"; fi`.trim()
}
