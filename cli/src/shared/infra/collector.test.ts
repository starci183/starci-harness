// The host collector of the monitoring (contexts/machine/monitoring/collector.yaml) rendered without a server: a compose project, never a
// Swarm stack; only the socket proxy holds the Docker socket; it publishes no port; everything leaves through the one door with the host's
// token, which reaches the server on the step's stdin only. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { collectorDesiredFiles, collectorUpPlan, loadCollector, renderCollector } from "./collector.js"
import { loadVpsPolicy, parseServer } from "./policy.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const policy = loadVpsPolicy(infraDir)
const example = parse(readFileSync(join(infraDir, "..", ".config.example", "vps", "server.example.yaml"), "utf8")) as Record<string, unknown>
const serverOf = (monitor?: Record<string, string>): ReturnType<typeof parseServer> => parseServer(policy, { ...example, ...(monitor === undefined ? {} : { monitor }) }, join(infraDir, "vps", "example.yaml"), join(infraDir, "vps"))
const service = loadCollector(infraDir)

interface Service { image: string; volumes?: string[]; ports?: unknown[]; mem_limit: string }

void test("the collector is one compose project: four capped services, no port, the socket in the proxy alone", () => {
    const rendered = renderCollector(policy, serverOf(), service, infraDir)
    const compose = parse(rendered.compose) as { name: string; services: Record<string, Service>; networks: Record<string, { external?: boolean; name?: string }> }
    assert.equal(compose.name, "collector")
    assert.deepEqual(Object.keys(compose.services), ["socket-proxy", "node-exporter", "cadvisor", "alloy"])
    for (const [name, one] of Object.entries(compose.services)) {
        assert.match(one.image, /@sha256:[0-9a-f]{64}$/u, `${name} is pinned`)
        assert.equal(one.ports, undefined, `${name} publishes no port`)
        assert.equal((one.volumes ?? []).some((volume) => volume.includes("docker.sock")), name === "socket-proxy", `${name} and the socket`)
    }
    assert.equal(compose.services["socket-proxy"]?.mem_limit, "64M")
    assert.deepEqual(compose.networks.monitor, { external: true, name: "starci-monitor" })
    for (const text of [rendered.compose, rendered.config]) assert.doesNotMatch(text, /\{\{[A-Za-z0-9._-]+\}\}|starci-monitor_/u, "no unfilled token and no service of a Swarm stack")
})

void test("it pushes to the door's public name with the host's token, and a server may name another door and edge", () => {
    const own = renderCollector(policy, serverOf(), service, infraDir)
    assert.match(own.config, /url\s+= "https:\/\/ingest\.monitor\.starci\.org\/api\/v1\/write"/u)
    assert.match(own.config, /url\s+= "https:\/\/ingest\.monitor\.starci\.org\/loki\/api\/v1\/push"/u)
    assert.match(own.config, /bearer_token_file = "\/run\/secrets\/push-token"/u)
    const named = renderCollector(policy, serverOf({ door: "ingest.example.com", edge: "edge-traefik" }), service, infraDir)
    assert.match(named.config, /https:\/\/ingest\.example\.com\/api\/v1\/write/u)
    assert.match(named.config, /names = \["edge-traefik"\]/u)
})

void test("the plan writes the files, takes the token on stdin and never holds it", () => {
    const rendered = renderCollector(policy, serverOf(), service, infraDir)
    const plan = collectorUpPlan(service, rendered, policy.swarm.network, "sv-example")
    assert.deepEqual(plan.steps.map((step) => step.id), ["collector-networks", "collector"])
    assert.deepEqual(plan.steps[1]?.secrets, ["MONITOR_PUSH_TOKEN"])
    assert.match(plan.steps[1].script, /docker compose -p 'collector' -f '\/opt\/starci\/services\/collector\/compose\.yaml' up -d/u)
    assert.doesNotMatch(plan.steps.map((step) => step.script).join("\n"), /docker stack deploy/u)
    assert.deepEqual(collectorDesiredFiles(service, rendered).map((file) => file.label), ["collector/compose.yaml", "collector/config.alloy"])
})

void test("every log line passes the known-fields filter before it leaves", () => {
    const config = readFileSync(join(infraDir, "vps", "services", "collector", "config.alloy"), "utf8")
    const sources = config.match(/^loki\.source\.[a-z]+ "[^"]+" \{[\s\S]*?^\}/gm) ?? []
    assert.equal(sources.length, 2)
    for (const source of sources) assert.match(source, /forward_to\s+= \[loki\.process\.fields\.receiver\]/)
    for (const marker of ["Failing row contains", "detail|hint|context|query|statement", 'list "time" "level" "event"', 'drop_counter_reason = "pii"'])
        assert.ok(config.includes(marker), marker)
})
