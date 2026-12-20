import { stringify } from "yaml"
import { shellQuote } from "../../infra/ssh.js"
import { authDir } from "../edge.js"
import { componentEntry, pinsOf } from "../catalog.js"
import { unchanged } from "../model.js"
import type { AddonProvider, ApplyStep, Health, ProviderContext } from "../model.js"
import type { ObservedService } from "../probe.js"
import { exposedHosts, mebibytes } from "../schema.js"
import type { Addon, Component, K3sPlatform } from "../schema.js"

/**
 * The monitoring providers. `monitor` is a swarm stack of components (prometheus, grafana, loki, alertmanager, alloy, node-exporter, cadvisor,
 * socket-proxy...), each declared with its image, retention, limits and whether its UI is exposed at `<component>.<addon zone>` behind auth; the
 * stack is adopted as it runs (it is deployed by `starci vps monitor up`), so the plan judges each component and never redeploys it.
 * `monitor-agent` is the agents of a host (alloy and node-exporter, and cadvisor on docker) that ship metrics and logs to a monitor named by
 * `shipTo: <host>/<monitor addon>`: a global swarm stack on docker, DaemonSets on k3s. Central and agents can therefore live on different VPSes.
 */

const q = shellQuote

const serviceOf = (context: ProviderContext, stack: string, componentName: string): ObservedService | undefined => context.observed.services.find((entry) => entry.name === `${stack}_${componentName}`)

/** The image of a service without its digest. */
const imageTag = (image: string): string => image.split("@")[0] ?? image

/** A component's judgement: what runs against what the file says. */
/** The image a component declares: its own image:, else the pin of the catalog entry its stack and name are (`<repository>:<version>`). */
const declaredImage = (addon: Addon, componentName: string, component: Component, context: ProviderContext): string | undefined => {
    if (component.image !== undefined) return component.image
    const known = componentEntry(context.config.catalog, addon.stack ?? addon.name, componentName)
    const pin = known === undefined ? undefined : pinsOf(known)[0]
    const resolved = pin === undefined ? undefined : context.images.pins?.[pin.pin]
    return resolved === undefined ? undefined : imageTag(resolved)
}

/** What brings a blocked component to the file: its catalog toggle and the owner's verb, when the catalog knows it. */
const ownerLine = (addon: Addon, componentName: string, context: ProviderContext): string | undefined => {
    const known = componentEntry(context.config.catalog, addon.stack ?? addon.name, componentName)
    if (known?.install.by !== "owner-verb") return undefined
    const running = serviceOf(context, addon.stack ?? addon.name, componentName) !== undefined
    return running ? `${componentName}: ${known.install.verb} ${context.config.host} brings it to the file` : `${componentName}: turn on ${known.install.toggle}, then ${known.install.verb} ${context.config.host}`
}

const judgeComponent = (addon: Addon, componentName: string, component: Component, service: ObservedService | undefined, context: ProviderContext): { readonly ok: boolean; readonly line: string } => {
    const declared = declaredImage(addon, componentName, component, context)
    const exposed = exposedHosts(addon).find((entry) => entry.component === componentName)
    const where = exposed === undefined ? "" : `, ${exposed.host} (${{ app: "its own login", basic: "edge basic-auth", public: "public" }[exposed.auth]})`
    if (service === undefined) return { ok: false, line: `${componentName}: not running in ${addon.stack ?? ""}${where}` }
    const problems: string[] = []
    if (declared !== undefined && imageTag(service.image) !== declared) problems.push(`image ${imageTag(service.image)}, declared ${declared}`)
    if (service.running < service.desired || service.desired === 0) problems.push(`${String(service.running)}/${String(service.desired)}`)
    if (component.retention !== undefined && componentName === "prometheus") {
        const arg = service.args.find((entry) => entry.startsWith("--storage.tsdb.retention.time="))
        if (arg?.split("=")[1] !== component.retention) problems.push(`retention ${arg?.split("=")[1] ?? "default"}, declared ${component.retention}`)
    }
    if (component.limits !== undefined && (Math.abs(service.limits.cpus - component.limits.cpus) > 0.001 || Math.abs(service.limits.memoryMib - mebibytes(component.limits.memory)) > 1)) {
        problems.push(`limits ${String(service.limits.cpus)} CPU/${String(Math.round(service.limits.memoryMib))} MiB, declared ${String(component.limits.cpus)}/${String(mebibytes(component.limits.memory))}`)
    }
    const retention = component.retention === undefined || componentName === "prometheus" ? "" : `, retention ${component.retention} (its own config, not read)`
    const routes = component.routes === undefined ? "" : `, routes ${component.routes.join(", ")} (alertmanager config, not read)`
    const limits = service.limits.cpus === 0 && service.limits.memoryMib === 0 ? "no limits" : `${String(service.limits.cpus)} CPU/${String(Math.round(service.limits.memoryMib))} MiB`
    return { ok: problems.length === 0, line: `${componentName}: ${imageTag(service.image)} ${String(service.running)}/${String(service.desired)}, ${limits}${retention}${routes}${where}${problems.length === 0 ? "" : ` -- differs: ${problems.join("; ")}`}` }
}

/** The monitor's memory budget: the sum of its components' limits (declared, else what runs) against the host's memory. */
export const monitorBudget = (addon: Addon, context: ProviderContext): { readonly limitMib: number; readonly unlimited: readonly string[] } => {
    const stack = addon.stack ?? addon.name
    let limitMib = 0
    const unlimited: string[] = []
    for (const [componentName, component] of Object.entries(addon.components ?? {})) {
        const declared = component.limits === undefined ? undefined : mebibytes(component.limits.memory)
        const running = serviceOf(context, stack, componentName)?.limits.memoryMib ?? 0
        const mib = declared ?? running
        if (mib > 0) limitMib += mib
        else unlimited.push(componentName)
    }
    return { limitMib, unlimited }
}

const budgetLine = (addon: Addon, context: ProviderContext): string => {
    const budget = monitorBudget(addon, context)
    const memory = context.observed.memory
    const over = addon.budget !== undefined && budget.limitMib > mebibytes(addon.budget)
    return `budget: ${String(Math.round(budget.limitMib))} MiB of component limits${addon.budget === undefined ? "" : ` against ${addon.budget} declared${over ? " -- OVER" : ""}`}; the host has ${String(memory.availableMib)} MiB available of ${String(memory.totalMib)}${budget.unlimited.length === 0 ? "" : `; no limit: ${budget.unlimited.join(", ")}`}`
}

export const monitorAddon: AddonProvider = {
    kind: "monitor",
    plan: (addon, context) => {
        const stack = addon.stack ?? addon.name
        const subject = `addon ${addon.name} (monitor stack ${stack} on ${addon.on}, adopted)`
        if (!context.observed.stacks.includes(stack)) return { subject, action: "blocked", detail: [`no stack ${stack}: a monitor is deployed by starci vps monitor up, then adopted here`], steps: [] }
        const judged = Object.entries(addon.components ?? {}).map(([componentName, component]) => ({ componentName, ...judgeComponent(addon, componentName, component, serviceOf(context, stack, componentName), context) }))
        const declared = new Set(Object.keys(addon.components ?? {}).map((componentName) => `${stack}_${componentName}`))
        const extra = context.observed.services.filter((service) => service.stack === stack && !declared.has(service.name)).map((service) => service.name)
        const detail = [...judged.map((entry) => entry.line), budgetLine(addon, context), ...(extra.length === 0 ? [] : [`undeclared in the stack, left alone: ${extra.join(", ")}`]), ...(addon.targets === undefined ? [] : [`targets: ${addon.targets.join(", ")} (scraped through their agents and the stack's own config)`])]
        const budget = monitorBudget(addon, context)
        if (addon.budget !== undefined && budget.limitMib > mebibytes(addon.budget)) return { subject, action: "blocked", detail: [...detail, `the components' limits exceed the monitor budget ${addon.budget}: lower a limit or raise the budget`], steps: [] }
        const owners = judged.filter((entry) => !entry.ok).flatMap((entry) => ownerLine(addon, entry.componentName, context) ?? [])
        if (judged.some((entry) => !entry.ok)) return { subject, action: "blocked", detail: [...detail, "an adopted stack is never redeployed by host apply: its owner's verb (starci vps monitor up) brings it to the file", ...owners], steps: [] }
        return unchanged(subject, ...detail)
    },
    status: (addon, context) => {
        const stack = addon.stack ?? addon.name
        const parts: Health[] = Object.entries(addon.components ?? {}).map(([componentName, component]) => {
            const service = serviceOf(context, stack, componentName)
            const usage = context.observed.stats[`${stack}_${componentName}`]
            const exposed = exposedHosts(addon).find((entry) => entry.component === componentName)
            return {
                subject: componentName,
                up: service === undefined ? false : service.running >= Math.max(1, service.desired),
                detail: service === undefined ? "not running" : `${imageTag(service.image)} ${String(service.running)}/${String(service.desired)}${exposed === undefined ? "" : `, ${exposed.host}`}`,
                usage: usage ?? null,
                limits: component.limits ?? (service !== undefined && service.limits.cpus > 0 ? { cpus: service.limits.cpus, memory: `${String(Math.round(service.limits.memoryMib))}m` } : null),
            }
        })
        return { subject: `addon ${addon.name}`, up: parts.every((part) => part.up === true), detail: `${String(parts.filter((part) => part.up === true).length)}/${String(parts.length)} components up`, usage: null, limits: null, parts }
    },
}

// ---------------------------------------------------------------------------------------------------------------- agents

/** The endpoints an agent ships to: the central monitor's exposed prometheus and loki, with its basic-auth user; undefined when not on this host. */
export const shipEndpoints = (addon: Addon, context: ProviderContext): { readonly metrics?: string; readonly logs?: string; readonly user: string; readonly passwordFile: string } | undefined => {
    const [host, centralName] = (addon.shipTo ?? "").split("/")
    if (host !== context.config.host) return undefined
    const central = context.config.addons.find((entry) => entry.name === centralName)
    if (central === undefined) return undefined
    const hosts = exposedHosts(central)
    const prometheus = hosts.find((entry) => entry.component === "prometheus")
    const loki = hosts.find((entry) => entry.component === "loki")
    return {
        ...(prometheus === undefined ? {} : { metrics: `https://${prometheus.host}/api/v1/write` }),
        ...(loki === undefined ? {} : { logs: `https://${loki.host}/loki/api/v1/push` }),
        user: central.name,
        passwordFile: `${authDir(central.name)}/password`,
    }
}

/** The agents of an addon: declared, else alloy and node-exporter (and cadvisor on docker). */
const agentNames = (addon: Addon, onK3s: boolean): string[] => (addon.components === undefined ? ["alloy", "node-exporter", ...(onK3s ? [] : ["cadvisor"])] : Object.keys(addon.components))

/** Alloy's config: scrape the node exporter (and cadvisor), tail the pod logs on k3s, ship both with basic auth read from a mounted file. */
export const alloyConfig = (input: { readonly host: string; readonly metrics?: string; readonly logs?: string; readonly user: string; readonly k3s: boolean; readonly cadvisor: boolean }): string => {
    const auth = (indent: string): string => `${indent}basic_auth {\n${indent}  username = "${input.user}"\n${indent}  password_file = "/etc/ship/password"\n${indent}}`
    const lines: string[] = []
    if (input.metrics !== undefined) {
        const targets = [`{"__address__" = "127.0.0.1:9100", "host" = "${input.host}"}`, ...(input.cadvisor ? [`{"__address__" = "cadvisor:8080", "host" = "${input.host}"}`] : [])]
        lines.push(`prometheus.scrape "node" {\n  targets = [${targets.join(", ")}]\n  forward_to = [prometheus.remote_write.central.receiver]\n}`, `prometheus.remote_write "central" {\n  endpoint {\n    url = "${input.metrics}"\n${auth("    ")}\n  }\n}`)
        // On k3s: every pod of this node annotated prometheus.io/scrape=true (the catalog's charts set it), at its prometheus.io/port and path.
        if (input.k3s) {
            lines.push(
                `discovery.kubernetes "pods" {\n  role = "pod"\n  selectors {\n    role  = "pod"\n    field = "spec.nodeName=" + coalesce(sys.env("NODE_NAME"), constants.hostname)\n  }\n}`,
                [
                    `discovery.relabel "pods" {`,
                    `  targets = discovery.kubernetes.pods.targets`,
                    `  rule {\n    source_labels = ["__meta_kubernetes_pod_annotation_prometheus_io_scrape"]\n    regex         = "true"\n    action        = "keep"\n  }`,
                    `  rule {\n    source_labels = ["__meta_kubernetes_pod_ip", "__meta_kubernetes_pod_annotation_prometheus_io_port"]\n    regex         = "(.+);(\\d+)"\n    replacement   = "$1:$2"\n    target_label  = "__address__"\n  }`,
                    `  rule {\n    source_labels = ["__meta_kubernetes_pod_annotation_prometheus_io_path"]\n    regex         = "(.+)"\n    target_label  = "__metrics_path__"\n  }`,
                    `  rule {\n    source_labels = ["__meta_kubernetes_namespace"]\n    target_label  = "namespace"\n  }`,
                    `  rule {\n    source_labels = ["__meta_kubernetes_pod_name"]\n    target_label  = "pod"\n  }`,
                    `  rule {\n    target_label = "host"\n    replacement  = "${input.host}"\n  }`,
                    `}`,
                ].join("\n"),
                `prometheus.scrape "pods" {\n  targets    = discovery.relabel.pods.output\n  forward_to = [prometheus.remote_write.central.receiver]\n}`,
            )
        }
    }
    if (input.logs !== undefined && input.k3s) {
        lines.push(
            `local.file_match "pods" {\n  path_targets = [{"__path__" = "/var/log/pods/*/*/*.log", "host" = "${input.host}"}]\n}`,
            `loki.source.file "pods" {\n  targets = local.file_match.pods.targets\n  forward_to = [loki.write.central.receiver]\n}`,
            `loki.write "central" {\n  endpoint {\n    url = "${input.logs}"\n${auth("    ")}\n  }\n}`,
        )
    }
    return `${lines.join("\n\n")}\n`
}

/** The k3s manifests of the agents: a namespace, the ship secret is made by the step, a node-exporter and an alloy DaemonSet on the host network. */
export const agentManifests = (addon: Addon, namespace: string, images: ProviderContext["images"], config: string): string => {
    const names = agentNames(addon, true)
    const docs: unknown[] = [{ apiVersion: "v1", kind: "Namespace", metadata: { name: namespace } }]
    const daemonSet = (componentName: string, container: Record<string, unknown>, volumes: unknown[]): unknown => ({
        apiVersion: "apps/v1",
        kind: "DaemonSet",
        metadata: { name: `${addon.name}-${componentName}`, namespace, labels: { "app.kubernetes.io/name": componentName, "app.kubernetes.io/part-of": addon.name } },
        spec: {
            selector: { matchLabels: { "app.kubernetes.io/name": componentName, "app.kubernetes.io/part-of": addon.name } },
            template: { metadata: { labels: { "app.kubernetes.io/name": componentName, "app.kubernetes.io/part-of": addon.name } }, spec: { ...(componentName === "alloy" ? { serviceAccountName: `${addon.name}-alloy` } : {}), hostNetwork: true, hostPID: componentName === "node-exporter", tolerations: [{ operator: "Exists" }], containers: [container], volumes } },
        },
    })
    const limits = (componentName: string, cpu: string, memory: string): Record<string, unknown> => {
        const declared = addon.components?.[componentName]?.limits
        return { limits: { cpu: declared === undefined ? cpu : String(declared.cpus), memory: declared === undefined ? memory : `${String(mebibytes(declared.memory))}Mi` } }
    }
    if (names.includes("node-exporter")) {
        docs.push(
            daemonSet(
                "node-exporter",
                { name: "node-exporter", image: images.nodeExporter, args: ["--path.rootfs=/host", "--web.listen-address=127.0.0.1:9100"], resources: limits("node-exporter", "200m", "128Mi"), volumeMounts: [{ name: "root", mountPath: "/host", readOnly: true, mountPropagation: "HostToContainer" }] },
                [{ name: "root", hostPath: { path: "/" } }],
            ),
        )
    }
    if (names.includes("alloy")) {
        // Alloy reads the pods of its node to scrape the annotated ones: a service account allowed to list and watch pods, nothing more.
        docs.push(
            { apiVersion: "v1", kind: "ServiceAccount", metadata: { name: `${addon.name}-alloy`, namespace } },
            { apiVersion: "rbac.authorization.k8s.io/v1", kind: "ClusterRole", metadata: { name: `${addon.name}-alloy-pods` }, rules: [{ apiGroups: [""], resources: ["pods"], verbs: ["get", "list", "watch"] }] },
            { apiVersion: "rbac.authorization.k8s.io/v1", kind: "ClusterRoleBinding", metadata: { name: `${addon.name}-alloy-pods` }, roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "ClusterRole", name: `${addon.name}-alloy-pods` }, subjects: [{ kind: "ServiceAccount", name: `${addon.name}-alloy`, namespace }] },
        )
        docs.push({ apiVersion: "v1", kind: "ConfigMap", metadata: { name: `${addon.name}-alloy`, namespace }, data: { "config.alloy": config } })
        docs.push(
            daemonSet(
                "alloy",
                {
                    name: "alloy",
                    image: images.alloy,
                    args: ["run", "/etc/alloy/config.alloy", "--storage.path=/var/lib/alloy", "--server.http.listen-addr=127.0.0.1:12345"],
                    resources: limits("alloy", "500m", "512Mi"),
                    env: [{ name: "NODE_NAME", valueFrom: { fieldRef: { fieldPath: "spec.nodeName" } } }],
                    volumeMounts: [
                        { name: "config", mountPath: "/etc/alloy" },
                        { name: "ship", mountPath: "/etc/ship", readOnly: true },
                        { name: "pods", mountPath: "/var/log/pods", readOnly: true },
                        { name: "data", mountPath: "/var/lib/alloy" },
                    ],
                },
                [
                    { name: "config", configMap: { name: `${addon.name}-alloy` } },
                    { name: "ship", secret: { secretName: `${addon.name}-ship` } },
                    { name: "pods", hostPath: { path: "/var/log/pods" } },
                    { name: "data", emptyDir: {} },
                ],
            ),
        )
    }
    return docs.map((doc) => stringify(doc, { lineWidth: 0 })).join("---\n")
}

/** The global swarm stack of the agents on a docker platform. */
export const agentStack = (addon: Addon, images: ProviderContext["images"], network: string): string => {
    const names = agentNames(addon, false)
    const services: Record<string, unknown> = {}
    const global = (cpus: string, memory: string) => ({ mode: "global", resources: { limits: { cpus, memory } } })
    if (names.includes("node-exporter")) services["node-exporter"] = { image: images.nodeExporter, command: ["--path.rootfs=/host"], volumes: ["/:/host:ro,rslave"], networks: ["agents"], deploy: global("0.2", "128M") }
    if (names.includes("cadvisor")) services.cadvisor = { image: images.cadvisor, volumes: ["/:/rootfs:ro", "/var/run:/var/run:ro", "/sys:/sys:ro", "/var/lib/docker/:/var/lib/docker:ro"], networks: ["agents"], deploy: global("0.5", "256M") }
    if (names.includes("alloy")) {
        services.alloy = {
            image: images.alloy,
            command: ["run", "/etc/alloy/config.alloy", "--storage.path=/var/lib/alloy"],
            configs: [{ source: "alloy_config", target: "/etc/alloy/config.alloy" }],
            secrets: [{ source: "ship_password", target: "/etc/ship/password" }],
            networks: ["agents", network],
            deploy: global("0.5", "512M"),
        }
    }
    return stringify(
        {
            version: "3.8",
            services,
            configs: { alloy_config: { external: true, name: "${ALLOY_CONFIG}" } },
            secrets: { ship_password: { external: true, name: "${SHIP_SECRET}" } },
            networks: { agents: { driver: "overlay" }, [network]: { external: true } },
        },
        { lineWidth: 0 },
    )
}

const k3sOf = (context: ProviderContext, name: string): K3sPlatform | undefined => {
    const platform = context.config.platforms[name]
    return platform?.kind === "k3s" ? platform : undefined
}

export const monitorAgentAddon: AddonProvider = {
    kind: "monitor-agent",
    plan: (addon, context) => {
        const k3s = k3sOf(context, addon.on)
        const names = agentNames(addon, k3s !== undefined)
        const subject = `addon ${addon.name} (agents ${names.join(", ")} on ${addon.on}, ship to ${addon.shipTo ?? ""})`
        const ship = shipEndpoints(addon, context)
        if (ship === undefined) return { subject, action: "blocked", detail: [`${addon.shipTo ?? ""} is another host: shipping across hosts needs that monitor's credentials, sealed by the owner (not built)`], steps: [] }
        const notes: string[] = []
        if (ship.metrics === undefined) notes.push("the central monitor exposes no prometheus: metrics are not shipped")
        if (ship.logs === undefined) notes.push("the central monitor exposes no loki: logs are not shipped")
        const centralStack = context.config.addons.find((entry) => entry.name === (addon.shipTo ?? "").split("/")[1])?.stack
        const prometheus = centralStack === undefined ? undefined : serviceOf(context, centralStack, "prometheus")
        if (ship.metrics !== undefined && prometheus !== undefined && !prometheus.args.includes("--web.enable-remote-write-receiver")) notes.push("the central prometheus does not take remote write yet (--web.enable-remote-write-receiver, its owner's verb): metrics wait for it")
        const config = alloyConfig({ host: `${context.config.host}/${addon.on}`, ...(ship.metrics === undefined ? {} : { metrics: ship.metrics }), ...(ship.logs === undefined ? {} : { logs: ship.logs }), user: ship.user, k3s: k3s !== undefined, cadvisor: names.includes("cadvisor") })
        if (k3s !== undefined) {
            const namespace = addon.namespace ?? "monitoring"
            const seen = context.observed.k3s.find((entry) => entry.platform === addon.on)
            if (seen?.reached !== true) return { subject, action: "blocked", detail: [`the cluster of ${addon.on} was not read (its ssh: { user, key })`], steps: [] }
            const present = names.map((componentName) => [componentName, seen.workloads.find((w) => w.namespace === namespace && w.kind === "DaemonSet" && w.name === `${addon.name}-${componentName}`)] as const)
            const detail = present.map(([componentName, w]) => (w === undefined ? `${componentName}: add a DaemonSet in ${namespace}` : `${componentName}: DaemonSet ${String(w.ready)}/${String(w.wanted)}`))
            if (present.every(([, w]) => w !== undefined && w.ready >= w.wanted)) return unchanged(subject, ...detail, ...notes)
            if (k3s.ssh === undefined) return { subject, action: "blocked", detail: [...detail, `the host cannot reach the cluster's kubectl (${addon.on} has no ssh: { user, key })`], steps: [] }
            const ip = k3s.vm?.ip ?? "127.0.0.1"
            const kube = (command: string): string => `ssh -o BatchMode=yes -o ConnectTimeout=10 -i "$HOME"/${q(k3s.ssh?.key.slice(2) ?? "")} ${q(`${k3s.ssh?.user ?? ""}@${ip}`)} ${q(`KUBECONFIG=$HOME/.kube/config ${command}`)}`
            const step: ApplyStep = {
                id: `addon.${addon.name}.daemonsets`,
                summary: `apply the agents ${names.join(", ")} as DaemonSets in ${namespace} on ${addon.on}, shipping to ${addon.shipTo ?? ""}`,
                root: false,
                script: [
                    "set -euo pipefail",
                    `${kube(`kubectl create namespace ${namespace} --dry-run=client -o yaml | kubectl apply -f -`)} </dev/null`,
                    // The ship password is read on the host by sudo and piped into the cluster; it is in no argv and never printed.
                    `sudo -n cat ${q(ship.passwordFile)} | ${kube(`kubectl -n ${namespace} create secret generic ${addon.name}-ship --from-file=password=/dev/stdin --dry-run=client -o yaml | kubectl apply -f -`)}`,
                    `${kube("kubectl apply -f -")} <<'STARCI_AGENTS'`,
                    agentManifests(addon, namespace, context.images, config).trimEnd(),
                    "STARCI_AGENTS",
                ].join("\n"),
            }
            return { subject, action: present.some(([, w]) => w !== undefined) ? "update" : "create", detail: [...detail, ...notes], steps: [step] }
        }
        const services = names.map((componentName) => [componentName, serviceOf(context, addon.name, componentName)] as const)
        const detail = services.map(([componentName, s]) => (s === undefined ? `${componentName}: add (global)` : `${componentName}: ${String(s.running)}/${String(s.desired)}`))
        if (services.every(([, s]) => s !== undefined && s.running >= s.desired)) return unchanged(subject, ...detail, ...notes)
        const network = context.config.edge?.network ?? "edge"
        const step: ApplyStep = {
            id: `addon.${addon.name}.stack`,
            summary: `deploy the global agent stack ${addon.name} (${names.join(", ")})`,
            root: true,
            script: [
                "set -euo pipefail",
                `export ALLOY_CONFIG=${q(`${addon.name}_alloy_`)}$(printf '%s' ${q(config)} | sha256sum | cut -c1-12)`,
                `docker config inspect "$ALLOY_CONFIG" >/dev/null 2>&1 || printf '%s' ${q(config)} | docker config create "$ALLOY_CONFIG" - >/dev/null`,
                `export SHIP_SECRET=${q(`${addon.name}_ship_`)}$(sha256sum < ${q(ship.passwordFile)} | cut -c1-12)`,
                `docker secret inspect "$SHIP_SECRET" >/dev/null 2>&1 || docker secret create "$SHIP_SECRET" - < ${q(ship.passwordFile)} >/dev/null`,
                `docker stack deploy -c - ${q(addon.name)} <<'STARCI_AGENTS'`,
                agentStack(addon, context.images, network).trimEnd(),
                "STARCI_AGENTS",
            ].join("\n"),
        }
        return { subject, action: services.some(([, s]) => s !== undefined) ? "update" : "create", detail: [...detail, ...notes], steps: [step] }
    },
    status: (addon, context) => {
        const k3s = k3sOf(context, addon.on)
        const names = agentNames(addon, k3s !== undefined)
        const parts: Health[] = names.map((componentName) => {
            if (k3s !== undefined) {
                const w = context.observed.k3s.find((entry) => entry.platform === addon.on)?.workloads.find((entry) => entry.kind === "DaemonSet" && entry.name === `${addon.name}-${componentName}`)
                return { subject: componentName, up: w === undefined ? false : w.ready >= w.wanted, detail: w === undefined ? "not deployed" : `DaemonSet ${String(w.ready)}/${String(w.wanted)}`, usage: null, limits: addon.components?.[componentName]?.limits ?? null }
            }
            const s = serviceOf(context, addon.name, componentName)
            return { subject: componentName, up: s === undefined ? false : s.running >= s.desired, detail: s === undefined ? "not deployed" : `${String(s.running)}/${String(s.desired)}`, usage: context.observed.stats[`${addon.name}_${componentName}`] ?? null, limits: addon.components?.[componentName]?.limits ?? null }
        })
        return { subject: `addon ${addon.name}`, up: parts.every((part) => part.up === true), detail: `${String(parts.filter((part) => part.up === true).length)}/${String(parts.length)} agents up, ship to ${addon.shipTo ?? ""}`, usage: null, limits: null, parts }
    },
}
