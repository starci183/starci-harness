import { stringify } from "yaml"
import { shellQuote } from "../vps/ssh.js"
import type { ApplyStep, Change, ProviderContext } from "./model.js"
import type { ObservedService } from "./probe.js"
import { catalogHosts, exposedHosts } from "./schema.js"
import type { HostConfig, K3sPlatform } from "./schema.js"

/**
 * The edge of a host is generated from its addons' domains; it has no block of its own beyond where it runs (`edge:` of the host file). It is
 * one swarm stack of socat forwarders on the overlay network the host's shared Traefik reads, each forwarder carrying the Traefik router labels
 * of the domains it serves: a k3s addon's domains reach the cluster's ingress port, a swarm addon's domains its `expose` service, each exposed
 * component of an addon with several UIs its own `<component>.<addon zone>` (behind auth: the component's own login, else an edge basic-auth
 * whose password is made on the host), a VM's domains the VM's port 80. The shared Traefik itself is never touched. The plan compares by
 * meaning (which domain reaches which target, guarded or not), never by label names, so a stack written by hand with other names is "no change"
 * when it routes the same.
 */

const q = shellQuote

/** One forwarder of the edge: its service name, the target it forwards to, and the domains it routes. */
export interface EdgeRoute {
    readonly service: string
    readonly target: string
    readonly owner: string
    readonly domains: readonly string[]
    /** For a wildcard domain: the first labels that get a real certificate (Traefik issues only for Host() names). */
    readonly names: readonly string[]
    /** The addon whose edge basic-auth guards these domains; undefined when open to its own login (or a public site). */
    readonly basicAuth?: string
    /** h2c when the backend speaks HTTP/2 in the clear (an agent's gRPC door); Traefik then talks h2c through the forwarder. */
    readonly scheme?: "h2c"
}

/** The folder on the host holding an addon's edge basic-auth (user, password, htpasswd), root only. */
export const authDir = (addon: string): string => `/etc/starci-host/${addon}-auth`

/** The environment variable the edge deploy reads an addon's htpasswd line from. */
export const authVariable = (addon: string): string => `EDGE_AUTH_${addon.toUpperCase().replaceAll("-", "_")}`

/** Where a catalog addon's host names land: a k3s tool at its cluster's ingress (its Ingress routes the name), an adopted service as it runs,
 * an owner verb's service in its stack, a part of another entry in that entry's stack, a stack entry's own service. One forwarder per target. */
const catalogRoutes = (config: HostConfig, addon: HostConfig["addons"][number]): EdgeRoute[] => {
    const entryValue = addon.entry
    if (entryValue === undefined) return []
    const platform = config.platforms[addon.on]
    const install = entryValue.install
    const targetOf = (service: string, port: number): string => {
        if (platform?.kind === "k3s") return `${platform.vm?.ip ?? "host.docker.internal"}:${String(platform.ingressPort)}`
        if (addon.adopt !== undefined) return `${addon.adopt}:${String(port)}`
        if (install.by === "owner-verb") return `${install.stack}_${install.service}:${String(port)}`
        if (install.by === "part-of") return `${config.addons.find((other) => other.entry?.id === install.use)?.name ?? install.use}_${service}:${String(install.port)}`
        return `${addon.name}_${service}:${String(port)}`
    }
    const byTarget = new Map<string, { domains: string[]; auth: string; scheme: "http" | "h2c"; door: string }>()
    for (const host of catalogHosts(config, addon)) {
        const target = targetOf(host.service, host.port)
        const key = `${target}|${host.auth}|${host.scheme}`
        const found = byTarget.get(key) ?? { domains: [], auth: host.auth, scheme: host.scheme, door: host.scheme === "h2c" ? host.host.split(".")[0] ?? "door" : "" }
        found.domains.push(host.host)
        byTarget.set(key, found)
    }
    return [...byTarget.entries()].map(([key, value]) => ({
        service: value.door === "" ? (addon.edgeService ?? addon.name) : `${addon.name}-${value.door}`,
        target: key.split("|")[0] ?? "",
        owner: `${addon.name} (${entryValue.category}/${entryValue.id})`,
        domains: value.domains,
        names: [],
        ...(value.auth === "basic" ? { basicAuth: addon.name } : {}),
        ...(value.scheme === "h2c" ? { scheme: "h2c" as const } : {}),
    }))
}

/** The forwarders the declarations ask for. */
export const desiredRoutes = (config: HostConfig): EdgeRoute[] => {
    const routes: EdgeRoute[] = []
    for (const addon of config.addons) {
        if (addon.kind === "machines") {
            for (const [machineName, machine] of Object.entries(addon.machines ?? {})) {
                if (machine.domains.length > 0) routes.push({ service: machine.edgeService ?? machineName, target: `${machine.ip}:80`, owner: `${addon.name}.${machineName}`, domains: machine.domains, names: machine.names })
            }
            continue
        }
        if (addon.kind === "monitor") {
            for (const exposed of exposedHosts(addon)) {
                routes.push({ service: `${addon.name}-${exposed.component}`, target: `${addon.stack ?? addon.name}_${exposed.component}:${String(exposed.port)}`, owner: `${addon.name}.${exposed.component}`, domains: [exposed.host], names: [], ...(exposed.auth === "basic" ? { basicAuth: addon.name } : {}) })
            }
            continue
        }
        if (addon.kind === "catalog") {
            routes.push(...catalogRoutes(config, addon))
            continue
        }
        if (addon.domains.length === 0) continue
        const platform = config.platforms[addon.on]
        if (addon.kind === "apps" && platform?.kind === "k3s") {
            const k3s: K3sPlatform = platform
            routes.push({ service: addon.edgeService ?? addon.name, target: `${k3s.vm?.ip ?? "host.docker.internal"}:${String(k3s.ingressPort)}`, owner: addon.name, domains: addon.domains, names: [] })
        } else if (addon.kind === "registry") {
            routes.push({ service: addon.edgeService ?? addon.name, target: `${addon.name}_${addon.expose ?? "zot:5000"}`, owner: addon.name, domains: addon.domains, names: [] })
        } else if (addon.kind === "stacks" && addon.expose !== undefined) {
            routes.push({ service: addon.edgeService ?? addon.name, target: `${addon.stacks?.[0] ?? addon.name}_${addon.expose}`, owner: addon.name, domains: addon.domains, names: [] })
        }
    }
    return routes
}

/** Every host name a probe asks for: a plain domain as it is, a wildcard by its certificate names (else `app.`). */
export const probeNames = (route: EdgeRoute): string[] => route.domains.flatMap((domain) => (domain.startsWith("*.") ? (route.names.length === 0 ? [`app${domain.slice(1)}`] : route.names.map((label) => `${label}${domain.slice(1)}`)) : [domain]))

const HOST_RULE = /Host\(`([^`]+)`\)/g
const REGEXP_RULE = /HostRegexp\(`([^`]+)`\)/g

/** What the edge stack serves today: per host or host regexp, the socat target and whether its router carries a middleware. */
export interface ServedRoutes {
    readonly hosts: Map<string, { readonly target: string; readonly guarded: boolean }>
    readonly regexps: { readonly pattern: RegExp; readonly target: string }[]
}

export const observedRoutes = (services: readonly ObservedService[], stack: string): ServedRoutes => {
    const hosts = new Map<string, { target: string; guarded: boolean }>()
    const regexps: { pattern: RegExp; target: string }[] = []
    for (const service of services.filter((entry) => entry.stack === stack)) {
        const target = service.args.find((arg) => arg.startsWith("TCP:"))?.slice(4) ?? ""
        for (const [key, rule] of Object.entries(service.labels)) {
            const router = /^traefik\.http\.routers\.([^.]+)\.rule$/.exec(key)?.[1]
            if (router === undefined) continue
            const guarded = (service.labels[`traefik.http.routers.${router}.middlewares`] ?? "") !== ""
            for (const match of rule.matchAll(HOST_RULE)) if (match[1] !== undefined) hosts.set(match[1], { target, guarded })
            for (const match of rule.matchAll(REGEXP_RULE)) {
                try {
                    if (match[1] !== undefined) regexps.push({ pattern: new RegExp(match[1]), target })
                } catch {
                    // a rule this reader cannot compile routes nothing it judges
                }
            }
        }
    }
    return { hosts, regexps }
}

/** Where a domain is served today, or undefined. A wildcard is judged by one probe name under it. */
export const servedTarget = (domain: string, observed: ServedRoutes): string | undefined => {
    if (!domain.startsWith("*.")) return observed.hosts.get(domain)?.target
    const probe = `app${domain.slice(1)}`
    return observed.regexps.find((entry) => entry.pattern.test(probe))?.target
}

const slug = (domain: string): string => domain.replace(/^\*\./, "any-").replaceAll(".", "-")

/** The stack file of the edge: one socat forwarder per route, with its Traefik labels; a guarded route's middleware reads its htpasswd line from the deploy's environment. */
export const renderEdge = (config: HostConfig, routes: readonly EdgeRoute[], socatImage: string): string => {
    const edge = config.edge
    if (edge === undefined) return ""
    const services: Record<string, unknown> = {}
    const defined = new Set<string>()
    for (const route of routes) {
        const labels: Record<string, string> = { "traefik.enable": "true", "traefik.swarm.network": edge.network, [`traefik.http.services.${route.service}.loadbalancer.server.port`]: "8080" }
        if (route.scheme === "h2c") labels[`traefik.http.services.${route.service}.loadbalancer.server.scheme`] = "h2c"
        const middleware = route.basicAuth === undefined ? undefined : `${route.basicAuth}-auth`
        if (middleware !== undefined && route.basicAuth !== undefined && !defined.has(middleware)) {
            labels[`traefik.http.middlewares.${middleware}.basicauth.users`] = `\${${authVariable(route.basicAuth)}}`
            defined.add(middleware)
        }
        const router = (name: string, rule: string, extra: Record<string, string>): void => {
            labels[`traefik.http.routers.${name}.rule`] = rule
            labels[`traefik.http.routers.${name}.entrypoints`] = edge.entrypoint
            labels[`traefik.http.routers.${name}.service`] = route.service
            if (middleware !== undefined) labels[`traefik.http.routers.${name}.middlewares`] = middleware
            for (const [key, value] of Object.entries(extra)) labels[`traefik.http.routers.${name}.${key}`] = value
        }
        for (const domain of route.domains) {
            if (domain.startsWith("*.")) {
                const base = domain.slice(2)
                router(`${route.service}-${slug(domain)}`, `HostRegexp(\`^[a-z0-9-]+\\.${base.replaceAll(".", "\\.")}$\`)`, { priority: "1", tls: "true" })
                if (route.names.length > 0) router(`${route.service}-${slug(base)}`, route.names.map((label) => `Host(\`${label}.${base}\`)`).join(" || "), { "tls.certresolver": edge.certresolver })
            } else {
                router(`${route.service}-${slug(domain)}`, `Host(\`${domain}\`)`, { "tls.certresolver": edge.certresolver })
            }
        }
        services[route.service] = {
            image: socatImage,
            command: ["TCP-LISTEN:8080,fork,reuseaddr", `TCP:${route.target}`],
            networks: [edge.network],
            deploy: { replicas: 1, labels, resources: { limits: { cpus: "0.5", memory: "64M" } }, restart_policy: { condition: "any" } },
        }
    }
    return stringify({ version: "3.8", services, networks: { [edge.network]: { external: true } } }, { lineWidth: 0 })
}

/** The step that makes an addon's edge basic-auth on the host once: a user named as the addon, a password in a root-only file, its htpasswd line. */
export const authStep = (addon: string, htpasswdImage: string): ApplyStep => ({
    id: `edge.auth.${addon}`,
    summary: `make the edge basic-auth of ${addon} on the host (user ${addon}, password in ${authDir(addon)}/password, root only, never printed)`,
    root: true,
    script: [
        "set -euo pipefail",
        "umask 077",
        `install -d -m 0700 ${q(authDir(addon))}`,
        `[ -s ${q(`${authDir(addon)}/password`)} ] || openssl rand -base64 33 | tr -d '\\n/+=' > ${q(`${authDir(addon)}/password`)}`,
        `[ -s ${q(`${authDir(addon)}/htpasswd`)} ] || docker run --rm -i --network none --entrypoint htpasswd ${q(htpasswdImage)} -niB ${q(addon)} < ${q(`${authDir(addon)}/password`)} > ${q(`${authDir(addon)}/htpasswd`)}`,
        "echo auth ready",
    ].join("\n"),
})

/** The edge change: per declared domain, ok, missing, unguarded or served elsewhere; the stack re-rendered and deployed whole when any is not ok. */
export const planEdge = (context: ProviderContext): Change => {
    const { config, observed, images } = context
    const routes = desiredRoutes(config)
    if (config.edge === undefined) {
        const wanted = routes.flatMap((route) => route.domains)
        return { subject: "edge", action: wanted.length === 0 ? "none" : "blocked", detail: wanted.length === 0 ? ["no domain declared, no edge"] : [`${String(wanted.length)} domain(s) declared but the host file has no edge: { on, stack }`], steps: [] }
    }
    const edge = config.edge
    const seen = observedRoutes(observed.services, edge.stack)
    const detail: string[] = []
    let changed = false
    for (const route of routes) {
        for (const domain of route.domains) {
            const target = servedTarget(domain, seen)
            const guard = route.basicAuth === undefined ? "" : ", behind basic-auth"
            if (target === route.target && (route.basicAuth === undefined || seen.hosts.get(domain)?.guarded === true)) detail.push(`${domain} -> ${route.target} (${route.owner}${guard}): ok`)
            else {
                changed = true
                detail.push(target === undefined ? `${domain} -> ${route.target} (${route.owner}${guard}): add` : target === route.target ? `${domain}: served unguarded today -> add basic-auth` : `${domain}: served by ${target} today -> ${route.target} (${route.owner})`)
            }
            if (domain.startsWith("*.")) {
                for (const label of route.names) {
                    const name = `${label}${domain.slice(1)}`
                    if (seen.hosts.get(name)?.target !== route.target) {
                        changed = true
                        detail.push(`${name} (certificate name) -> ${route.target}: add`)
                    }
                }
            }
        }
    }
    const declared = new Set(routes.flatMap((route) => route.domains.flatMap((domain) => [domain, ...route.names.map((label) => `${label}${domain.slice(1)}`)])))
    for (const host of seen.hosts.keys()) {
        if (!declared.has(host)) {
            changed = true
            detail.push(`${host}: routed by the edge stack but declared by no addon; dropped from the re-rendered stack`)
        }
    }
    // Names that do not resolve to the host are grouped by their parent: two or more under one parent ask for one wildcard record.
    const unresolved = routes.flatMap((route) => probeNames(route)).filter((name) => {
        const resolved = context.dns?.[name]
        return resolved !== undefined && !resolved.includes(config.publicIp)
    })
    const parents = new Map<string, string[]>()
    for (const name of unresolved) parents.set(name.split(".").slice(1).join("."), [...(parents.get(name.split(".").slice(1).join(".")) ?? []), name])
    for (const [parent, names] of parents) {
        if (names.length > 1) detail.push(`DNS: ${names.join(", ")} do not resolve to ${config.publicIp}: the owner adds one record *.${parent} A ${config.publicIp}`)
        else
            for (const name of names) {
                const resolved = context.dns?.[name] ?? []
                detail.push(`DNS: ${name} resolves to ${resolved.length > 0 ? resolved.join(", ") : "nothing"}, not ${config.publicIp}: the owner adds its A record`)
            }
    }
    if (!changed) return { subject: `edge ${edge.stack}`, action: "none", detail, steps: [] }
    const file = renderEdge(config, routes, images.socat)
    const guarded = [...new Set(routes.flatMap((route) => (route.basicAuth === undefined ? [] : [route.basicAuth])))]
    const script = [
        "set -euo pipefail",
        `docker network inspect ${q(edge.network)} >/dev/null`,
        ...guarded.map((addon) => `export ${authVariable(addon)}="$(cat ${q(`${authDir(addon)}/htpasswd`)})"`),
        // The edge stack is generated whole from the declarations, so --prune keeps it equal to them; no other stack is named.
        `docker stack deploy --prune -c - ${q(edge.stack)} <<'STARCI_EDGE'`,
        file.trimEnd(),
        "STARCI_EDGE",
    ].join("\n")
    const steps: ApplyStep[] = [...guarded.map((addon) => authStep(addon, images.htpasswd)), { id: "edge.deploy", summary: `deploy the generated edge stack ${edge.stack} (${String(routes.length)} forwarders)`, root: guarded.length > 0, script }]
    return { subject: `edge ${edge.stack}`, action: observed.stacks.includes(edge.stack) ? "update" : "create", detail, steps }
}
