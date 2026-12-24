// `starci vps up` without a server: for one declared machine it plans what the separate commands did together (the swarm first, then the machine's
// role services through their deployers), in the same order. The expected lists below are what those commands planned.
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { judgeAll } from "../../core/host/machine.js"
import { loadHost } from "../../core/services/host.js"
import { machineScope, planUp, readObserved, runUpPlan } from "../../core/services/host-machine.js"
import { swarmInitPlan } from "../../core/infra/plan.js"
import { inventoryDir, loadVpsPolicy, parseServer } from "../../core/infra/policy.js"
import type { MachinesRead } from "../../core/services/machines.js"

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

void test("the commands of before planned, together: the swarm, then the machine's missing role services in catalog order, each through its deployer once", async () => {
    const scope = machineScope("box-1", infraDir, read)
    const policy = loadVpsPolicy(infraDir)
    const server = parseServer(policy, { schema: "starci/vps-server", id: "box-1", host: "box-1.invalid", sshPort: 22, os: "ubuntu", provider: "test", panel: { kind: "none", url: null }, swarm: { role: "manager" }, projects: [] }, "box-1.yaml", inventoryDir(policy))
    const services = await judgeAll(scope, readObserved("swarm=inactive"), loadHost(infraDir), process.cwd())
    const swarm = swarmInitPlan(policy, server)
    const plan = planUp(scope, services)
    assert.deepEqual([`engine ${swarm.verb}`, ...plan.map((step) => `${step.action} ${step.id}`)], EXPECTED_STEPS)
    const deploys: string[] = []
    await runUpPlan(
        scope,
        plan,
        {
            deploy: (_step, placement) => Promise.resolve((deploys.push(placement.via), { ok: true, detail: "" })),
            awaitHealthy: () => Promise.resolve({ ok: true, evidence: "" }),
            rollback: () => Promise.resolve(""),
            progress: () => undefined,
        },
        { rollback: true },
    )
    assert.deepEqual(deploys, EXPECTED_DEPLOYS)
})
