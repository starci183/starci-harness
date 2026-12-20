import { stringify } from "yaml"
import { shellQuote } from "../infra/ssh.js"
import type { ApplyStep, Change, ProviderContext } from "./model.js"
import type { ObservedService } from "./probe.js"
import { catalogHosts, exposedHosts } from "./schema.js"
import { ssoGuards, ssoSetup } from "./sso.js"
import type { SsoGuard } from "./sso.js"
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
    /** The sign-in of a proxy-mode tool when the host's Keycloak layer is live (sso.ts): its oauth2-proxy's forward-auth, in place of basic-auth. */
    readonly forwardAuth?: SsoGuard
    /** Only this path of the domains (an oauth2-proxy's own `/oauth2/` callback paths on the hosts it guards). */
    readonly pathPrefix?: string
}

/** The folder on the host holding an addon's edge basic-auth (user, password, htpasswd), root only. */
export const authDir = (addon: string): string => `/etc/starci-host/${addon}-auth`

/** The environment variable the edge deploy reads an addon's htpasswd line from. */
export const authVariable = (addon: string): string => `EDGE_AUTH_${addon.toUpperCase().replaceAll("-", "_")}`

/** Where a catalog addon's host names land: a k3s tool at its cluster's ingress (its Ingress routes the name), an adopted service as it runs,
 * an owner verb's service in its stack, a part of another entry in that entry's stack, a stack entry's own service. One forwarder per target. */
const catalogRoutes = (config: HostConfig, addon: HostConfig["addons"][number], guards: ReadonlyMap<string, SsoGuard>): EdgeRoute[] => {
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
    const byTarget = new Map<string, { domains: string[]; auth: string; scheme: "http" | "h2c"; door: string; guard: SsoGuard | undefined }>()
    for (const host of catalogHosts(config, addon)) {
        const target = targetOf(host.service, host.port)
        const guard = host.auth === "basic" ? guards.get(host.host) : undefined
        const key = `${target}|${host.auth}|${host.scheme}|${guard?.clientId ?? ""}`
        const found = byTarget.get(key) ?? { domains: [], auth: host.auth, scheme: host.scheme, door: host.scheme === "h2c" ? host.host.split(".")[0] ?? "door" : "", guard }
        found.domains.push(host.host)
        byTarget.set(key, found)
    }
    return [...byTarget.entries()].map(([key, value]) => ({
        service: value.door === "" ? (addon.edgeService ?? addon.name) : `${addon.name}-${value.door}`,
        target: key.split("|")[0] ?? "",
        owner: `${addon.name} (${entryValue.category}/${entryValue.id})`,
        domains: value.domains,
        names: [],
        ...(value.guard !== undefined ? { forwardAuth: value.guard } : value.auth === "basic" ? { basicAuth: addon.name } : {}),
        ...(value.scheme === "h2c" ? { scheme: "h2c" as const } : {}),
    }))
}

/** The forwarders the declarations ask for; `guards` (sso.ts ssoGuards) puts a live Keycloak layer's forward-auth on the proxy-mode hosts. */
export const desiredRoutes = (config: HostConfig, guards: ReadonlyMap<string, SsoGuard> = new Map()): EdgeRoute[] => {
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
                const guard = exposed.auth === "basic" ? guards.get(exposed.host) : undefined
                routes.push({ service: `${addon.name}-${exposed.component}`, target: `${addon.stack ?? addon.name}_${exposed.component}:${String(exposed.port)}`, owner: `${addon.name}.${exposed.component}`, domains: [exposed.host], names: [], ...(guard !== undefined ? { forwardAuth: guard } : exposed.auth === "basic" ? { basicAuth: addon.name } : {}) })
            }
            continue
        }
        if (addon.kind === "catalog") {
            routes.push(...catalogRoutes(config, addon, guards))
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
    // Each guarded client's oauth2-proxy answers its own /oauth2/ paths (the sign-in callback) on the hosts it guards.
    const proxy = ssoSetup(config)?.proxy
    const byClient = new Map<string, { guard: SsoGuard; hosts: string[] }>()
    for (const [host, guard] of guards) byClient.set(guard.clientId, { guard, hosts: [...(byClient.get(guard.clientId)?.hosts ?? []), host] })
    for (const [clientId, value] of byClient) routes.push({ service: `${proxy?.name ?? "sso"}-${clientId}`, target: value.guard.proxyTarget, owner: `${proxy?.name ?? "sso"} (${clientId} sign-in)`, domains: value.hosts, names: [], pathPrefix: "/oauth2/" })
    return routes
}

/** Every host name a probe asks for: a plain domain as it is, a wildcard by its certificate names (else `app.`). */
export const probeNames = (route: EdgeRoute): string[] => route.domains.flatMap((domain) => (domain.startsWith("*.") ? (route.names.length === 0 ? [`app${domain.slice(1)}`] : route.names.map((label) => `${label}${domain.slice(1)}`)) : [domain]))

const HOST_RULE = /Host\(`([^`]+)`\)/g
const PATH_RULE = /PathPrefix\(`([^`]+)`\)/
const REGEXP_RULE = /HostRegexp\(`([^`]+)`\)/g

/** What guards a router: nothing, a basic-auth middleware, or a forward-auth (a sign-in proxy), read by meaning from the middlewares' labels. */
export type Guard = "" | "basic" | "forward"

/** What the edge stack serves today: per host or host regexp, the socat target and what guards its router; per host and path prefix, the target. */
export interface ServedRoutes {
    readonly hosts: Map<string, { readonly target: string; readonly guarded: boolean; readonly guard: Guard }>
    readonly paths: Map<string, string>
    readonly regexps: { readonly pattern: RegExp; readonly target: string }[]
}

export const observedRoutes = (services: readonly ObservedService[], stack: string): ServedRoutes => {
    const hosts = new Map<string, { target: string; guarded: boolean; guard: Guard }>()
    const paths = new Map<string, string>()
    const regexps: { pattern: RegExp; target: string }[] = []
    const mine = services.filter((entry) => entry.stack === stack)
    const kinds = new Map<string, Guard>()
    for (const service of mine) {
        for (const key of Object.keys(service.labels)) {
            const found = /^traefik\.http\.middlewares\.([^.]+)\.(basicauth|forwardauth)\./.exec(key)
            if (found?.[1] !== undefined) kinds.set(found[1], found[2] === "forwardauth" ? "forward" : "basic")
        }
    }
    for (const service of mine) {
        const target = service.args.find((arg) => arg.startsWith("TCP:"))?.slice(4) ?? ""
        for (const [key, rule] of Object.entries(service.labels)) {
            const router = /^traefik\.http\.routers\.([^.]+)\.rule$/.exec(key)?.[1]
            if (router === undefined) continue
            const middlewares = (service.labels[`traefik.http.routers.${router}.middlewares`] ?? "").split(",").map((name) => name.trim().replace(/@.*$/, "")).filter((name) => name !== "")
            const guard: Guard = middlewares.map((name) => kinds.get(name) ?? "basic").find((kind) => kind === "forward") ?? (middlewares.length > 0 ? "basic" : "")
            const prefix = PATH_RULE.exec(rule)?.[1]
            if (prefix !== undefined) {
                for (const match of rule.matchAll(HOST_RULE)) if (match[1] !== undefined) paths.set(`${match[1]}${prefix}`, target)
                continue
            }
            for (const match of rule.matchAll(HOST_RULE)) if (match[1] !== undefined) hosts.set(match[1], { target, guarded: guard !== "", guard })
            for (const match of rule.matchAll(REGEXP_RULE)) {
                try {
                    if (match[1] !== undefined) regexps.push({ pattern: new RegExp(match[1]), target })
                } catch {
                    // a rule this reader cannot compile routes nothing it judges
                }
            }
        }
    }
    return { hosts, paths, regexps }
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
    // Routes that share a service name (two addons on one `edgeService`) are ONE forwarder carrying all their routers; keying the service by
    // name alone let the later route replace the earlier, and the edge then served only the last addon's domains.
    const labelsOf = new Map<string, Record<string, string>>()
    for (const route of routes) {
        const labels = labelsOf.get(route.service) ?? { "traefik.enable": "true", "traefik.swarm.network": edge.network, [`traefik.http.services.${route.service}.loadbalancer.server.port`]: "8080" }
        labelsOf.set(route.service, labels)
        if (route.scheme === "h2c") labels[`traefik.http.services.${route.service}.loadbalancer.server.scheme`] = "h2c"
        const middleware = route.forwardAuth?.middleware ?? (route.basicAuth === undefined ? undefined : `${route.basicAuth}-auth`)
        if (middleware !== undefined && !defined.has(middleware)) {
            if (route.forwardAuth !== undefined) {
                labels[`traefik.http.middlewares.${middleware}.forwardauth.address`] = route.forwardAuth.address
                labels[`traefik.http.middlewares.${middleware}.forwardauth.trustForwardHeader`] = "true"
                labels[`traefik.http.middlewares.${middleware}.forwardauth.authResponseHeaders`] = "X-Auth-Request-User,X-Auth-Request-Email"
            } else if (route.basicAuth !== undefined) labels[`traefik.http.middlewares.${middleware}.basicauth.users`] = `\${${authVariable(route.basicAuth)}}`
            defined.add(middleware)
        }
        const router = (name: string, rule: string, extra: Record<string, string>): void => {
            // a stack file is interpolated by docker stack deploy: a literal $ (a HostRegexp anchor) is written $$
            labels[`traefik.http.routers.${name}.rule`] = rule.replaceAll("$", "$$$$")
            labels[`traefik.http.routers.${name}.entrypoints`] = edge.entrypoint
            labels[`traefik.http.routers.${name}.service`] = route.service
            if (middleware !== undefined) labels[`traefik.http.routers.${name}.middlewares`] = middleware
            for (const [key, value] of Object.entries(extra)) labels[`traefik.http.routers.${name}.${key}`] = value
        }
        for (const domain of route.domains) {
            if (route.pathPrefix !== undefined) {
                router(`${route.service}-${slug(domain)}-${slug(route.pathPrefix.replaceAll("/", ""))}`, `Host(\`${domain}\`) && PathPrefix(\`${route.pathPrefix}\`)`, { "tls.certresolver": edge.certresolver, priority: "1000" })
            } else if (domain.startsWith("*.")) {
                const base = domain.slice(2)
                router(`${route.service}-${slug(domain)}`, `HostRegexp(\`^[a-z0-9-]+\\.${base.replaceAll(".", "\\.")}$\`)`, { priority: "1", tls: "true" })
                if (route.names.length > 0) router(`${route.service}-${slug(base)}`, route.names.map((label) => `Host(\`${label}.${base}\`)`).join(" || "), { "tls.certresolver": edge.certresolver })
            } else {
                router(`${route.service}-${slug(domain)}`, `Host(\`${domain}\`)`, { "tls.certresolver": edge.certresolver })
            }
        }
        if (services[route.service] !== undefined) continue
        services[route.service] = {
            image: socatImage,
            command: ["TCP-LISTEN:8080,fork,reuseaddr", `TCP:${route.target}`],
            networks: [edge.network],
            deploy: { replicas: 1, labels: labelsOf.get(route.service), resources: { limits: { cpus: "0.5", memory: "64M" } }, restart_policy: { condition: "any" } },
        }
    }
    return stringify({ version: "3.8", services, networks: { [edge.network]: { external: true } } }, { lineWidth: 0 })
}

/** Forwarder names that two routes share while forwarding to different targets (or schemes): one socat has one target, so those cannot be merged. */
export const serviceConflicts = (routes: readonly EdgeRoute[]): string[] => {
    const first = new Map<string, EdgeRoute>()
    const out: string[] = []
    for (const route of routes) {
        const other = first.get(route.service)
        if (other === undefined) first.set(route.service, route)
        else if (other.target !== route.target || (other.scheme ?? "") !== (route.scheme ?? ""))
            out.push(`edge service "${route.service}" is shared by ${other.owner} (-> ${other.target}) and ${route.owner} (-> ${route.target}): one forwarder has one target, give one of them its own edgeService`)
    }
    return out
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
    const routes = desiredRoutes(config, ssoGuards(config, context))
    if (config.edge === undefined) {
        const wanted = routes.flatMap((route) => route.domains)
        return { subject: "edge", action: wanted.length === 0 ? "none" : "blocked", detail: wanted.length === 0 ? ["no domain declared, no edge"] : [`${String(wanted.length)} domain(s) declared but the host file has no edge: { on, stack }`], steps: [] }
    }
    const edge = config.edge
    const conflicts = serviceConflicts(routes)
    if (conflicts.length > 0) return { subject: `edge ${edge.stack}`, action: "blocked", detail: conflicts, steps: [] }
    const seen = observedRoutes(observed.services, edge.stack)
    const detail: string[] = []
    let changed = false
    for (const route of routes) {
        for (const domain of route.domains) {
            if (route.pathPrefix !== undefined) {
                const served = seen.paths.get(`${domain}${route.pathPrefix}`)
                if (served === route.target) detail.push(`${domain}${route.pathPrefix} -> ${route.target} (${route.owner}): ok`)
                else {
                    changed = true
                    detail.push(served === undefined ? `${domain}${route.pathPrefix} -> ${route.target} (${route.owner}): add` : `${domain}${route.pathPrefix}: served by ${served} today -> ${route.target} (${route.owner})`)
                }
                continue
            }
            const target = servedTarget(domain, seen)
            const want: Guard = route.forwardAuth !== undefined ? "forward" : route.basicAuth !== undefined ? "basic" : ""
            const guard = want === "forward" ? `, behind the sign-in of ${route.forwardAuth?.clientId ?? ""}` : want === "basic" ? ", behind basic-auth" : ""
            const have = seen.hosts.get(domain)?.guard ?? ""
            if (target === route.target && (want === "" || have === want)) detail.push(`${domain} -> ${route.target} (${route.owner}${guard}): ok`)
            else {
                changed = true
                detail.push(target === undefined ? `${domain} -> ${route.target} (${route.owner}${guard}): add` : target === route.target ? `${domain}: served ${have === "" ? "unguarded" : have === "basic" ? "behind basic-auth" : "behind a sign-in"} today -> ${want === "forward" ? "the sign-in of the realm ops" : "basic-auth"}` : `${domain}: served by ${target} today -> ${route.target} (${route.owner})`)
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
    const declared = new Set(routes.filter((route) => route.pathPrefix === undefined).flatMap((route) => route.domains.flatMap((domain) => [domain, ...route.names.map((label) => `${label}${domain.slice(1)}`)])))
    const declaredPaths = new Set(routes.flatMap((route) => (route.pathPrefix === undefined ? [] : route.domains.map((domain) => `${domain}${route.pathPrefix ?? ""}`))))
    for (const path of seen.paths.keys()) {
        if (!declaredPaths.has(path)) {
            changed = true
            detail.push(`${path}: routed by the edge stack but declared by no addon; dropped from the re-rendered stack`)
        }
    }
    for (const host of seen.hosts.keys()) {
        if (!declared.has(host)) {
            changed = true
            detail.push(`${host}: routed by the edge stack but declared by no addon; dropped from the re-rendered stack`)
        }
    }
    // Names that do not resolve to the host are grouped by their parent: two or more under one parent ask for one wildcard record.
    const unresolved = [...new Set(routes.flatMap((route) => probeNames(route)))].filter((name) => {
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
    const steps: ApplyStep[] = [...guarded.map((addon) => authStep(addon, images.htpasswd)), { id: "edge.deploy", summary: `deploy the generated edge stack ${edge.stack} (${String(new Set(routes.map((route) => route.service)).size)} forwarders)`, root: guarded.length > 0, script }]
    return { subject: `edge ${edge.stack}`, action: observed.stacks.includes(edge.stack) ? "update" : "create", detail, steps }
}
