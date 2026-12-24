// The addon catalog (infra/catalog) and a host file that uses it: every entry loads, every pin resolves to a digest, every alert an
// entry names is a rule of the monitoring stack; `use:` parses into the entry's kind and the category's active tool; a broken use is refused
// with its typed code; the plan renders a stack entry, holds an unsealed one as needs-seal with its seal command, adopts an adopted one, and
// prints the budget per category; the edge routes each tool host, a door in h2c and the active tool's aliases; no secret value is rendered.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { parse } from "yaml"
import { CATEGORIES, defaultCatalog, entryLimits, pinsOf } from "./catalog.js"
import { catalogRows, sandboxConfig, testOrder } from "./catalog-test.js"
import { desiredRoutes, renderEdge } from "./edge.js"
import { describePlan, hostImages, planHost, undeclaredOf } from "./host.js"
import type { Images } from "./model.js"
import type { Observed, ObservedService } from "./probe.js"
import { catalogStack, helmChart, sealsOf, secretLines, stackStep } from "./providers/catalog.js"
import { HostConfigError, parseHostConfig } from "./schema.js"
import type { HostConfig } from "./schema.js"
import { locateInfra } from "../config/infra.js"

const catalog = defaultCatalog()
const infraDir = locateInfra()
const pinned = hostImages(infraDir, catalog)
const images: Images = { ...pinned }

const HOST = `host: cat-1
ssh: cat-1-deploy
publicIp: 203.0.113.20
shared: true
budgetTarget: 45g
edge: { on: swarm, stack: control-edge }
zone: example.org
categories:
  manage:   { active: portainer }
  registry: { active: zot, aliases: [{ domain: registry.example.org }] }
  ci:       { active: github-runner }
  status:   { active: gatus, aliases: [{ domain: status.example.org }] }
platforms:
  swarm:        { kind: docker, swarm: true }
  docker-build: { kind: docker, swarm: false, rootless: true, socket: /run/docker-build.sock, dataRoot: /srv/docker-build, limits: { cpus: 8, memory: 16g } }
  k3s-ops:
    kind: k3s
    vm: { name: ops-vm, cpu: 8, ram: 24Gi, disk: 200Gi, ip: 192.168.122.20 }
    ssh: { user: ops, key: ~/.ssh/ops-vm }
addons:
  monitor:
    on: swarm
    stack: starci-monitor
    domain: monitor.example.org
    components:
      prometheus: { expose: true }
      blackbox: {}
  registry:
    on: swarm
    use: zot
    data: /srv/registry
    accounts: [ci]
    limits: { cpus: 2, memory: 2g }
  build:
    on: docker-build
    use: github-runner
    runner: github
    repos: [example/app]
    pushTo: registry
    limits: { cpus: 8, memory: 16g }
  starci-portainer: { on: swarm, use: portainer, adopt: ops_portainer }
  starci-dozzle:    { on: swarm, use: dozzle }
  starci-woodpecker: { on: swarm, use: woodpecker }
  starci-woodpecker-agent: { on: docker-build, use: woodpecker-agent }
  starci-argocd:    { on: k3s-ops, use: argocd }
  starci-gatus:     { on: swarm, use: gatus }
`
const hostConfig = (text = HOST): HostConfig => parseHostConfig(text, "cat-1.yaml", catalog)

/** The addon `name` of `config`, failing the test when the host file does not declare it. */
const addonOf = (config: HostConfig, name: string): HostConfig["addons"][number] => {
    const found = config.addons.find((addon) => addon.name === name)
    assert.ok(found, `the host file declares ${name}`)
    return found
}
const refusedWith = (text: string, code: string): void => {
    assert.throws(
        () => hostConfig(text),
        (error: unknown) => error instanceof HostConfigError && error.problems.some((problem) => problem.code === code),
        `refused with ${code}`,
    )
}

const digest = `@sha256:${"a".repeat(64)}`
const service = (name: string, extra: Partial<ObservedService> = {}): ObservedService => ({
    name,
    stack: name.split("_")[0] ?? "",
    running: 1,
    desired: 1,
    image: "img:1",
    labels: { "com.docker.stack.namespace": name.split("_")[0] ?? "" },
    args: [],
    networks: ["edge"],
    limits: { cpus: 0, memoryMib: 0 },
    ...extra,
})
const observed = (overrides: Partial<Observed> = {}): Observed => ({
    login: "deploy",
    swarm: "active",
    dockerVersion: "29.1.0",
    stacks: ["starci-monitor", "ops", "control-edge"],
    services: [
        service("starci-monitor_prometheus", { image: `${(images.pins?.prometheus ?? "").split("@")[0] ?? ""}${digest}`, args: ["--storage.tsdb.retention.time=15d"], limits: { cpus: 0.5, memoryMib: 512 } }),
        service("ops_portainer", { image: `portainer/portainer-ce:2.21.5${digest}`, limits: { cpus: 0.5, memoryMib: 256 } }),
    ],
    secrets: [],
    configs: [],
    networks: ["edge", "starci-monitor"],
    stats: {},
    vms: [],
    bridges: {},
    firewall: { readable: true, rules: [], unitEnabled: "enabled" },
    daemons: [],
    k3s: [],
    paths: {},
    memory: { totalMib: 128_000, availableMib: 74_000 },
    ...overrides,
})

void test("the catalog: 13 categories, each with tools; every entry's platforms, limits and pins resolve to digests", () => {
    assert.equal(CATEGORIES.length, 13)
    for (const category of CATEGORIES) assert.ok(Object.values(catalog.entries).some((entryValue) => entryValue.category === category), `${category} has a tool`)
    for (const entryValue of Object.values(catalog.entries)) {
        for (const ref of pinsOf(entryValue)) assert.match(pinned.pins?.[ref.pin] ?? "", /@sha256:[0-9a-f]{64}$/, `${entryValue.id} pin ${ref.pin}`)
        if (entryValue.install.by === "helm" || entryValue.install.by === "manifest") assert.ok(entryLimits(entryValue).memoryMib > 0, `${entryValue.id} declares its limits`)
        assert.ok(entryValue.idle.length > 0)
    }
    const rows = catalogRows(catalog, pinned.pins ?? {})
    assert.equal(rows.length, Object.keys(catalog.entries).length)
})

void test("every alert an entry names is a rule of the monitoring stack (alerts.yml or a component's alerts)", () => {
    const rules = new Set<string>()
    const collect = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(collect)
        else if (value !== null && typeof value === "object") {
            const record = value as Record<string, unknown>
            if (typeof record.alert === "string") rules.add(record.alert)
            Object.values(record).forEach(collect)
        }
    }
    collect(parse(readFileSync(join(infraDir, "vps", "monitor", "alerts.yml"), "utf8")))
    collect(parse(readFileSync(join(infraDir, "vps", "monitor", "components.yaml"), "utf8")))
    for (const entryValue of Object.values(catalog.entries)) for (const alert of entryValue.monitor.alerts) assert.ok(rules.has(alert), `${entryValue.id} names ${alert}`)
    const dashboards = parse(readFileSync(join(infraDir, "vps", "monitor", "components.yaml"), "utf8")) as { components: Record<string, { dashboards?: string[] }> }
    assert.ok(dashboards.components.grafana?.dashboards?.includes("grafana/dashboards/deployments.json"))
})

void test("use: parses into the entry's kind and role; aliases follow the active tool; a slice-1 kind keeps its provider", () => {
    const config = hostConfig()
    const by = (name: string) => config.addons.find((addon) => addon.name === name)
    assert.equal(by("registry")?.kind, "registry")
    assert.equal(by("registry")?.role, "active")
    assert.deepEqual(by("registry")?.domains, ["zot.registry.example.org", "registry.example.org"])
    assert.equal(by("build")?.kind, "runner")
    assert.equal(by("starci-dozzle")?.kind, "catalog")
    assert.equal(by("starci-dozzle")?.role, "idle")
    assert.equal(by("starci-gatus")?.role, "active")
})

void test("a broken use is refused with its typed code", () => {
    refusedWith(HOST.replace("use: dozzle", "use: nope"), "HOST_CATALOG_UNKNOWN")
    refusedWith(HOST.replace("starci-argocd:    { on: k3s-ops, use: argocd }", "starci-argocd:    { on: swarm, use: argocd }"), "HOST_CATALOG_PLATFORM")
    refusedWith(HOST.replace("  starci-gatus:     { on: swarm, use: gatus }", "  starci-gatus:     { on: swarm, use: gatus }\n  starci-gatus-2:   { on: swarm, use: gatus }"), "HOST_CATALOG_TWICE")
    refusedWith(HOST.replace("  starci-woodpecker: { on: swarm, use: woodpecker }\n", ""), "HOST_CATALOG_REQUIRES")
    refusedWith(HOST.replace("manage:   { active: portainer }", "manage:   { active: argocd }"), "HOST_CATEGORY_ACTIVE")
    refusedWith(HOST.replace("  ci:       { active: github-runner }", "  build:    { active: x }"), "HOST_CATEGORY_UNKNOWN")
    refusedWith(HOST.replace("zone: example.org\n", ""), "HOST_CATALOG_ZONE")
})

void test("the plan: a stack entry deploys at its render, an unsealed one is held with its seal command, an adopted one is judged, the budget per category", () => {
    const config = hostConfig()
    const plan = planHost(config, observed(), images)
    const change = (name: string) => plan.changes.find((entry) => entry.subject.startsWith(`addon ${name} `))
    assert.equal(change("starci-dozzle")?.action, "create")
    assert.match(change("starci-dozzle")?.steps[0]?.script ?? "", /docker stack deploy --prune -c - 'starci-dozzle'/)
    assert.equal(change("starci-portainer")?.action, "none")
    const woodpecker = change("starci-woodpecker")
    assert.ok(woodpecker?.detail.some((line) => line.startsWith("needs owner seal: github-client") && line.includes("sudo install -D -m 0600 /dev/stdin /etc/starci-host/sealed/starci-woodpecker/github-client")))
    assert.equal(change("starci-argocd")?.action, "create")
    const text = describePlan(plan)
    assert.match(text, /budget by category/)
    assert.match(text, /\n {2}manage +host/)
    assert.match(text, /k3s-ops reserves 24G on the host/)
    assert.match(text, /against the target 45G/)
    assert.ok(!undeclaredOf(config, observed()).some((line) => line.includes("ops")), "an adopted stack is no stranger")
    // The stack is judged by its render label: the same render running is no change.
    const stack = catalogStack(config, addonOf(config, "starci-dozzle"), images.pins ?? {})
    const running = planHost(config, observed({ services: [...observed().services, service("starci-dozzle_dozzle", { labels: { "com.docker.stack.namespace": "starci-dozzle", "starci.host-config.render": stack.render } })] }), images)
    assert.equal(running.changes.find((entry) => entry.subject.startsWith("addon starci-dozzle "))?.action, "none")
})

void test("a missing required seal exits 4 naming HOST_NEEDS_SEAL; secrets are made on the host and never rendered", () => {
    const config = hostConfig()
    const woodpecker = addonOf(config, "starci-woodpecker")
    const lines = secretLines(config, woodpecker, ["github-client"]).join("\n")
    assert.match(lines, /HOST_NEEDS_SEAL: starci-woodpecker\/github-client .*exit 4/)
    assert.equal(sealsOf(config, woodpecker).length, 2)
    const step = stackStep(config, woodpecker, images.pins ?? {})
    assert.match(step.script, /openssl rand -hex 32/)
    assert.doesNotMatch(step.script, /WOODPECKER_AGENT_SECRET: [a-f0-9]{16}/)
    const argocd = addonOf(config, "starci-argocd")
    assert.match(helmChart(config, argocd).manifest, /fullnameOverride: starci-argocd/)
})

void test("the edge routes each tool host, a door in h2c, an adopted service as it runs and the active tool's aliases", () => {
    const config = hostConfig()
    const routes = desiredRoutes(config)
    const of = (domain: string) => routes.find((route) => route.domains.includes(domain))
    assert.equal(of("dozzle.manage.example.org")?.target, "starci-dozzle_dozzle:8080")
    assert.equal(of("dozzle.manage.example.org")?.basicAuth, "starci-dozzle")
    assert.equal(of("portainer.manage.example.org")?.target, "ops_portainer:9000")
    assert.equal(of("argocd.cd.example.org")?.target, "192.168.122.20:30080")
    assert.equal(of("woodpecker-grpc.ci.example.org")?.scheme, "h2c")
    assert.equal(of("status.example.org")?.target, "starci-gatus_gatus:8080")
    assert.equal(of("registry.example.org")?.target, "registry_zot:5000")
    assert.match(renderEdge(config, routes, images.socat), /loadbalancer.server.scheme: h2c/)
})

void test("the install test sandbox orders requirements first and names every entry by its id", () => {
    assert.deepEqual(testOrder(catalog, ["woodpecker-agent"]).map((entryValue) => entryValue.id), ["woodpecker", "woodpecker-agent"])
    const config = sandboxConfig(catalog, testOrder(catalog, ["otel-collector"]), "docker")
    assert.deepEqual(config.addons.filter((addon) => addon.kind === "catalog").map((addon) => addon.name), ["victoriametrics", "otel-collector"])
})

void test("a literal $ of an entry (a shell's $(cat ...)) is doubled in the stack file; the deploy's own ${SECRET_*} stays one", () => {
    const config = hostConfig(HOST.replace("  starci-gatus:     { on: swarm, use: gatus }", "  starci-gatus:     { on: swarm, use: gatus }\n  starci-drone:     { on: swarm, use: drone }"))
    const drone = addonOf(config, "starci-drone")
    const file = catalogStack(config, drone, images.pins ?? {}).file
    assert.match(file, /\$\$\(cat \/run\/secrets\/github-client\)/)
    assert.doesNotMatch(file, /[^$]\$\(cat/)
    assert.match(file, /name: \$\{SECRET_GITHUB_CLIENT\}/)
})
