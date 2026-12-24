// Sign-in through Keycloak (sso.ts), the opt-in layer: a host that does not pick keycloak gets no client, no step and the edge as before; a host
// that picks it lists one client per tool of realm ops with its redirect URIs (a monitor's proxy-mode components grouped), holds the layer until
// the owner seals the Keycloak admin while the edge keeps basic-auth, and once sealed makes the realm with kcadm (the password never in an argv,
// no secret value rendered), runs one oauth2-proxy per proxy client and puts its forward-auth and callback route on the edge.
import assert from "node:assert/strict"
import test from "node:test"
import { byCodeUnit } from "../../shared/rule-paths.js"
import { parse } from "yaml"
import { defaultCatalog } from "./catalog.js"
import { desiredRoutes, observedRoutes, planEdge, renderEdge } from "./edge.js"
import { describePlan, hostImages, planHost } from "./host.js"
import type { Observed, ObservedService } from "./probe.js"
import { parseHostConfig } from "./schema.js"
import { planSso, realmMarker, ssoGuards, ssoSetup } from "./sso.js"
import { locateInfra } from "../config/infra.js"

const catalog = defaultCatalog()
const images = hostImages(locateInfra(), catalog)

const BASE = `host: sso-1
ssh: sso-1-deploy
publicIp: 203.0.113.30
edge: { on: swarm, stack: control-edge }
zone: example.org
categories:
  registry: { active: zot, aliases: [{ domain: registry.example.org }] }
AUTH
platforms:
  swarm: { kind: docker, swarm: true }
addons:
  monitor:
    on: swarm
    stack: starci-monitor
    domain: monitor.example.org
    components:
      prometheus:   { expose: true }
      alertmanager: { expose: true }
      grafana:      { expose: true }
      loki:         { expose: true }
      tempo:        { expose: true }
  registry: { on: swarm, use: zot, data: /srv/registry, accounts: [ci], namespaces: [app] }
  app-site: { on: swarm, stacks: [site], expose: "web:80", domains: [app.example.com] }
`
const PICKED = BASE.replace("AUTH", "  auth: { active: keycloak }").concat("  keycloak: { on: swarm, use: keycloak, adopt: site_keycloak }\n  oauth2-proxy: { on: swarm, use: oauth2-proxy }\n")
const config = (text: string) => parseHostConfig(text, "sso-1.yaml", catalog)

const service = (name: string): ObservedService => ({ name, stack: name.split("_")[0] ?? "", running: 1, desired: 1, image: "img:1", labels: {}, args: [], networks: ["edge"], limits: { cpus: 0, memoryMib: 0 } })
const observed = (paths: Record<string, boolean> = {}): Observed => ({
    login: "deploy",
    swarm: "active",
    dockerVersion: "29.1.0",
    stacks: ["starci-monitor", "site", "control-edge"],
    services: [service("starci-monitor_prometheus"), service("starci-monitor_grafana"), service("site_keycloak")],
    secrets: [],
    configs: [],
    networks: ["edge"],
    stats: {},
    vms: [],
    bridges: {},
    firewall: { readable: true, rules: [], unitEnabled: "enabled" },
    daemons: [],
    k3s: [],
    paths,
    memory: { totalMib: 64000, availableMib: 40000 },
})

void test("every catalog UI that is not public declares how it signs in", () => {
    for (const entryValue of Object.values(catalog.entries)) if (entryValue.ui !== undefined && entryValue.ui.auth !== "public") assert.ok(entryValue.sso !== undefined, entryValue.id)
    assert.equal(catalog.entries.grafana?.sso?.mode, "oidc")
    assert.equal(catalog.entries.prometheus?.sso?.mode, "proxy")
})

void test("a host that does not pick keycloak has no sign-in layer: no client, no change, basic-auth at the edge", () => {
    const host = config(BASE.replace("AUTH\n", ""))
    assert.equal(ssoSetup(host), undefined)
    assert.deepEqual(planSso({ config: host, observed: observed(), images }), [])
    const prometheus = desiredRoutes(host).find((route) => route.domains.includes("prometheus.monitor.example.org"))
    assert.equal(prometheus?.basicAuth, "monitor")
    assert.equal(prometheus.forwardAuth, undefined)
})

void test("a host that picks keycloak lists one client per tool of realm ops with its redirect URIs; no product app gets one", () => {
    const setup = ssoSetup(config(PICKED))
    assert.ok(setup !== undefined)
    assert.equal(setup.issuer, "https://keycloak.auth.example.org/realms/ops")
    const byId = Object.fromEntries(setup.clients.map((client) => [client.clientId, client]))
    assert.deepEqual(Object.keys(byId).sort(byCodeUnit), ["monitor-grafana", "monitor-metrics", "monitor-telemetry", "registry"])
    assert.equal(byId.registry?.mode, "oidc")
    assert.ok(byId.registry.redirectUris.includes("https://zot.registry.example.org/zot/auth/callback/oidc"))
    assert.ok(byId.registry.redirectUris.includes("https://registry.example.org/zot/auth/callback/oidc"))
    assert.deepEqual(byId["monitor-grafana"]?.redirectUris, ["https://grafana.monitor.example.org/login/generic_oauth"])
    assert.deepEqual(byId["monitor-metrics"]?.tools, ["prometheus", "alertmanager"])
    assert.deepEqual(byId["monitor-metrics"].redirectUris, ["https://prometheus.monitor.example.org/oauth2/callback", "https://alertmanager.monitor.example.org/oauth2/callback"])
    assert.ok(!setup.clients.some((client) => client.addon === "app-site"))
})

void test("until the owner seals the Keycloak admin the layer is blocked and the edge keeps basic-auth", () => {
    const host = config(PICKED)
    const changes = planSso({ config: host, observed: observed(), images })
    assert.equal(changes.length, 1)
    assert.equal(changes[0]?.action, "blocked")
    assert.ok(changes[0].detail.some((line) => line.includes("/etc/starci-host/sealed/keycloak/admin")))
    assert.ok(changes[0].detail.some((line) => line.includes("edge keeps basic-auth")))
    assert.equal(ssoGuards(host, { observed: observed() }).size, 0)
    const text = describePlan(planHost(host, observed(), images))
    assert.match(text, /sso keycloak realm ops: blocked/)
    assert.match(text, /client monitor-metrics \(oauth2-proxy; monitor: prometheus, alertmanager\) redirect https:\/\/prometheus\.monitor\.example\.org\/oauth2\/callback/)
})

void test("sealed, apply makes the realm with kcadm, runs the proxies and the edge signs the proxy-mode hosts in", () => {
    const host = config(PICKED)
    const setup = ssoSetup(host)
    assert.ok(setup, "the host picks a single sign-on")
    const seen = observed({ [setup.adminSeal]: true })
    const changes = planSso({ config: host, observed: seen, images })
    const realm = changes.find((change) => change.subject === "sso keycloak realm ops")
    assert.equal(realm?.action, "update")
    const script = realm.steps[0]?.script ?? ""
    assert.match(script, /docker exec -e KC_CLI_PASSWORD "\$cid" \/opt\/keycloak\/bin\/kcadm\.sh/)
    assert.doesNotMatch(script, /--password/)
    assert.match(script, /CONFIGURE_TOTP -r ops -s enabled=true -s defaultAction=true/)
    assert.match(script, /client 'monitor-metrics' '\["https:\/\/prometheus\.monitor\.example\.org\/oauth2\/callback"/)
    assert.match(script, /enabled=false && echo "client \$name disabled"/)
    assert.ok(!/realms\/site|-r site/.test(script), "no product realm is touched")
    const proxies = changes.find((change) => change.subject === "sso proxies oauth2-proxy")
    assert.equal(proxies?.action, "create")
    assert.match(proxies.steps[0]?.script ?? "", /allowed_roles = \["monitor-metrics:admin", "monitor-metrics:operator", "monitor-metrics:viewer"\]/)
    // Applied: the marker stands, nothing more to do for the realm.
    assert.equal(planSso({ config: host, observed: observed({ [setup.adminSeal]: true, [realmMarker(setup, host.host)]: true }), images })[0]?.action, "none")
    const routes = desiredRoutes(host, ssoGuards(host, { observed: seen }))
    const prometheus = routes.find((route) => route.domains.includes("prometheus.monitor.example.org") && route.pathPrefix === undefined)
    assert.equal(prometheus?.forwardAuth?.address, "http://oauth2-proxy_monitor-metrics:4180/")
    assert.equal(prometheus.basicAuth, undefined)
    const callback = routes.find((route) => route.pathPrefix === "/oauth2/" && route.target === "oauth2-proxy_monitor-metrics:4180")
    assert.deepEqual(callback?.domains, ["prometheus.monitor.example.org", "alertmanager.monitor.example.org"])
    // grafana keeps its own login (now OIDC against its client): the edge does not guard it.
    assert.equal(routes.find((route) => route.domains.includes("grafana.monitor.example.org"))?.forwardAuth, undefined)
    // The rendered edge, read back, is judged by meaning: nothing left to change.
    const file = renderEdge(host, routes, images.socat)
    assert.match(file, /forwardauth\.address: http:\/\/oauth2-proxy_monitor-metrics:4180\//)
    const parsed = parse(file) as { services: Record<string, { command: string[]; deploy: { labels: Record<string, string> } }> }
    const served: ObservedService[] = Object.entries(parsed.services).map(([name, value]) => ({ ...service(`control-edge_${name}`), labels: value.deploy.labels, args: value.command }))
    const edge = planEdge({ config: host, observed: { ...seen, services: [...seen.services, ...served] }, images })
    assert.equal(edge.action, "none", edge.detail.join("\n"))
    assert.equal(observedRoutes(served, "control-edge").hosts.get("prometheus.monitor.example.org")?.guard, "forward")
})
