// The host file of an app (.starcistacks/hosts/<host>.yaml) without a server: the schema admits the fixture and refuses each broken shape with
// its typed code; the probe's output parses; the plan of a fixed observation is "no change" where the host matches, a move where a domain is
// served elsewhere, a create where an addon is absent; the rules file, the edge stack and the registry stack render as declared and carry no
// secret value; apply refuses without --confirm and under the memory floor.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { desiredRoutes, observedRoutes, planEdge, renderEdge, serviceConflicts, servedTarget } from "./edge.js"
import { applyPlan, applySteps, stepScript, describePlan, planHost, statusFrom, undeclaredOf } from "./host.js"
import type { Images } from "./model.js"
import { readObserved } from "./probe.js"
import type { Observed, ObservedService } from "./probe.js"
import { daemonUnitFile, registryStack, zotConfig } from "./providers/docker.js"
import { firewallRules } from "./providers/libvirt.js"
import { agentManifests, alloyConfig } from "./providers/monitor.js"
import { exposedHosts, HostConfigError, parseHostConfig } from "./schema.js"
import type { DockerPlatform, HostConfig } from "./schema.js"

const here = dirname(fileURLToPath(import.meta.url))
const fixturePath = join(here, "..", "..", "..", "src", "harness", "host-config", "fixtures", "box-1.yaml")
const fixtureText = readFileSync(fixturePath, "utf8")
const config = (): HostConfig => parseHostConfig(fixtureText, fixturePath)

const digest = (n: string): string => `@sha256:${n.repeat(64).slice(0, 64)}`
const images: Images = {
    socat: `alpine/socat:1.8.0.1${digest("a")}`,
    zot: `ghcr.io/project-zot/zot-linux-amd64:v2.1.24${digest("b")}`,
    runner: `ghcr.io/actions/actions-runner:2.339.0${digest("c")}`,
    buildkit: `moby/buildkit:v0.34.2-rootless${digest("d")}`,
    htpasswd: `httpd:2.4.66-alpine${digest("e")}`,
    alloy: `grafana/alloy:v1.21.3${digest("f")}`,
    nodeExporter: `prom/node-exporter:v1.12.1${digest("1")}`,
    cadvisor: `gcr.io/cadvisor/cadvisor:v0.55.1${digest("2")}`,
}

/** A text with one problem: the fixture with a replacement applied. */
const broken = (from: string | RegExp, to: string): string => {
    const text = fixtureText.replace(from, to)
    assert.notEqual(text, fixtureText, `the replacement of ${String(from)} applies`)
    return text
}
const refusedWith = (text: string, code: string, name = "box-1.yaml"): void => {
    assert.throws(
        () => parseHostConfig(text, name),
        (error: unknown) => error instanceof HostConfigError && error.problems.some((problem) => problem.code === code),
        `refused with ${code}`,
    )
}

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

const forwarder = (name: string, target: string, rules: Readonly<Record<string, string>>, guarded: readonly string[] = []): ObservedService =>
    service(`control-edge_${name}`, {
        stack: "control-edge",
        args: ["TCP-LISTEN:8080,fork,reuseaddr", `TCP:${target}`],
        labels: {
            "com.docker.stack.namespace": "control-edge",
            ...Object.fromEntries(Object.entries(rules).map(([router, rule]) => [`traefik.http.routers.${router}.rule`, rule])),
            ...Object.fromEntries(guarded.map((router) => [`traefik.http.routers.${router}.middlewares`, "monitor-auth"])),
        },
    })

/** The host as the fixture describes it, except: the registry is still served by the k3s VM, and the build daemon and agents are not there. */
const observedBox = (overrides: Partial<Observed> = {}): Observed => ({
    login: "deploy",
    swarm: "active",
    dockerVersion: "26.1.3",
    stacks: ["shop-production", "shop-staging", "starci-monitor", "control-edge", "other-team"],
    services: [
        service("shop-production_api"),
        service("shop-staging_api"),
        service("starci-monitor_prometheus", { image: `prom/prometheus:v3.15.1${digest("9")}`, args: ["--storage.tsdb.retention.time=15d"], limits: { cpus: 0.5, memoryMib: 512 } }),
        service("starci-monitor_grafana", { image: `grafana/grafana:13.3.0${digest("8")}`, limits: { cpus: 0.5, memoryMib: 256 } }),
        service("starci-monitor_node-exporter", { image: `prom/node-exporter:v1.12.1${digest("7")}`, limits: { cpus: 0.1, memoryMib: 64 } }),
        forwarder("gateway", "192.168.122.10:30080", { "web-apex": "Host(`example.vn`)", "web-admin": "Host(`admin.example.vn`)", "web-registry": "Host(`registry.example.vn`)" }),
        forwarder("t1", "192.168.122.123:80", { "t1-any": String.raw`HostRegexp(` + "`^[a-z0-9-]+\\.t1\\.example\\.vn$`" + ")", t1: "Host(`app.t1.example.vn`) || Host(`api.t1.example.vn`)" }),
        forwarder("t2", "192.168.201.10:80", { "t2-any": String.raw`HostRegexp(` + "`^[a-z0-9-]+\\.t2\\.example\\.vn$`" + ")" }),
        forwarder("monitor-prometheus", "starci-monitor_prometheus:9090", { p: "Host(`prometheus.monitor.example.org`)" }, ["p"]),
        forwarder("monitor-grafana", "starci-monitor_grafana:3000", { g: "Host(`grafana.monitor.example.org`)" }),
    ],
    secrets: [],
    configs: [],
    networks: ["edge"],
    stats: {},
    vms: [
        { name: "control-vm", cpus: 4, memoryMib: 8192, bridges: ["virbr0"], cpuPercent: 10, rssMib: 4000 },
        { name: "test-1", cpus: 4, memoryMib: 8192, bridges: ["virbr0"], cpuPercent: 1, rssMib: 2000 },
        { name: "vm-2", cpus: 4, memoryMib: 8192, bridges: ["virbr-k1"], cpuPercent: 1, rssMib: 2000 },
    ],
    bridges: { virbr0: "192.168.122.1/24", "virbr-k1": "192.168.201.1/24", eno1: "203.0.113.10/24" },
    firewall: { readable: true, rules: [], unitEnabled: "enabled" },
    daemons: [],
    k3s: [
        {
            platform: "k3s",
            ingress: 404,
            reached: true,
            charts: [],
            workloads: [
                { namespace: "web", kind: "Deployment", name: "web-landing", ready: 1, wanted: 1 },
                { namespace: "web", kind: "Deployment", name: "web-admin", ready: 1, wanted: 1 },
                { namespace: "registry", kind: "StatefulSet", name: "zot", ready: 1, wanted: 1 },
            ],
        },
    ],
    paths: {},
    memory: { totalMib: 128_000, availableMib: 70_000 },
    ...overrides,
})

/** The observation with the firewall file equal to what the fixture renders. */
const matching = (overrides: Partial<Observed> = {}): Observed => {
    const base = observedBox(overrides)
    return { ...base, firewall: { ...base.firewall, rules: firewallRules(config(), base.bridges) } }
}

void test("the fixture parses: one platform per addon, each addon's kind read from its fields", () => {
    const parsed = config()
    assert.equal(parsed.host, "box-1")
    assert.equal(parsed.memoryFloor, "15g")
    const kinds = Object.fromEntries(parsed.addons.map((addon) => [addon.name, `${addon.kind}@${addon.on}`]))
    assert.deepEqual(kinds, {
        "apps-swarm": "stacks@swarm",
        monitor: "monitor@swarm",
        "monitor-agent": "monitor-agent@k3s",
        registry: "registry@swarm",
        build: "runner@docker-build",
        web: "apps@k3s",
        vms: "machines@vm",
    })
    const monitor = parsed.addons.find((addon) => addon.name === "monitor")
    assert.ok(monitor, "the fixture declares the monitor addon")
    assert.deepEqual(
        exposedHosts(monitor).map((entry) => `${entry.host}:${entry.auth}`),
        ["prometheus.monitor.example.org:basic", "grafana.monitor.example.org:app"],
    )
})

void test("every broken shape is refused with its typed code", () => {
    refusedWith(broken("  registry:\n    on: swarm\n", "  registry:\n"), "HOST_ADDON_PLATFORM_MISSING")
    refusedWith(broken("  registry:\n    on: swarm\n", "  registry:\n    on: [swarm, docker-build]\n"), "HOST_ADDON_PLATFORM_MULTIPLE")
    refusedWith(broken("  registry:\n    on: swarm\n", "  registry:\n    on: elsewhere\n"), "HOST_ADDON_PLATFORM_UNKNOWN")
    refusedWith(broken("  build:\n    on: docker-build\n", "  build:\n    on: swarm\n"), "HOST_ADDON_KIND_MISMATCH")
    refusedWith(broken("    on: k3s\n    apps:", "    on: swarm\n    apps:"), "HOST_ADDON_KIND_MISMATCH")
    refusedWith(broken("swarm: false, rootless: true", "swarm: true, rootless: true"), "HOST_SWARM_TWICE")
    refusedWith(broken("rootless: true", "rootless: false"), "HOST_DOCKER_SECOND_ROOTFUL")
    refusedWith(broken("domains: [registry.example.org]", "domains: [example.vn]"), "HOST_DOMAIN_TWICE")
    refusedWith(broken("domain: registry.example.vn, deprecated", "domain: example.vn, deprecated"), "HOST_DOMAIN_TWICE")
    refusedWith(broken("ssh: 2202", "ssh: 2201"), "HOST_SSH_PORT_TWICE")
    refusedWith(broken("domain: monitor.example.org", "domain: metrics.example.org"), "HOST_ADDON_DOMAIN_NAME")
    refusedWith(broken("    pushTo: registry\n", "    pushTo: nowhere\n"), "HOST_ADDON_REF_UNKNOWN")
    refusedWith(broken("    image: zot\n", "    image: zot\n    apps: [x]\n"), "HOST_ADDON_KIND_UNKNOWN")
    refusedWith(broken("    repos: [example/app]\n", "    repos: [example/app]\n    stack: nope\n"), "HOST_ADDON_KIND_MISMATCH")
    refusedWith(broken("publicIp: 203.0.113.10", "publicIp: not-an-ip"), "HOST_CONFIG_INVALID")
    refusedWith(fixtureText, "HOST_CONFIG_NAME_MISMATCH", "box-2.yaml")
    refusedWith("host: [", "HOST_CONFIG_UNREADABLE")
})

void test("the probe output parses into services, VMs, daemons, the cluster and the memory", () => {
    const out = [
        "@@login",
        "deploy",
        "@@memory",
        "128000 70000",
        "@@docker",
        "active 26.1.3",
        "@@stacks",
        "control-edge",
        "@@services",
        '"control-edge_gateway"\t{"com.docker.stack.namespace":"control-edge","traefik.http.routers.a.rule":"Host(`example.vn`)"}\t["TCP-LISTEN:8080,fork,reuseaddr","TCP:192.168.122.10:30080"]\t[{"Target":"abcdefabcdef123"}]\t"alpine/socat:1.8.0.1@sha256:x"\t{"NanoCPUs":500000000,"MemoryBytes":67108864}',
        "@@replicas",
        "control-edge_gateway\t1/1",
        "@@networks",
        "abcdefabcdef\tedge",
        "@@vms",
        "control-vm\t4\t8192\t52:54:00:c0:00:10 \t 12.5 4096000",
        "@@links",
        "fe:54:00:c0:00:10\tvirbr0",
        "@@bridges",
        "virbr0\t192.168.122.1/24",
        "@@firewall",
        "readable",
        "nat PREROUTING -d 203.0.113.10/32 -p tcp --dport 2201 -j DNAT --to-destination 192.168.122.123:22",
        "@@fwunit",
        "enabled",
        "@@daemon docker-build",
        "LoadState=loaded ActiveState=active MemoryMax=25769803776 CPUQuotaPerSecUSec=12s ",
        "socket",
        "reach 29.1.0",
        "cgroup 2 systemd",
        "nolimits",
        "ctr\tbuild-buildkit\tmoby/buildkit:x\trunning",
        "cap\t/build-buildkit\t10000000000\t21474836480",
        "@@k3s k3s",
        "ingress 404",
        "wl web Deployment web-landing 1 1 <none> <none>",
        "wl monitoring DaemonSet a-alloy <none> <none> 1 1",
        "@@paths",
        "no\t/srv/registry",
        "@@end",
    ].join("\n")
    const seen = readObserved(out)
    assert.equal(seen.swarm, "active")
    assert.deepEqual(seen.memory, { totalMib: 128_000, availableMib: 70_000 })
    const gateway = seen.services[0]
    assert.equal(gateway?.name, "control-edge_gateway")
    assert.equal(gateway.stack, "control-edge")
    assert.deepEqual(gateway.networks, ["edge"])
    assert.deepEqual(gateway.limits, { cpus: 0.5, memoryMib: 64 })
    assert.deepEqual(seen.vms[0], { name: "control-vm", cpus: 4, memoryMib: 8192, bridges: ["virbr0"], cpuPercent: 12.5, rssMib: 4000 })
    assert.deepEqual(seen.daemons[0]?.unit, { load: "loaded", active: "active", memoryMax: "25769803776", cpuQuota: "12s" })
    assert.deepEqual(seen.daemons[0].containers[0], { name: "build-buildkit", image: "moby/buildkit:x", state: "running", cpus: 10, memory: 20480 })
    assert.equal(seen.daemons[0].cgroup, "2")
    assert.equal(seen.daemons[0].cgroupDriver, "systemd")
    assert.equal(seen.daemons[0].perContainerLimits, false)
    assert.equal(seen.k3s[0]?.ingress, 404)
    assert.deepEqual(seen.k3s[0].workloads[1], { namespace: "monitoring", kind: "DaemonSet", name: "a-alloy", ready: 1, wanted: 1 })
    assert.equal(seen.firewall.readable, true)
    assert.equal(seen.paths["/srv/registry"], false)
})

void test("the plan: no change where the host matches, a move for the registry, creates for the build daemon, the runner and the agents", () => {
    const plan = planHost(config(), matching(), images, {})
    const actions = Object.fromEntries(plan.changes.map((change) => [change.subject.split(" (")[0] ?? "", change.action]))
    assert.deepEqual(actions, {
        "platform swarm": "none",
        "platform docker-build": "create",
        "platform k3s": "none",
        "platform vm": "none",
        "addon apps-swarm": "none",
        "addon monitor": "none",
        "addon monitor-agent": "create",
        "addon registry": "move",
        "addon build": "create",
        "addon web": "none",
        "addon vms": "none",
        "edge control-edge": "update",
    })
    const edge = plan.changes.find((change) => change.subject.startsWith("edge"))
    assert.ok(edge?.detail.some((line) => line.startsWith("registry.example.vn: served by 192.168.122.10:30080 today -> registry_zot:5000")))
    assert.ok(edge?.detail.includes("example.vn -> 192.168.122.10:30080 (web): ok"))
    assert.deepEqual(plan.undeclared, ["swarm stack other-team", "k3s k3s namespace registry (zot)"])
    assert.equal(plan.memory.reservedMib, 24 * 1024 + 2 * 1024)
    assert.match(describePlan(plan), /plan: 3 to add, 1 to change, 1 to move, 0 blocked, 7 unchanged/)
})

void test("an adopted stack that is missing or differs is blocked, never redeployed", () => {
    const seen = matching()
    const plan = planHost(config(), { ...seen, stacks: seen.stacks.filter((stack) => stack !== "shop-staging") }, images, {})
    const stacks = plan.changes.find((change) => change.subject.startsWith("addon apps-swarm"))
    assert.equal(stacks?.action, "blocked")
    assert.deepEqual(stacks.steps, [])
    const drifted = planHost(config(), { ...seen, services: seen.services.map((s) => (s.name === "starci-monitor_prometheus" ? { ...s, args: ["--storage.tsdb.retention.time=30d"] } : s)) }, images, {})
    const monitor = drifted.changes.find((change) => change.subject.startsWith("addon monitor "))
    assert.equal(monitor?.action, "blocked")
    assert.ok(monitor.detail.some((line) => line.includes("retention 30d, declared 15d")))
})

void test("the rules file renders SSH forwards, the Docker networks into each VM net and an isolated net's walls, in a fixed order", () => {
    assert.deepEqual(firewallRules(config(), observedBox().bridges), [
        "nat PREROUTING -d 203.0.113.10/32 -p tcp --dport 2201 -j DNAT --to-destination 192.168.122.123:22",
        "nat PREROUTING -d 203.0.113.10/32 -p tcp --dport 2202 -j DNAT --to-destination 192.168.201.10:22",
        "filter DOCKER-USER -i eno1 -d 192.168.122.0/24 -o virbr0 -p tcp --dport 22 -j ACCEPT",
        "filter DOCKER-USER -i eno1 -d 192.168.201.10/32 -o virbr-k1 -p tcp --dport 22 -j ACCEPT",
        "filter DOCKER-USER -s 10.0.0.0/8,172.16.0.0/12 -d 192.168.122.0/24 -o virbr0 -j ACCEPT",
        "filter DOCKER-USER -s 10.0.0.0/8,172.16.0.0/12 -d 192.168.201.0/24 -o virbr-k1 -j ACCEPT",
        "filter DOCKER-USER -p tcp -m multiport --dports 80,443 -m conntrack --ctstate DNAT --ctorigdst 203.0.113.10/32 -i virbr-k1 -j ACCEPT",
        "filter DOCKER-USER -i virbr-k1 -d 10.0.0.0/8,172.16.0.0/12,192.168.0.0/16 -m conntrack --ctstate NEW -j REJECT",
        "filter INPUT -i virbr-k1 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT",
        "filter INPUT -i virbr-k1 -p udp -m multiport --dports 53,67 -j ACCEPT",
        "filter INPUT -i virbr-k1 -p tcp -m multiport --dports 53,80,443 -j ACCEPT",
        "filter INPUT -i virbr-k1 -j REJECT",
    ])
    const plan = planHost(config(), observedBox(), images, {})
    const virt = plan.changes.find((change) => change.subject.startsWith("platform vm"))
    assert.equal(virt?.action, "update")
    assert.equal(virt.steps[0]?.root, true)
})

void test("the edge renders one forwarder per route with its routers, guarded routes read their htpasswd from the deploy's environment", () => {
    const parsed = config()
    const routes = desiredRoutes(parsed)
    const stack = parse(renderEdge(parsed, routes, images.socat)) as { services: Record<string, { command: string[]; deploy: { labels: Record<string, string> } }> }
    assert.deepEqual(Object.keys(stack.services).sort((a, b) => a.localeCompare(b)), ["gateway", "monitor-grafana", "monitor-prometheus", "registry", "t1", "t2"])
    assert.match(JSON.stringify(stack.services.registry?.deploy.labels), /Host\(`registry\.example\.org`\).*Host\(`registry\.example\.vn`\)|registry-example-vn/)
    assert.deepEqual(stack.services.registry?.command, ["TCP-LISTEN:8080,fork,reuseaddr", "TCP:registry_zot:5000"])
    const prometheus = stack.services["monitor-prometheus"]?.deploy.labels ?? {}
    assert.equal(prometheus["traefik.http.middlewares.monitor-auth.basicauth.users"], "${EDGE_AUTH_MONITOR}")
    assert.equal(prometheus["traefik.http.routers.monitor-prometheus-prometheus-monitor-example-org.middlewares"], "monitor-auth")
    assert.equal(stack.services["monitor-grafana"]?.deploy.labels["traefik.http.routers.monitor-grafana-grafana-monitor-example-org.middlewares"], undefined)
    const t1 = stack.services.t1?.deploy.labels ?? {}
    assert.equal(t1["traefik.http.routers.t1-t1-example-vn.rule"], "Host(`app.t1.example.vn`) || Host(`api.t1.example.vn`)")
    // A rendered regexp is read back by the plan as serving the wildcard.
    const served = observedRoutes([forwarder("t1", "192.168.122.123:80", { x: t1["traefik.http.routers.t1-any-t1-example-vn.rule"] ?? "" })], "control-edge")
    assert.equal(servedTarget("*.t1.example.vn", served), "192.168.122.123:80")
})

void test("the edge asks for one wildcard record when several names of one zone do not resolve", () => {
    const parsed = config()
    const edge = planEdge({ config: parsed, observed: matching(), images, dns: { "prometheus.monitor.example.org": [], "grafana.monitor.example.org": ["198.51.100.1"], "example.vn": ["203.0.113.10"] } })
    assert.ok(edge.detail.some((line) => line === "DNS: prometheus.monitor.example.org, grafana.monitor.example.org do not resolve to 203.0.113.10: the owner adds one record *.monitor.example.org A 203.0.113.10"))
})

void test("secrets never appear in a step: accounts and auth are made on the host, the runner token is passed by name", () => {
    const plan = planHost(config(), matching(), images, {})
    const steps = applySteps(plan)
    const runner = steps.find((step) => step.id.startsWith("addon.build.build-runner"))
    assert.deepEqual(runner?.inputs, [{ env: "RUNNER_TOKEN", from: { kind: "gh-runner-token", repo: "example/app" } }])
    assert.match(runner.script, /-e RUNNER_TOKEN /)
    assert.doesNotMatch(runner.script, /RUNNER_TOKEN=/)
    const accounts = steps.find((step) => step.id === "addon.registry.accounts")
    assert.equal(accounts?.root, true)
    assert.match(accounts.script, /openssl rand -base64 33/)
    assert.match(accounts.script, /-niB .ci. < /)
    const parsed = config()
    const registry = parsed.addons.find((addon) => addon.name === "registry")
    assert.ok(registry !== undefined)
    const zot = JSON.parse(zotConfig(registry)) as { http: { accessControl: { repositories: Record<string, { policies: { users: string[]; actions: string[] }[] }> } } }
    const everywhere = [
        { users: ["ci"], actions: ["read", "create", "update", "delete"] },
        { users: ["deploy"], actions: ["read"] },
    ]
    assert.deepEqual(zot.http.accessControl.repositories["**"]?.policies, everywhere)
    assert.deepEqual(zot.http.accessControl.repositories["shop/**"]?.policies, [...everywhere, { users: ["shop-push"], actions: ["read", "create", "update", "delete"] }, { users: ["shop-pull"], actions: ["read"] }])
    assert.match(accounts.script, /-niB 'shop-pull' < /)
    const stack = registryStack(registry, { config: parsed, observed: matching(), images })
    assert.match(stack.file, /name: \$\{HTPASSWD_SECRET\}/)
    assert.match(stack.file, new RegExp(`starci.host-config.render: ${stack.render}`))
})

void test("the build daemon is rootless, capped and never a swarm; the runner builds through BuildKit with no daemon socket", () => {
    const parsed = config()
    const platform = parsed.platforms["docker-build"]
    assert.equal(platform?.kind, "docker")
    const unit = daemonUnitFile("docker-build", platform)
    assert.match(unit, /^User=docker-build$/m)
    assert.match(unit, /^ExecStart=\/usr\/bin\/dockerd-rootless\.sh --host unix:\/\/\/run\/docker-build\/docker\.sock --data-root \/srv\/docker-build /m)
    assert.match(unit, /^CPUQuota=1200%$/m)
    assert.match(unit, /^MemoryMax=25769803776$/m)
    const steps = applySteps(planHost(parsed, matching(), images, {}))
    for (const step of steps.filter((s) => s.id.startsWith("addon.build."))) {
        assert.match(step.script, /^export DOCKER_HOST=unix:\/\/\/run\/docker-build\.sock$/m)
        // only BuildKit is privileged, and only inside the rootless build daemon; a runner never is and never holds a daemon socket
        assert.doesNotMatch(step.script, step.id === "addon.build.buildkit" ? /docker\.sock:/ : /docker\.sock:|--privileged/)
    }
})

void test("the k3s agents ship with basic auth read from a mounted file, as DaemonSets", () => {
    const parsed = config()
    const agent = parsed.addons.find((addon) => addon.name === "monitor-agent")
    assert.ok(agent !== undefined)
    const alloy = alloyConfig({ host: "box-1/k3s", metrics: "https://prometheus.monitor.example.org/api/v1/write", logs: "https://loki.monitor.example.org/loki/api/v1/push", user: "monitor", k3s: true, cadvisor: false })
    assert.match(alloy, /password_file = "\/etc\/ship\/password"/)
    assert.match(alloy, /loki\.source\.file "pods"/)
    const docs = agentManifests(agent, "monitoring", images, alloy).split("---\n").map((doc) => parse(doc) as { kind: string; metadata: { name: string } })
    assert.deepEqual(docs.map((doc) => `${doc.kind}/${doc.metadata.name}`), ["Namespace/monitoring", "DaemonSet/monitor-agent-node-exporter", "ServiceAccount/monitor-agent-alloy", "ClusterRole/monitor-agent-alloy-pods", "ClusterRoleBinding/monitor-agent-alloy-pods", "ConfigMap/monitor-agent-alloy", "DaemonSet/monitor-agent-alloy"])
})

void test("apply runs nothing without --confirm and refuses under the memory floor", async () => {
    const parsed = config()
    const plan = planHost(parsed, matching(), images, {})
    assert.deepEqual(await applyPlan(parsed, plan, ".", false, () => undefined), [])
    const tight = planHost(parsed, matching({ memory: { totalMib: 64_000, availableMib: 30_000 } }), images, {})
    assert.equal(tight.memory.afterMib, 30_000 - 26 * 1024)
    await assert.rejects(applyPlan(parsed, tight, ".", true, () => undefined), (error: unknown) => error instanceof Error && "code" in error && error.code === "HOST_MEMORY_FLOOR")
})

void test("status: per platform, addon and component, with use against limits; a component down turns it red", () => {
    const parsed = config()
    const seen = matching({ stats: { "starci-monitor_prometheus": { cpuPercent: 3, memoryMib: 120 } } })
    const status = statusFrom(parsed, seen, images, [{ domain: "example.vn", probe: "example.vn", owner: "web", status: 200, error: null }])
    const monitor = status.health.find((entry) => entry.subject === "addon monitor")
    assert.equal(monitor?.parts?.length, 3)
    assert.deepEqual(monitor.parts.find((part) => part.subject === "prometheus")?.usage, { cpuPercent: 3, memoryMib: 120 })
    assert.equal(status.red, true, "the registry and the agents are not up")
    assert.deepEqual(undeclaredOf(parsed, seen), ["swarm stack other-team", "k3s k3s namespace registry (zot)"])
})

void test("an exposed ingest gateway is routed open at the edge to its stack's port 8080: it checks every push's token itself", () => {
    const text = broken("      grafana:      { image: grafana/grafana:13.3.0, expose: true }\n", "      grafana:      { image: grafana/grafana:13.3.0, expose: true }\n      ingest:       { expose: true }\n")
    const parsed = parseHostConfig(text, fixturePath)
    const monitor = parsed.addons.find((addon) => addon.name === "monitor")
    assert.ok(monitor !== undefined)
    assert.ok(exposedHosts(monitor).some((entry) => entry.host === "ingest.monitor.example.org" && entry.auth === "public" && entry.port === 8080))
    const route = desiredRoutes(parsed).find((entry) => entry.domains.includes("ingest.monitor.example.org"))
    assert.equal(route?.target, "starci-monitor_ingest:8080")
    assert.equal(route.basicAuth, undefined, "a basic-auth in front would refuse the installs' Bearer tokens")
    assert.equal(route.forwardAuth, undefined)
})

void test("on a daemon without per-container limits (rootless, cgroup v1) the steps pass no --cpus/--memory and compare only the image; the plan says the daemon cap holds them", () => {
    const parsed = config()
    const steps = applySteps(planHost(parsed, matching(), images, {})).filter((step) => step.id.startsWith("addon.build."))
    assert.ok(steps.length >= 2)
    for (const step of steps) {
        // the limit flags only ever come from the run-time probe, never as literals
        assert.doesNotMatch(step.script.replace(/caps="--cpus \d+ --memory \d+m"/, ""), /--cpus|--memory/)
        assert.match(step.script, /\$caps/)
        assert.match(step.script, /docker info --format '\{\{\.CgroupVersion\}\}'/)
        assert.match(step.script, /if \[ "\$cg" != 2 \]; then limited=0/)
        assert.match(step.script, /per-container limits skipped: .*the daemon-level cap holds them/)
        // limited: image + caps compared; not limited: image only
        assert.match(step.script, /else caps=""; want='[^ ']+'; fmt='\{\{\.Config\.Image\}\}'; fi/)
        assert.match(step.script, /if \[ "\$limited" = 1 \]; then caps="--cpus \d+ --memory \d+m"; want=.*NanoCpus/)
    }
    const buildkitRender = /starci\.host-config\.render=([0-9a-f]{12})/.exec(steps.find((step) => step.id === "addon.build.buildkit")?.script ?? "")?.[1] ?? ""
    const daemon = { platform: "docker-build", unit: { load: "loaded", active: "active", memoryMax: "25769803776", cpuQuota: "12s" }, socket: true, reachable: true, cgroup: "1", cgroupDriver: "cgroupfs", perContainerLimits: false, stats: {}, containers: [
        { name: "build-buildkit", image: images.buildkit, state: "running", cpus: 0, memory: 0, render: buildkitRender },
        { name: "build-runner-example-app-1", image: images.runner, state: "running", cpus: 0, memory: 0 },
    ] }
    const quiet = planHost(parsed, matching({ daemons: [daemon] }), images, {}).changes.find((change) => change.subject.startsWith("addon build"))
    assert.equal(quiet?.action, "none", JSON.stringify(quiet?.detail))
    assert.ok(quiet.detail.some((line) => /cannot set per-container.*daemon-level cap holds them/.test(line)))
    // on cgroup v2 the same zeros are drift
    const loud = planHost(parsed, matching({ daemons: [{ ...daemon, cgroup: "2", perContainerLimits: true }] }), images, {}).changes.find((change) => change.subject.startsWith("addon build"))
    assert.equal(loud?.action, "update")
})

void test("the rootless daemon uses the cgroupfs driver (no user session to hold container cgroups) and a systemd-driver daemon is drift", () => {
    const parsed = config()
    assert.match(daemonUnitFile("docker-build", parsed.platforms["docker-build"] as DockerPlatform), /^ExecStart=.* --exec-opt native.cgroupdriver=cgroupfs$/m)
    const daemon = { platform: "docker-build", unit: { load: "loaded", active: "active", memoryMax: "25769803776", cpuQuota: "12s" }, socket: true, reachable: true, cgroup: "2", cgroupDriver: "systemd", perContainerLimits: false, stats: {}, containers: [] }
    const platform = planHost(parsed, matching({ daemons: [daemon] }), images, {}).changes.find((change) => change.subject.startsWith("platform docker-build"))
    assert.equal(platform?.action, "update")
    assert.ok(platform.detail.includes("cgroup driver systemd -> cgroupfs"))
    const fixed = planHost(parsed, matching({ daemons: [{ ...daemon, cgroupDriver: "cgroupfs" }] }), images, {}).changes.find((change) => change.subject.startsWith("platform docker-build"))
    assert.equal(fixed?.action, "none")
})

void test("a root step takes its inputs inside the stdin sudo's bash reads: never an argv, never outside the sudo heredoc", () => {
    const steps = applySteps(planHost(config(), matching(), images, {}))
    const runner = steps.find((step) => step.id.startsWith("addon.build.build-runner"))
    assert.ok(runner !== undefined && runner.root && (runner.inputs?.length ?? 0) > 0)
    const token = "tok'en;$(touch /tmp/pwned) `x`"
    const text = stepScript(runner, { RUNNER_TOKEN: token })
    const [head = "", ...rest] = text.split("\n")
    assert.equal(head, "exec sudo -n bash -s <<'STARCI_ROOT'")
    assert.ok(!head.includes(token) && !head.includes("tok"))
    // the export is the first line sudo's bash reads, before the step's own script, and the heredoc closes after it
    assert.equal(rest[0], `export RUNNER_TOKEN='tok'\\''en;$(touch /tmp/pwned) \`x\`'`)
    assert.equal(rest[1], runner.script.split("\n")[0])
    assert.equal(rest.at(-1), "STARCI_ROOT")
    // a step without inputs is unchanged, and a non-root step is sent as is (runOnHost exports for it)
    const plain = steps.find((step) => step.root && (step.inputs?.length ?? 0) === 0)
    assert.ok(plain !== undefined)
    assert.equal(stepScript(plain, {}), `exec sudo -n bash -s <<'STARCI_ROOT'\n${plain.script}\nSTARCI_ROOT`)
    assert.equal(stepScript({ ...runner, root: false }, { RUNNER_TOKEN: token }), runner.script)
})

void test("BuildKit runs as the plain image --privileged inside the rootless build daemon and is replaced when its flags or image differ", () => {
    const parsed = config()
    const step = applySteps(planHost(parsed, matching(), images, {})).find((entry) => entry.id === "addon.build.buildkit")
    assert.ok(step !== undefined)
    // the rootless variant's nested user namespace (newuidmap) and its sandbox flag are gone; it is privileged only inside the rootless daemon
    assert.match(step.script, /docker run -d --label starci\.host-config\.render=[0-9a-f]{12} --name 'build-buildkit' .* --privileged -v 'build-buildkit-run':\/run\/buildkit -v 'build-buildkit-cache':\/var\/lib\/buildkit /)
    assert.match(step.script, /--addr unix:\/\/\/run\/buildkit\/buildkitd\.sock --oci-worker-gc /)
    assert.doesNotMatch(step.script, /oci-worker-no-process-sandbox|\/run\/user\/1000|seccomp=unconfined/)
    // the label of the run flags is part of the container's identity: the script recreates it when the label differs
    assert.match(step.script, /fmt="\$fmt "'\{\{index \.Config\.Labels "starci\.host-config\.render"\}\}'/)
    // the plan sees the same: a running container with another render (or none) is an update, its own render is quiet
    const render = /starci\.host-config\.render=([0-9a-f]{12})/.exec(step.script)?.[1] ?? ""
    const daemon = { platform: "docker-build", unit: { load: "loaded", active: "active", memoryMax: "25769803776", cpuQuota: "12s" }, socket: true, reachable: true, cgroup: "2", cgroupDriver: "cgroupfs", perContainerLimits: false, stats: {}, containers: [
        { name: "build-buildkit", image: images.buildkit, state: "running", cpus: 0, memory: 0, render },
        { name: "build-runner-example-app-1", image: images.runner, state: "running", cpus: 0, memory: 0 },
    ] as { name: string; image: string; state: string; cpus: number; memory: number; render?: string }[] }
    const find = (d: typeof daemon) => planHost(parsed, matching({ daemons: [d] }), images, {}).changes.find((change) => change.subject.startsWith("addon build"))
    assert.equal(find(daemon)?.action, "none")
    const stale = find({ ...daemon, containers: daemon.containers.map((container) => (container.name === "build-buildkit" ? { ...container, render: "000000000000" } : container)) })
    assert.equal(stale?.action, "update")
    assert.ok(stale.detail.some((line) => line.includes("run flags differ")))
})

void test("two k3s addons on one platform and one edgeService keep every domain of both routed; a shared name with another target is blocked", () => {
    const staging = ["  web-staging:", "    on: k3s", "    apps: [landing, admin]", "    namespace: web-staging", "    release: web-staging", "    edgeService: gateway", "    domains: [staging.example.vn, admin.staging.example.vn]", ""].join("\n")
    const text = fixtureText.replace("  vms:\n    on: vm", `${staging}  vms:\n    on: vm`)
    assert.notEqual(text, fixtureText)
    const parsed = parseHostConfig(text, fixturePath)
    const stack = parse(renderEdge(parsed, desiredRoutes(parsed), images.socat)) as { services: Record<string, { command: string[]; deploy: { labels: Record<string, string> } }> }
    const rules = Object.entries(stack.services.gateway?.deploy.labels ?? {}).filter(([key]) => key.endsWith(".rule")).map(([, rule]) => rule)
    for (const domain of ["example.vn", "admin.example.vn", "staging.example.vn", "admin.staging.example.vn"]) assert.ok(rules.includes(`Host(\`${domain}\`)`), `${domain} is routed`)
    assert.deepEqual(stack.services.gateway?.command, ["TCP-LISTEN:8080,fork,reuseaddr", "TCP:192.168.122.10:30080"])
    // the same name on a different target cannot be one forwarder: the plan says so instead of dropping a route
    const clash = [
        { service: "gateway", target: "a:1", owner: "x", domains: ["a.example.vn"], names: [] },
        { service: "gateway", target: "b:2", owner: "y", domains: ["b.example.vn"], names: [] },
    ]
    assert.equal(serviceConflicts(clash).length, 1)
})
