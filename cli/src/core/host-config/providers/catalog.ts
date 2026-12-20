import { createHash } from "node:crypto"
import { stringify } from "yaml"
import { byCodeUnit } from "../../../shared/rule-paths.js"
import { shellQuote } from "../../infra/ssh.js"
import { categoryZone, componentEntry, entryLimits, pinsOf, servicesOf, toolHost } from "../catalog.js"
import type { CatalogEntry, CatalogSecret, CatalogService, Category } from "../catalog.js"
import { unchanged } from "../model.js"
import type { AddonProvider, ApplyStep, Change, Health, ProviderContext } from "../model.js"
import type { ObservedK3s, ObservedService } from "../probe.js"
import { catalogHosts, mebibytes } from "../schema.js"
import type { Addon, HostConfig, K3sPlatform } from "../schema.js"

/**
 * The provider of a catalog addon (`use: <id>` whose entry is not a slice-1 kind): it renders the entry for this host and plans it.
 *
 * - `stack`: one swarm stack named as the addon, its services capped by the entry's limits, every config and secret named by its content's
 *   hash, every service labelled with the render's hash (the plan compares that label, never the file), a service with a UI on the edge
 *   network and every other non-internal one on the monitoring network with the scrape labels the monitor's Prometheus discovers.
 * - `containers`: plain capped containers `<addon>-<service>` of a docker daemon that is no swarm (the build daemon), compared by image,
 *   caps and render label.
 * - `helm`: a HelmChart object of k3s's own Helm controller (no helm binary), its values rendered here, a secret value filled in on the
 *   target, plus an Ingress per host name; judged by the chart's version and render annotation and the namespace's ready workloads.
 * - `manifest`: release manifests fetched on the host and applied only when their sha256 matches.
 * - `owner-verb`, `builtin`, `part-of`: nothing deployed here; judged (running, or served by the entry it is part of).
 *
 * A secret is made or read on the target only (contexts/harness/host-config.md "Secrets"): a generated one once, in a root-only file under
 * /etc/starci-host/<addon>/; an owner-sealed one at /etc/starci-host/sealed/<addon>/<name>, written by the owner's one-line seal command.
 * A required seal that is missing ends the addon's step `needs-seal` (exit 4, HOST_NEEDS_SEAL) and the rest of the plan still runs.
 */

const q = shellQuote
const sha12 = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12)
const RENDER = "starci.host-config.render"

/** The folder of an addon's generated and rendered secrets on the host (root only). */
export const secretsDir = (addon: string): string => `/etc/starci-host/${addon}`
/** The file an owner seals one input of an addon into. */
export const sealedPath = (addon: string, name: string): string => `/etc/starci-host/sealed/${addon}/${name}`

/** The addon of this host that uses a catalog id. */
const addonUsing = (config: HostConfig, id: string): Addon | undefined => config.addons.find((entry) => entry.entry?.id === id)

/** The file on the host holding one secret of an addon, following `from` and `copy` to the secret they name. */
export const secretPath = (config: HostConfig, addon: Addon, name: string): string => {
    const spec = addon.entry?.secrets?.[name]
    if (spec === undefined) return `${secretsDir(addon.name)}/${name}`
    if ("from" in spec) {
        const other = addonUsing(config, spec.from)
        return other === undefined ? `${secretsDir(spec.from)}/${name}` : secretPath(config, other, name)
    }
    if ("copy" in spec) return secretPath(config, addon, spec.copy)
    if ("host" in spec) return spec.host
    if ("seal" in spec) return sealedPath(addon.name, name)
    return `${secretsDir(addon.name)}/${name}`
}

/** An owner input the addon waits for: its name, what it is, the file it goes to and the one-line command that seals it (nothing printed). */
export interface Seal {
    readonly addon: string
    readonly name: string
    readonly what: string
    readonly path: string
    readonly optional: boolean
    readonly command: string
}

/** The owner inputs of an addon, each with its seal command. */
export const sealsOf = (config: HostConfig, addon: Addon): Seal[] =>
    Object.entries(addon.entry?.secrets ?? {}).flatMap(([name, spec]) => {
        if (!("seal" in spec)) return []
        const path = sealedPath(addon.name, name)
        const command =
            spec.command === undefined
                ? `ssh ${config.ssh} 'sudo install -D -m 0600 /dev/stdin ${path}' < <file holding the ${name}>`
                : fill(spec.command, config, addon).replaceAll("{{sealed}}", path).replaceAll("{{ssh}}", config.ssh)
        return [{ addon: addon.name, name, what: spec.seal, path, optional: spec.optional, command }]
    })

/** The sealed files the plan checks for (their existence only, never their content). */
export const sealedPaths = (config: HostConfig): string[] => config.addons.flatMap((addon) => sealsOf(config, addon).map((seal) => seal.path))

/** The edge host names of every addon, for a status page: the tool hosts of catalog addons and every declared domain. */
const endpointsOf = (config: HostConfig): string[] => {
    const hosts = [...new Set([...config.addons.flatMap((entry) => catalogHosts(config, entry).filter((host) => host.scheme === "http").map((host) => host.host)), ...config.addons.flatMap((entry) => entry.domains.filter((domain) => !domain.startsWith("*.")))])]
    return hosts.sort(byCodeUnit).map((host) => `  - {name: ${JSON.stringify(host)}, url: ${JSON.stringify(`https://${host}/`)}, interval: 60s, conditions: ["[STATUS] < 500"]}`)
}

/** Fills an entry's text for this host: its names ({{host}}, {{zone}}, {{addon}}, {{server}}), another entry's ({{host:<id>}}, {{stack:<id>}}, {{zone:<category>}}). */
export const fill = (text: string, config: HostConfig, addon: Addon): string => {
    const entryValue = addon.entry
    const zone = config.zone ?? "invalid"
    const platform = config.platforms[addon.on]
    const socket = platform?.kind === "docker" && platform.socket !== undefined ? `/run/${addon.on}/docker.sock` : "/var/run/docker.sock"
    return text
        .replaceAll("{{host}}", entryValue === undefined ? addon.name : toolHost(config.catalog, entryValue, zone))
        .replaceAll("{{zone}}", zone)
        .replaceAll("{{addon}}", addon.name)
        .replaceAll("{{server}}", config.host)
        .replaceAll("{{socket}}", socket)
        .replaceAll("{{secrets}}", secretsDir(addon.name))
        .replaceAll("{{endpoints}}", text.includes("{{endpoints}}") ? endpointsOf(config).join("\n") : "")
        .replaceAll(/\{\{host:([a-z0-9-]+)\}\}/g, (_match, id: string) => (config.catalog.entries[id] === undefined ? id : toolHost(config.catalog, config.catalog.entries[id], zone)))
        .replaceAll(/\{\{stack:([a-z0-9-]+)\}\}/g, (_match, id: string) => addonUsing(config, id)?.name ?? id)
        .replaceAll(/\{\{zone:([a-z]+)\}\}/g, (_match, category: string) => (Object.hasOwn(config.catalog.categories, category) ? categoryZone(config.catalog, category as Category, zone) : category))
}

/** Every string of a value filled for this host. */
const fillDeep = (value: unknown, config: HostConfig, addon: Addon): unknown => {
    if (typeof value === "string") return fill(value, config, addon)
    if (Array.isArray(value)) return value.map((item) => fillDeep(item, config, addon))
    if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillDeep(item, config, addon)]))
    return value
}

/** The network a catalog service shares with the monitor's Prometheus and the other catalog stacks: the monitor addon's stack network. */
export const monitorNetwork = (config: HostConfig): string | undefined => config.addons.find((entry) => entry.kind === "monitor")?.stack

/** The binds of a backup job: each used entry's declared volumes and host folders, read-only under /backup/<addon>/. */
export const backupBinds = (config: HostConfig): string[] =>
    config.addons.flatMap((addon) => {
        if (addon.adopt !== undefined) return []
        const items = addon.entry?.backup ?? []
        const binds = items.flatMap((item) => {
            const volume = /^volume:([a-z0-9][a-z0-9_.-]*)/.exec(item)?.[1]
            if (volume !== undefined) {
                const full = volume.includes("_") ? volume : `${addon.name}_${volume}`
                return [`/var/lib/docker/volumes/${full}/_data:/backup/${addon.name}/${volume}:ro`]
            }
            return []
        })
        // A pull mirror's data is a cache its source registry fills again: the source's data is the backup.
        if (addon.kind === "registry" && addon.mirror === undefined && addon.data !== undefined) binds.push(`${addon.data}:/backup/${addon.name}/data:ro`)
        return binds
    })

/** A value written literally into a stack file: `$` doubled, so the deploy's interpolation leaves it alone. */
const literal = (value: string): string => value.replaceAll("$", "$$$$")

const secretVariable = (name: string): string => `SECRET_${name.toUpperCase().replaceAll(/[^A-Z0-9]/g, "_")}`

/** The secrets a service set reads, with the rendering a template needs. */
const usedSecrets = (services: Readonly<Record<string, CatalogService>>): string[] => [...new Set(Object.values(services).flatMap((entryService) => Object.keys(entryService.secrets ?? {})))]

/** The scrape target of an entry, filled. */
const scrapeOf = (entryValue: CatalogEntry, addon: Addon): { readonly service: string; readonly port: number; readonly path: string } | undefined =>
    entryValue.monitor.scrape === undefined ? undefined : { ...entryValue.monitor.scrape, service: entryValue.monitor.scrape.service.replaceAll("{{addon}}", addon.name) }

/** The stack file of a `stack` entry; `${SECRET_<NAME>}` is filled on the host with each secret's hashed name. */
export const catalogStack = (config: HostConfig, addon: Addon, images: Readonly<Record<string, string>>): { readonly file: string; readonly render: string; readonly configs: { readonly name: string; readonly content: string }[] } => {
    const entryValue = entryOf(addon)
    const services = servicesOf(entryValue)
    const edge = config.edge?.network ?? "edge"
    const monitor = monitorNetwork(config)
    const exposed = new Set(catalogHosts(config, addon).map((host) => host.service))
    const scrape = scrapeOf(entryValue, addon)
    const configs = Object.entries(entryValue.files ?? {})
        .filter(([fileName]) => Object.values(services).some((entryService) => entryService.files?.[fileName] !== undefined))
        .map(([fileName, content]) => {
            const text = fill(content, config, addon)
            return { key: fileName, name: `${addon.name}_${fileName.replaceAll(".", "-")}_${sha12(text)}`, content: text }
        })
    const out: Record<string, unknown> = {}
    const volumes = new Set<string>()
    let usesEdge = false
    let usesMonitor = false
    for (const [serviceName, entryService] of Object.entries(services)) {
        const networks = ["internal"]
        if (!entryService.internal && exposed.has(serviceName)) {
            networks.push(edge)
            usesEdge = true
        }
        if (!entryService.internal && monitor !== undefined) {
            networks.push(monitor)
            usesMonitor = true
        }
        const mounts = (entryService.volumes ?? []).flatMap((volume) => (volume === "{{backupBinds}}" ? backupBinds(config) : [fill(volume, config, addon)]))
        for (const mount of mounts) {
            const source = mount.split(":")[0] ?? ""
            if (!source.startsWith("/")) volumes.add(source)
        }
        const labels: Record<string, string> = { [RENDER]: "RENDER" }
        if (scrape?.service === serviceName && monitor !== undefined) Object.assign(labels, { "starci.monitor.scrape": "true", "starci.monitor.port": String(scrape.port), "starci.monitor.path": scrape.path, "starci.monitor.stack": addon.name })
        out[serviceName] = {
            image: images[entryService.image.pin] ?? `${entryService.image.image}:UNPINNED`,
            // A literal $ of the entry (a shell's $(cat ...)) is $$ in a stack file: docker stack deploy interpolates the rest.
            ...(entryService.entrypoint === undefined ? {} : { entrypoint: entryService.entrypoint.map((part) => literal(fill(part, config, addon))) }),
            ...(entryService.command === undefined ? {} : { command: entryService.command.map((part) => literal(fill(part, config, addon))) }),
            ...(entryService.environment === undefined ? {} : { environment: Object.fromEntries(Object.entries(entryService.environment).map(([key, value]) => [key, literal(fill(value, config, addon))])) }),
            ...(entryService.user === undefined ? {} : { user: entryService.user }),
            ...(entryService.capAdd === undefined ? {} : { cap_add: entryService.capAdd }),
            ...(mounts.length === 0 ? {} : { volumes: mounts }),
            ...(entryService.secrets === undefined ? {} : { secrets: Object.entries(entryService.secrets).map(([source, target]) => ({ source, target })) }),
            ...(entryService.files === undefined ? {} : { configs: Object.entries(entryService.files).map(([source, target]) => ({ source, target })) }),
            networks,
            deploy: {
                mode: entryService.mode,
                ...(entryService.mode === "replicated" ? { replicas: 1 } : {}),
                resources: { limits: { cpus: String(entryService.limits.cpus), memory: `${String(mebibytes(entryService.limits.memory))}M` } },
                restart_policy: { condition: "any", delay: "10s" },
                labels,
            },
        }
    }
    const secretNames = usedSecrets(services)
    const body = {
        version: "3.8",
        services: out,
        ...(volumes.size === 0 ? {} : { volumes: Object.fromEntries([...volumes].map((volume) => [volume, {}])) }),
        ...(secretNames.length === 0 ? {} : { secrets: Object.fromEntries(secretNames.map((name) => [name, { external: true, name: `\${${secretVariable(name)}}` }])) }),
        ...(configs.length === 0 ? {} : { configs: Object.fromEntries(configs.map((entryConfig) => [entryConfig.key, { external: true, name: entryConfig.name }])) }),
        networks: { internal: { driver: "overlay" }, ...(usesEdge ? { [edge]: { external: true } } : {}), ...(usesMonitor && monitor !== undefined ? { [monitor]: { external: true } } : {}) },
    }
    const draft = stringify(body, { lineWidth: 0 })
    const render = sha12(draft)
    return { file: draft.replaceAll("RENDER", render), render, configs: configs.map(({ name, content }) => ({ name, content })) }
}

/** The script lines that make the addon's secrets on the host: generated once, sealed ones checked, templates rendered; root. */
export const secretLines = (config: HostConfig, addon: Addon, names: readonly string[]): string[] => {
    const entryValue = entryOf(addon)
    const lines = ["umask 077", `install -d -m 0700 ${q(secretsDir(addon.name))}`]
    const needed = new Set<string>()
    const visit = (name: string): void => {
        if (needed.has(name)) return
        needed.add(name)
        const spec = entryValue.secrets?.[name]
        if (spec !== undefined && "template" in spec) for (const match of (entryValue.files?.[spec.template] ?? "").matchAll(/\{\{secret:([a-z0-9._-]+)\}\}/g)) visit(match[1] ?? "")
        if (spec !== undefined && "copy" in spec) visit(spec.copy)
    }
    for (const name of names) visit(name)
    // Generated and sealed first, then templates that read them.
    const ordered = [...needed].sort((a, b) => Number("template" in (entryValue.secrets?.[a] ?? {})) - Number("template" in (entryValue.secrets?.[b] ?? {})))
    for (const name of ordered) {
        const spec: CatalogSecret | undefined = entryValue.secrets?.[name]
        const path = secretPath(config, addon, name)
        if (spec === undefined || "generate" in spec) {
            const generator = spec === undefined || spec.generate === "password" ? "openssl rand -base64 33 | tr -d '\\n/+='" : spec.generate === "hex32" ? "openssl rand -hex 32 | tr -d '\\n'" : "openssl rand -base64 32 | tr -d '\\n'"
            lines.push(`[ -s ${q(path)} ] || ${generator} > ${q(path)}`)
        } else if ("seal" in spec) {
            if (!spec.optional) lines.push(`[ -s ${q(path)} ] || { echo "HOST_NEEDS_SEAL: ${addon.name}/${name} (${spec.seal.replaceAll('"', "'")})"; exit 4; }`)
            else lines.push(`[ -s ${q(path)} ] || : > ${q(`${secretsDir(addon.name)}/${name}.empty`)}`)
        } else if ("from" in spec || "host" in spec || "copy" in spec) {
            lines.push(`[ -s ${q(path)} ] || { echo "HOST_NEEDS_SEAL: ${addon.name}/${name} reads ${path}, which is not made yet (apply the addon that makes it first)"; exit 4; }`)
        } else {
            const template = fill(entryValue.files?.[spec.template] ?? "", config, addon)
            lines.push(`t=$(cat <<'STARCI_TEMPLATE'`, template.trimEnd(), "STARCI_TEMPLATE", ")")
            for (const match of new Set([...template.matchAll(/\{\{secret:([a-z0-9._-]+)\}\}/g)].map((found) => found[1] ?? ""))) {
                const source = secretPath(config, addon, match)
                const optional = entryValue.secrets?.[match] !== undefined && "seal" in (entryValue.secrets[match] ?? {}) && (entryValue.secrets[match] as { optional: boolean }).optional
                lines.push(`v=$(cat ${q(source)} 2>/dev/null${optional ? " || true" : ""})`, `t="\${t//"{{secret:${match}}}"/"$v"}"`)
            }
            lines.push(`printf '%s\\n' "$t" > ${q(`${path}.new`)}`, `cmp -s ${q(`${path}.new`)} ${q(path)} 2>/dev/null && rm ${q(`${path}.new`)} || mv ${q(`${path}.new`)} ${q(path)}`, "unset t v")
        }
    }
    return lines
}

/** The apply step of a `stack` entry: secrets and configs made, the stack deployed, the post-deploy script run. */
export const stackStep = (config: HostConfig, addon: Addon, images: Readonly<Record<string, string>>): ApplyStep => {
    const entryValue = entryOf(addon)
    const stack = catalogStack(config, addon, images)
    const names = usedSecrets(servicesOf(entryValue))
    const script = [
        "set -euo pipefail",
        ...secretLines(config, addon, names),
        ...names.map((name) => {
            const path = secretPath(config, addon, name)
            return `export ${secretVariable(name)}=${q(`${addon.name}_${name.replaceAll(".", "-")}_`)}$(sha256sum < ${q(path)} | cut -c1-12); docker secret inspect "$${secretVariable(name)}" >/dev/null 2>&1 || docker secret create "$${secretVariable(name)}" - < ${q(path)} >/dev/null`
        }),
        ...stack.configs.flatMap((entryConfig) => [`docker config inspect ${q(entryConfig.name)} >/dev/null 2>&1 || docker config create ${q(entryConfig.name)} - >/dev/null <<'STARCI_CONFIG'`, entryConfig.content.trimEnd(), "STARCI_CONFIG"]),
        ...(monitorNetwork(config) === undefined ? [] : [`docker network inspect ${q(monitorNetwork(config) ?? "")} >/dev/null`]),
        `docker stack deploy --prune -c - ${q(addon.name)} <<'STARCI_STACK'`,
        stack.file.trimEnd(),
        "STARCI_STACK",
        ...(entryValue.postDeploy === undefined ? [] : ["for i in $(seq 1 30); do [ -n \"$(docker ps -qf label=com.docker.stack.namespace=" + addon.name + ")\" ] && break; sleep 4; done", fill(entryValue.postDeploy, config, addon)]),
        `echo ${q(`${addon.name} deployed at render ${stack.render}`)}`,
    ].join("\n")
    return { id: `addon.${addon.name}.deploy`, summary: `deploy the swarm stack ${addon.name} (${entryValue.title}, ${Object.keys(servicesOf(entryValue)).join(", ")}) at render ${stack.render}`, root: true, script }
}

/** The containers of a `containers` entry on its daemon, with the render label each carries. */
export const catalogContainers = (config: HostConfig, addon: Addon, images: Readonly<Record<string, string>>): { readonly name: string; readonly image: string; readonly cpus: number; readonly memoryMib: number; readonly render: string; readonly run: string }[] => {
    const entryValue = entryOf(addon)
    const platform = config.platforms[addon.on]
    const user = addon.on
    const secretHome = platform?.kind === "docker" && platform.socket !== undefined ? `/var/lib/${user}/secrets/${addon.name}` : `${secretsDir(addon.name)}/run`
    return Object.entries(servicesOf(entryValue)).map(([serviceName, entryService]) => {
        const name = `${addon.name}-${serviceName}`
        const image = images[entryService.image.pin] ?? `${entryService.image.image}:UNPINNED`
        const mounts = (entryService.volumes ?? []).map((volume) => fill(volume, config, addon)).map((volume) => (volume.startsWith("/") ? volume : `${addon.name}-${volume}`))
        const parts = [
            "docker run -d",
            `--name ${q(name)}`,
            "--restart unless-stopped",
            `--cpus ${String(entryService.limits.cpus)}`,
            `--memory ${String(mebibytes(entryService.limits.memory))}m`,
            ...Object.entries(entryService.environment ?? {}).map(([key, value]) => `-e ${q(`${key}=${fill(value, config, addon)}`)}`),
            ...mounts.map((mount) => `-v ${q(mount)}`),
            ...Object.entries(entryService.secrets ?? {}).map(([secretName, target]) => `-v ${q(`${secretHome}/${secretName}:${target}:ro`)}`),
            ...(entryService.entrypoint === undefined ? [] : [`--entrypoint ${q(entryService.entrypoint[0] ?? "")}`]),
        ]
        const tail = [...(entryService.entrypoint ?? []).slice(1), ...(entryService.command ?? [])].map((part) => q(fill(part, config, addon)))
        const draft = [...parts, `--label ${RENDER}=RENDER`, q(image), ...tail].join(" ")
        const render = sha12(draft)
        return { name, image, cpus: entryService.limits.cpus, memoryMib: mebibytes(entryService.limits.memory), render, run: draft.replace("RENDER", render) }
    })
}

/** The apply step of a `containers` entry: its secrets copied for the daemon's user, each container recreated only when its render differs. */
export const containersStep = (config: HostConfig, addon: Addon, images: Readonly<Record<string, string>>): ApplyStep => {
    const entryValue = entryOf(addon)
    const platform = config.platforms[addon.on]
    const socket = platform?.kind === "docker" ? (platform.socket ?? "/var/run/docker.sock") : "/var/run/docker.sock"
    const user = addon.on
    const own = platform?.kind === "docker" && platform.socket !== undefined
    const secretHome = own ? `/var/lib/${user}/secrets/${addon.name}` : `${secretsDir(addon.name)}/run`
    const names = usedSecrets(servicesOf(entryValue))
    const containers = catalogContainers(config, addon, images)
    const script = [
        "set -euo pipefail",
        ...secretLines(config, addon, names),
        `install -d -m 0700 ${own ? `-o ${q(user)} ` : ""}${q(secretHome)}`,
        // A copy the rootless daemon's user reads (its containers' root is that user); the original stays root-only.
        ...names.map((name) => `install -m 0600 ${own ? `-o ${q(user)} ` : ""}${q(secretPath(config, addon, name))} ${q(`${secretHome}/${name}`)}`),
        `export DOCKER_HOST=unix://${socket}`,
        ...containers.map((container) =>
            [
                `have=$(docker inspect ${q(container.name)} --format '{{index .Config.Labels "${RENDER}"}} {{.State.Running}}' 2>/dev/null || true)`,
                `if [ "$have" != ${q(`${container.render} true`)} ]; then docker rm -f ${q(container.name)} >/dev/null 2>&1 || true; ${container.run} >/dev/null; echo ${q(`${container.name} changed`)}; else echo ${q(`${container.name} unchanged`)}; fi`,
            ].join("\n"),
        ),
    ].join("\n")
    return { id: `addon.${addon.name}.containers`, summary: `run ${containers.map((container) => container.name).join(", ")} on ${addon.on} (${entryValue.title})`, root: true, script }
}

// ---------------------------------------------------------------------------------------------------------------- k3s

/** The catalog entry of a catalog addon: the host file's parse resolves `use:` into it (schema.ts), so its absence is a bug, never a host's state. */
const entryOf = (addon: Addon): CatalogEntry => {
    if (addon.entry === undefined) throw new Error(`addon ${addon.name} carries no resolved catalog entry; the host file's parse resolves every catalog addon's use:`)
    return addon.entry
}

const k3sOf = (config: HostConfig, name: string): K3sPlatform | undefined => {
    const platform = config.platforms[name]
    return platform?.kind === "k3s" ? platform : undefined
}

/** The command that runs kubectl in a k3s platform from the host (the platform's ssh hop to its VM, else the host's own kubectl). */
export const kubeHop = (k3s: K3sPlatform): ((command: string) => string) => {
    if (k3s.ssh === undefined) return (command) => command
    const ip = k3s.vm?.ip ?? "127.0.0.1"
    return (command) => `ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -i "$HOME"/${q(k3s.ssh?.key.slice(2) ?? "")} ${q(`${k3s.ssh?.user ?? ""}@${ip}`)} ${q(`KUBECONFIG=$HOME/.kube/config ${command}`)}`
}

/** The namespace a k3s entry's release runs in: the chart's fixed namespace when the entry names one (Rancher must run in cattle-system), else the addon's name. */
const namespaceOf = (addon: Addon): string => {
    const install = entryOf(addon).install
    return install.by === "helm" ? (install.namespace ?? addon.name) : addon.name
}

/** The HelmChart object of a `helm` entry; a `{{secret:x}}` in its values is filled on the target. */
export const helmChart = (config: HostConfig, addon: Addon): { readonly manifest: string; readonly render: string } => {
    const entryValue = entryOf(addon)
    if (entryValue.install.by !== "helm") return { manifest: "", render: "" }
    const values = stringify(fillDeep(entryValue.install.values, config, addon), { lineWidth: 0 })
    const body = {
        apiVersion: "helm.cattle.io/v1",
        kind: "HelmChart",
        metadata: { name: addon.name, namespace: "kube-system", annotations: { "starci.org/render": "RENDER" }, labels: { "app.kubernetes.io/managed-by": "starci-host" } },
        spec: { repo: entryValue.install.repo, chart: entryValue.install.chart, version: entryValue.install.version, targetNamespace: namespaceOf(addon), createNamespace: true, valuesContent: values },
    }
    const draft = stringify(body, { lineWidth: 0 })
    const render = sha12(draft)
    return { manifest: draft.replace("RENDER", render), render }
}

/** The Ingress objects of a k3s addon: each of its host names to its Service, on the cluster's Traefik (the edge forwards the host to it). */
export const catalogIngress = (config: HostConfig, addon: Addon): string => {
    const hosts = catalogHosts(config, addon)
    if (hosts.length === 0) return ""
    const byNamespace = new Map<string, typeof hosts>()
    for (const host of hosts) byNamespace.set(host.namespace ?? namespaceOf(addon), [...(byNamespace.get(host.namespace ?? namespaceOf(addon)) ?? []), host])
    return [...byNamespace.entries()]
        .map(([namespace, items]) =>
            stringify(
                {
                    apiVersion: "networking.k8s.io/v1",
                    kind: "Ingress",
                    metadata: { name: `${addon.name}-starci`, namespace, labels: { "app.kubernetes.io/managed-by": "starci-host" } },
                    spec: { ingressClassName: "traefik", rules: items.map((item) => ({ host: item.host, http: { paths: [{ path: "/", pathType: "Prefix", backend: { service: { name: item.service, port: { number: item.port } } } }] } })) },
                },
                { lineWidth: 0 },
            ),
        )
        .join("---\n")
}

/** The step of a k3s entry: namespace, its Secrets from the host's files (on stdin, never printed), the chart or manifests, the Ingress. */
const k3sStep = (config: HostConfig, addon: Addon): ApplyStep => {
    const entryValue = entryOf(addon)
    const k3s = k3sOf(config, addon.on)
    if (k3s === undefined) throw new Error(`addon ${addon.name}: ${addon.on} is not a k3s platform; the host file's parse places a k3s entry on k3s only`)
    const kube = kubeHop(k3s)
    const namespace = namespaceOf(addon)
    const secretNames = Object.entries(entryValue.secrets ?? {}).filter(([, spec]) => !("template" in spec)).map(([name]) => name)
    const lines = ["set -euo pipefail", `${kube(`kubectl create namespace ${namespace} --dry-run=client -o yaml | kubectl apply -f -`)} </dev/null`]
    // The secrets are made by root on the host (generated once, sealed by the owner); this login reads them through sudo into the cluster.
    lines.push(`sudo -n bash -s <<'STARCI_SECRETS'`, "set -euo pipefail", ...secretLines(config, addon, secretNames), "STARCI_SECRETS")
    for (const name of secretNames) {
        const spec = entryValue.secrets?.[name]
        if (spec === undefined || ("seal" in spec && spec.optional)) continue
        const path = secretPath(config, addon, name)
        const literal = "host" in spec ? Object.entries(spec.keys ?? {}).filter(([, value]) => value !== "{{value}}") : []
        const key = "host" in spec ? (Object.entries(spec.keys ?? {}).find(([, value]) => value === "{{value}}")?.[0] ?? "value") : ((spec as { key?: string }).key ?? "value")
        lines.push(`sudo -n cat ${q(path)} | ${kube(`kubectl -n ${namespace} create secret generic ${addon.name}-${name} --from-file=${key}=/dev/stdin${literal.map(([k, v]) => ` --from-literal=${k}=${v}`).join("")} --dry-run=client -o yaml | kubectl apply -f -`)}`)
    }
    if (entryValue.install.by === "helm") {
        const chart = helmChart(config, addon)
        const sealed = [...new Set([...chart.manifest.matchAll(/\{\{secret:([a-z0-9._-]+)\}\}/g)].map((match) => match[1] ?? ""))]
        lines.push(`chart=$(cat <<'STARCI_CHART'`, chart.manifest.trimEnd(), "STARCI_CHART", ")")
        for (const name of sealed) lines.push(`v=$(sudo -n cat ${q(secretPath(config, addon, name))})`, `chart="\${chart//"{{secret:${name}}}"/"$v"}"`)
        lines.push(`printf '%s\\n' "$chart" | ${kube("kubectl apply -f -")}`, "unset chart v")
    } else if (entryValue.install.by === "manifest") {
        lines.push("tmp=$(mktemp -d)")
        entryValue.install.manifests.forEach((manifest, index) => {
            lines.push(`curl -fsSL ${q(manifest.url)} -o "$tmp/${String(index)}.yaml"`, `echo ${q(`${manifest.sha256}  `)}"$tmp/${String(index)}.yaml" | sha256sum -c --quiet || { echo "HOST_MANIFEST_DIGEST: ${manifest.url}"; exit 3; }`, `${kube("kubectl apply --server-side --force-conflicts -f -")} < "$tmp/${String(index)}.yaml" >/dev/null`)
        })
        lines.push('rm -rf "$tmp"')
    }
    const ingress = catalogIngress(config, addon)
    if (ingress !== "") lines.push(`${kube("kubectl apply -f -")} <<'STARCI_INGRESS'`, ingress.trimEnd(), "STARCI_INGRESS")
    return { id: `addon.${addon.name}.${entryValue.install.by}`, summary: `${entryValue.install.by === "helm" ? `install the chart ${entryValue.install.chart} ${entryValue.install.version}` : `apply the manifests of ${entryValue.title}`} in ${namespace} on ${addon.on}${ingress === "" ? "" : ", with its Ingress"}`, root: false, script: lines.join("\n") }
}

// ---------------------------------------------------------------------------------------------------------------- plan and status

const seenK3s = (context: ProviderContext, name: string): ObservedK3s | undefined => context.observed.k3s.find((entry) => entry.platform === name)
const imageTag = (image: string): string => image.split("@")[0] ?? image

/** The services of a swarm stack today. */
const stackServices = (context: ProviderContext, stack: string): ObservedService[] => context.observed.services.filter((service) => service.stack === stack)

/** The seal lines of an addon: each owner input, sealed or still awaited, with its command. */
const sealLines = (config: HostConfig, addon: Addon, context: ProviderContext): { readonly lines: string[]; readonly missing: Seal[] } => {
    const seals = sealsOf(config, addon)
    const missing = seals.filter((seal) => context.observed.paths[seal.path] !== true)
    return { lines: missing.map((seal) => `needs owner seal${seal.optional ? " (optional)" : ""}: ${seal.name}, ${seal.what}: ${seal.command}`), missing }
}

/** The role line of an addon: active, idle (and what idle means), or alone in its category. */
const roleLine = (addon: Addon): string => {
    const entryValue = entryOf(addon)
    if (addon.role === "idle") return `IDLE beside the active ${entryValue.category} tool: ${entryValue.idle}`
    if (addon.role === "active") return `ACTIVE ${entryValue.category} tool`
    return `${entryValue.category}: ${entryValue.idle}`
}

const hostsLine = (config: HostConfig, addon: Addon): string[] => {
    const hosts = catalogHosts(config, addon)
    return hosts.length === 0 ? [] : [`hosts: ${hosts.map((host) => `${host.host}${host.alias ? " (alias)" : ""} (${{ app: "its own login", basic: "edge basic-auth", public: "public" }[host.auth]})`).join(", ")}`]
}

export const catalogAddon: AddonProvider = {
    kind: "catalog",
    plan: (addon, context) => {
        const { config } = context
        const entryValue = entryOf(addon)
        const install = entryValue.install
        const limits = entryLimits(entryValue)
        const subject = `addon ${addon.name} (${entryValue.category}/${entryValue.id} on ${addon.on})`
        const head = [roleLine(addon), ...hostsLine(config, addon)]
        const seals = sealLines(config, addon, context)
        const sealHeld = seals.missing.some((seal) => !seal.optional)
        const withSeals = (change: Change): Change => ({ ...change, detail: [...change.detail, ...seals.lines, ...(sealHeld && change.steps.length > 0 ? ["apply holds this addon's step as needs-seal until every required seal above is in place; the rest of the plan runs"] : [])] })
        if (install.by === "builtin") return unchanged(subject, ...head, install.note)
        // A slice-1 kind (zot, the runner) is planned by its own provider; it never reaches this one.
        if (install.by === "provider") return unchanged(subject, ...head, `planned as a ${install.kind} addon`)
        if (install.by === "part-of") {
            const parent = config.addons.find((entry) => entry.entry?.id === install.use)
            return parent === undefined ? { subject, action: "blocked", detail: [...head, `served by ${install.use}, which this host does not use`], steps: [] } : unchanged(subject, ...head, `served by ${parent.name} (${parent.name}_${entryValue.ui?.service ?? ""}:${String(install.port)})`)
        }
        if (install.by === "owner-verb" || addon.adopt !== undefined) {
            const serviceName = addon.adopt ?? (install.by === "owner-verb" ? `${install.stack}_${install.service}` : "")
            const service = context.observed.services.find((entry) => entry.name === serviceName)
            const owner = install.by === "owner-verb" ? `${install.verb} ${config.host} (${install.toggle})` : "its stack's owner"
            if (service === undefined) return { subject, action: "blocked", detail: [...head, `${serviceName} does not run: ${install.by === "owner-verb" ? `turn on ${install.toggle} and run ${install.verb} ${config.host}` : "an adopted service is deployed by its owner"}`], steps: [] }
            const pinned = pinsOf(entryValue)[0]
            const pinNote = pinned === undefined ? [] : [`image ${imageTag(service.image)}; the catalog pins ${imageTag(context.images.pins?.[pinned.pin] ?? pinned.image)} (an adopted service is upgraded by ${owner}, never here)`]
            const edgeNetwork = config.edge?.network
            const exposed = catalogHosts(config, addon).length > 0
            const detail = [...head, `${serviceName} adopted, ${String(service.running)}/${String(service.desired)}`, ...pinNote]
            if (service.running < Math.max(1, service.desired)) return { subject, action: "blocked", detail: [...detail, `${serviceName} is below its replicas: ${owner} brings it back`], steps: [] }
            if (exposed && edgeNetwork !== undefined && !service.networks.includes(edgeNetwork)) return { subject, action: "blocked", detail: [...detail, `${serviceName} is not on the edge network ${edgeNetwork}: its owner attaches it (an adopted service is never changed here)`], steps: [] }
            return unchanged(subject, ...detail)
        }
        if (install.by === "stack") {
            const stack = catalogStack(config, addon, context.images.pins ?? {})
            const services = stackServices(context, addon.name)
            const rendered = services.length > 0 && services.every((service) => service.labels[RENDER] === stack.render)
            const running = services.filter((service) => service.running >= Math.max(1, service.desired)).length
            const detail = [...head, `${Object.keys(servicesOf(entryValue)).join(", ")}: ${String(limits.cpus)} CPU, ${String(limits.memoryMib)} MiB`]
            if (rendered && running === services.length) return unchanged(subject, ...detail, `stack ${addon.name} at render ${stack.render}, ${String(running)}/${String(services.length)} services up`)
            const step = stackStep(config, addon, context.images.pins ?? {})
            return withSeals({ subject, action: services.length === 0 ? "create" : "update", ...(services.length === 0 ? { memoryMib: limits.memoryMib } : {}), detail: [...detail, services.length === 0 ? `no stack ${addon.name}: deploy it at render ${stack.render}` : rendered ? `${String(running)}/${String(services.length)} services up: redeploy` : `render ${services[0]?.labels[RENDER] ?? "(none)"} -> ${stack.render}`], steps: [step] })
        }
        if (install.by === "containers") {
            const daemon = context.observed.daemons.find((entry) => entry.platform === addon.on)
            const want = catalogContainers(config, addon, context.images.pins ?? {})
            const detail = [...head, `${want.map((container) => container.name).join(", ")}: ${String(limits.cpus)} CPU, ${String(limits.memoryMib)} MiB on ${addon.on}`]
            const step = containersStep(config, addon, context.images.pins ?? {})
            if (!daemon?.reachable) return withSeals({ subject, action: "create", detail: [...detail, `${addon.on} is not up yet; its containers come after it`], steps: [step] })
            const stale = want.filter((container) => {
                const have = daemon.containers.find((entry) => entry.name === container.name)
                return have?.state !== "running" || have.render !== container.render
            })
            if (stale.length === 0) return unchanged(subject, ...detail, "every container running at its render")
            return withSeals({ subject, action: stale.length === want.length ? "create" : "update", detail: [...detail, ...stale.map((container) => `${container.name}: ${daemon.containers.some((entry) => entry.name === container.name) ? "re-run" : "add"}`)], steps: [step] })
        }
        // helm and manifest: k3s
        const k3s = k3sOf(config, addon.on)
        const seen = seenK3s(context, addon.on)
        const detail = [...head, `${install.by === "helm" ? `chart ${install.chart} ${install.version}` : `manifests ${install.version}`}: ${String(limits.cpus)} CPU, ${String(limits.memoryMib)} MiB inside ${addon.on}`]
        if (k3s?.ssh === undefined && k3s?.vm !== undefined) return { subject, action: "blocked", detail: [...detail, `the host cannot reach ${addon.on}'s kubectl (no ssh: { user, key })`], steps: [] }
        const step = k3sStep(config, addon)
        if (!seen?.reached) return withSeals({ subject, action: "create", detail: [...detail, `${addon.on} is not up yet (or its cluster was not read); ${install.by === "helm" ? "the chart comes" : "the manifests come"} after it`], steps: [step] })
        const namespace = install.by === "manifest" ? (entryValue.ui?.namespace ?? namespaceOf(addon)) : namespaceOf(addon)
        const workloads = seen.workloads.filter((workload) => workload.namespace === namespace)
        const ready = workloads.filter((workload) => workload.ready >= Math.max(1, workload.wanted))
        if (install.by === "helm") {
            const chart = helmChart(config, addon)
            const have = seen.charts.find((entry) => entry.name === addon.name)
            if (have?.render === chart.render && workloads.length > 0 && ready.length === workloads.length) return unchanged(subject, ...detail, `chart ${have.version} at render ${chart.render}, ${String(ready.length)}/${String(workloads.length)} workloads ready`)
            const untilOwner = entryValue.health.untilOwner
            if (untilOwner !== undefined && have?.render === chart.render && workloads.length > 0) return unchanged(subject, ...detail, `chart ${have.version} at render ${chart.render}, ${String(ready.length)}/${String(workloads.length)} workloads ready: not ready until the owner's ${untilOwner}`)
            return withSeals({ subject, action: have === undefined ? "create" : "update", detail: [...detail, have === undefined ? `no HelmChart ${addon.name}: install it at render ${chart.render}` : have.render === chart.render ? `${String(ready.length)}/${String(workloads.length)} workloads ready: re-apply` : `chart ${have.version} render ${have.render} -> ${install.version} render ${chart.render}`], steps: [step] })
        }
        if (workloads.length > 0 && ready.length === workloads.length) return unchanged(subject, ...detail, `${String(ready.length)}/${String(workloads.length)} workloads ready in ${namespace} (the manifests' version is not read back)`)
        return withSeals({ subject, action: workloads.length === 0 ? "create" : "update", detail: [...detail, workloads.length === 0 ? `nothing in ${namespace}: apply` : `${String(ready.length)}/${String(workloads.length)} ready: re-apply`], steps: [step] })
    },
    status: (addon, context): Health => {
        const entryValue = entryOf(addon)
        const install = entryValue.install
        const limits = entryLimits(entryValue)
        const declared = limits.memoryMib === 0 ? null : { cpus: limits.cpus, memory: `${String(limits.memoryMib)}m` }
        const subject = `addon ${addon.name} (${entryValue.category}/${entryValue.id})`
        if (install.by === "provider") return { subject, up: null, detail: `a ${install.kind} addon`, usage: null, limits: null }
        if (install.by === "builtin" || install.by === "part-of") return { subject, up: null, detail: install.by === "builtin" ? install.note : `served by ${install.use}`, usage: null, limits: null }
        if (install.by === "owner-verb" || addon.adopt !== undefined) {
            const name = addon.adopt ?? (install.by === "owner-verb" ? `${install.stack}_${install.service}` : "")
            const service = context.observed.services.find((entry) => entry.name === name)
            return { subject, up: service === undefined ? false : service.running >= Math.max(1, service.desired), detail: service === undefined ? `${name} not running` : `${name} ${String(service.running)}/${String(service.desired)} (adopted)`, usage: context.observed.stats[name] ?? null, limits: null }
        }
        if (install.by === "stack") {
            const services = stackServices(context, addon.name)
            const up = services.filter((service) => service.running >= Math.max(1, service.desired))
            const rows = Object.entries(context.observed.stats).filter(([name]) => name.startsWith(`${addon.name}_`))
            return {
                subject,
                up: services.length > 0 && up.length === services.length,
                detail: `${String(up.length)}/${String(services.length)} services up`,
                usage: rows.length === 0 ? null : rows.reduce((sum, [, row]) => ({ cpuPercent: sum.cpuPercent + row.cpuPercent, memoryMib: sum.memoryMib + row.memoryMib }), { cpuPercent: 0, memoryMib: 0 }),
                limits: declared,
            }
        }
        if (install.by === "containers") {
            const daemon = context.observed.daemons.find((entry) => entry.platform === addon.on)
            const want = Object.keys(servicesOf(entryValue)).map((serviceName) => `${addon.name}-${serviceName}`)
            const running = want.filter((name) => daemon?.containers.find((container) => container.name === name)?.state === "running")
            return { subject, up: daemon === undefined ? false : running.length === want.length, detail: `${String(running.length)}/${String(want.length)} containers running on ${addon.on}`, usage: null, limits: declared }
        }
        const seen = seenK3s(context, addon.on)
        const namespace = install.by === "manifest" ? (entryValue.ui?.namespace ?? namespaceOf(addon)) : namespaceOf(addon)
        const workloads = seen?.workloads.filter((workload) => workload.namespace === namespace) ?? []
        const ready = workloads.filter((workload) => workload.ready >= Math.max(1, workload.wanted))
        return { subject, up: seen?.reached === true ? workloads.length > 0 && ready.length === workloads.length : null, detail: seen?.reached === true ? `${String(ready.length)}/${String(workloads.length)} workloads ready in ${namespace}` : "cluster not read", usage: null, limits: declared }
    },
}

// ---------------------------------------------------------------------------------------------------------------- budget

/** Whether a platform reserves its memory on the host as one block (a k3s VM, a capped daemon of its own): its tools count inside it. */
export const reserving = (config: HostConfig, platform: string): boolean => {
    const p = config.platforms[platform]
    return (p?.kind === "k3s" && p.vm !== undefined) || (p?.kind === "docker" && p.socket !== undefined && p.limits !== undefined)
}

/** The memory each reserving platform holds on the host: a VM's ram, a capped daemon's cap. */
export const reservations = (config: HostConfig): Record<string, number> =>
    Object.fromEntries(
        Object.entries(config.platforms).flatMap(([name, p]) => {
            if (!reserving(config, name)) return []
            if (p.kind === "k3s" && p.vm !== undefined) return [[name, mebibytes(p.vm.ram)]]
            if (p.kind === "docker" && p.limits !== undefined) return [[name, mebibytes(p.limits.memory)]]
            return []
        }),
    )

/** One category's share of the host: CPUs and memory on the host itself (swarm and docker) and inside each k3s VM. */
export interface CategoryBudget {
    readonly category: Category
    readonly tools: readonly string[]
    readonly hostCpus: number
    readonly hostMib: number
    readonly vm: Readonly<Record<string, { readonly cpus: number; readonly mib: number }>>
}

/** The budget of every category the host uses: each catalog addon's limits, each monitor component the catalog knows (declared or running limits),
 * a registry's and a runner's limits (the runner's capped daemon counts as its cap). */
export const categoryBudgets = (config: HostConfig, context: ProviderContext): CategoryBudget[] => {
    const rows = new Map<Category, { tools: string[]; hostCpus: number; hostMib: number; vm: Record<string, { cpus: number; mib: number }> }>()
    const row = (category: Category): { tools: string[]; hostCpus: number; hostMib: number; vm: Record<string, { cpus: number; mib: number }> } => {
        const found = rows.get(category) ?? { tools: [], hostCpus: 0, hostMib: 0, vm: {} }
        rows.set(category, found)
        return found
    }
    const addTo = (category: Category, tool: string, platform: string, cpus: number, mib: number): void => {
        const target = row(category)
        target.tools.push(tool)
        if (reserving(config, platform)) {
            const vm = target.vm[platform] ?? { cpus: 0, mib: 0 }
            target.vm[platform] = { cpus: vm.cpus + cpus, mib: vm.mib + mib }
        } else {
            target.hostCpus += cpus
            target.hostMib += mib
        }
    }
    for (const addon of config.addons) {
        if (addon.entry !== undefined) {
            const install = addon.entry.install
            if (install.by === "provider") addTo(addon.entry.category, addon.entry.id, addon.on, addon.limits?.cpus ?? (install.kind === "registry" ? 2 : 0), mebibytes(addon.limits?.memory ?? (install.kind === "registry" ? "2g" : "0m")))
            else if (install.by === "owner-verb" || addon.adopt !== undefined) {
                const name = addon.adopt ?? (install.by === "owner-verb" ? `${install.stack}_${install.service}` : "")
                const service = context.observed.services.find((entry) => entry.name === name)
                addTo(addon.entry.category, addon.entry.id, addon.on, service?.limits.cpus ?? 0, service?.limits.memoryMib ?? 0)
            } else {
                const limits = addon.limits === undefined ? entryLimits(addon.entry) : { cpus: addon.limits.cpus, memoryMib: mebibytes(addon.limits.memory) }
                addTo(addon.entry.category, addon.entry.id, addon.on, limits.cpus, limits.memoryMib)
            }
        }
        for (const [componentName, component] of Object.entries(addon.components ?? {})) {
            const known = componentEntry(config.catalog, addon.stack ?? addon.name, componentName)
            if (known === undefined || addon.kind !== "monitor") continue
            const service = context.observed.services.find((entry) => entry.name === `${addon.stack ?? addon.name}_${componentName}`)
            addTo(known.category, componentName, addon.on, component.limits?.cpus ?? service?.limits.cpus ?? 0, component.limits === undefined ? (service?.limits.memoryMib ?? 0) : mebibytes(component.limits.memory))
        }
    }
    return [...rows.entries()].map(([category, value]) => ({ category, ...value })).sort((a, b) => config.catalog.categories[a.category].zone.localeCompare(config.catalog.categories[b.category].zone) || a.category.localeCompare(b.category))
}
