// `starci vps up` without a server: for one declared machine it plans what the separate server commands did together (the swarm first, then the
// machine's role services through their deployers), in the same order: the expected lists below are what those commands planned. Then what one
// named service plans, and which flag and which name it takes.
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { judgeAll } from "../../shared/services/machine.js"
import { serviceNames } from "../../shared/infra/services.js"
import { loadHost } from "../../shared/services/host.js"
import { machineScope, readObserved } from "../../shared/infra/host-machine.js"
import type { ServiceState } from "../../shared/infra/host-machine.js"
import { loadVpsPolicy } from "../../shared/infra/policy.js"
import type { MachinesRead } from "../../shared/config/machines.js"
import { sharedName } from "./down.js"
import { restartStep } from "./restart.js"
import { applyPlan, checkFlags, planMachine, targetOf } from "./up.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")

/** One declared machine with every remote role: nothing is read from this host's settings.yaml. */
const read: MachinesRead = {
    file: "settings.yaml",
    exists: true,
    doc: {
        schema: "starci/machines",
        machines: {
            "box-1": {
                roles: ["app-host", "starci", "monitor", "ci", "edge"],
                services: { "starci.buildkit": true, "monitor.bot": true },
                settings: { "ci.gh-runners": { repos: ["acme/shop"] } },
                adopted: {},
            },
        },
    },
} as unknown as MachinesRead

const EXPECTED_STEPS = [
    "engine swarm init",
    "deploy starci.embed",
    "deploy starci.buildkit",
    "deploy monitor.prometheus",
    "deploy monitor.grafana",
    "deploy monitor.loki",
    "deploy monitor.alertmanager",
    "deploy monitor.bot",
    "deploy monitor.exporters",
    "deploy monitor.portainer",
    "deploy ci.jenkins",
    "deploy ci.gh-runners",
    "deploy edge.traefik",
]

/** One deployer call per step, the monitoring stack once for its services. */
const EXPECTED_DEPLOYS = ["vps-service", "host-compose", "vps-monitor", "vps-ui", "vps-ci", "gh-runners", "vps-edge"]

const scope = machineScope("box-1", infraDir, read)

const judged = async (observed: string): Promise<{ readonly services: ServiceState[]; readonly leftovers: string[]; readonly swarm: string }> => {
    const seen = readObserved(observed)
    return { services: await judgeAll(scope, seen, loadHost(infraDir), process.cwd()), leftovers: [], swarm: seen.swarm }
}

const lines = (plan: readonly { readonly action: string; readonly id: string }[]): string[] => plan.map((step) => (step.id === "engine.swarm" ? "engine swarm init" : `${step.action} ${step.id}`))

/** Runs a plan on fakes and lists what was called, in order. */
const applied = async (plan: ReturnType<typeof planMachine>, swarmOk = true): Promise<string[]> => {
    const calls: string[] = []
    await applyPlan(
        scope,
        plan,
        {
            swarm: () => Promise.resolve((calls.push("swarm"), { ok: swarmOk, detail: "" })),
            deploy: (_step, placement) => Promise.resolve((calls.push(placement.via), { ok: true, detail: "" })),
            awaitHealthy: () => Promise.resolve({ ok: true, evidence: "" }),
            rollback: () => Promise.resolve(""),
            progress: () => undefined,
        },
        { rollback: true },
    )
    return calls
}

void test("vps up plans what the server commands planned together: the swarm, then the machine's missing role services in catalog order, each through its deployer once", async () => {
    const plan = planMachine(scope, await judged("swarm=inactive"))
    assert.deepEqual(lines(plan), EXPECTED_STEPS)
    assert.deepEqual(await applied(plan), ["swarm", ...EXPECTED_DEPLOYS])
})

void test("a swarm that does not come up stops the run: nothing is deployed", async () => {
    assert.deepEqual(await applied(planMachine(scope, await judged("swarm=inactive")), false), ["swarm"])
})

void test("an active swarm is not made again, and a running stack without a component is kept until that service is named", async () => {
    const running = await judged("swarm=active\nstack starci-monitor\nsvc starci-monitor_prometheus|1/1|prom/prometheus:x\nsvc starci-monitor_socket-proxy|1/1|x")
    const all = lines(planMachine(scope, running))
    assert.ok(!all.includes("engine swarm init"))
    assert.ok(all.includes("keep monitor.grafana"))
    assert.deepEqual(lines(planMachine(scope, running, { id: "monitor.grafana", force: undefined })), ["deploy monitor.grafana"])
    // As rendered and on its pins, a named service is kept, unless a flag only its deployer can act on was given.
    const pinned = { ...running, services: running.services.map((state) => ({ ...state, drift: [] })) }
    assert.deepEqual(lines(planMachine(scope, pinned, { id: "monitor.prometheus", force: undefined })), ["keep monitor.prometheus"])
    assert.deepEqual(lines(planMachine(scope, pinned, { id: "monitor.prometheus", force: "--app" })), ["update monitor.prometheus"])
})

void test("--service names a role service or a shared service; on local a server stack names this machine's swarm", () => {
    const { catalog } = scope
    const shared = serviceNames(loadVpsPolicy(infraDir), infraDir)
    assert.deepEqual(targetOf(catalog, shared, "remote", "embeddings"), { id: "starci.embed" })
    assert.deepEqual(targetOf(catalog, shared, "remote", "buildkit"), { id: "starci.buildkit" })
    assert.deepEqual(targetOf(catalog, shared, "local", "embeddings"), { stack: { kind: "service", name: "embeddings" } })
    assert.deepEqual(targetOf(catalog, shared, "local", "embed"), { id: "starci.embed" })
    assert.deepEqual(targetOf(catalog, shared, "local", "monitor.grafana"), { stack: { kind: "monitor" } })
    assert.deepEqual(targetOf(catalog, shared, "local", "jenkins"), { stack: { kind: "ci" } })
    assert.throws(() => targetOf(catalog, shared, "remote", "nothing"), { code: "HOST_SERVICE_UNKNOWN" })
})

void test("a flag of one deployer is refused when --service names another", () => {
    const flags = { service: undefined, "acknowledge-reindex": false, "key-from-host": undefined, app: [], ip: undefined }
    checkFlags(flags, undefined)
    checkFlags({ ...flags, ip: "203.0.113.11" }, "vps-edge")
    assert.throws(() => { checkFlags({ ...flags, "acknowledge-reindex": true }, undefined) }, /--acknowledge-reindex belongs to --service/)
    assert.throws(() => { checkFlags({ ...flags, "key-from-host": "EMBEDDINGS_API_KEY" }, "vps-monitor") }, /--key-from-host/)
    assert.throws(() => { checkFlags({ ...flags, app: ["shop"] }, "vps-ci") }, /--app/)
    assert.throws(() => { checkFlags({ ...flags, ip: "203.0.113.11" }, "vps-ui") }, /--ip/)
})

void test("vps down takes a shared service and no other stack; vps restart of a service that runs as rendered restarts its containers", () => {
    assert.equal(sharedName("embeddings"), "embeddings")
    assert.equal(sharedName("starci.embed"), "embeddings")
    assert.throws(() => sharedName("monitor.grafana"), { code: "VPS_DOWN_NOT_SHARED" })
    assert.deepEqual(restartStep("starci.buildkit", "buildkit"), { id: "starci.buildkit", action: "restart", detail: "runs as rendered: docker compose -p buildkit restart, then wait for its health", rollback: null })
})
