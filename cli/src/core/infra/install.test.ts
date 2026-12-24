import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { loadHostRoles } from "../services/host-roles.js"
import type { Machine } from "../services/machines.js"
import { loadBuildkit } from "./buildkit.js"
import { componentCommands, componentOf, readScanFacts, scanScript } from "./install.js"
import { loadVpsPolicy } from "./policy.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const catalog = loadHostRoles(infraDir)
const policy = loadVpsPolicy(infraDir)
void test("the scan reads into facts; a key it did not print is unknown", () => {
    const facts = readScanFacts(
        [
            "clean.panels=directadmin",
            "clean.listeners=203.0.113.10:443,203.0.113.10:80",
            "os=almalinux",
            "firewall=csf",
            "firewall.active=yes",
            "firewall.ports=22,80,443,9999,35000:35999",
            "csf.docker=0",
            "docker.version=26.1.3",
            "swarm.state=active",
            "k3s=absent",
            "cgroup=v2",
            "edge.binds=203.0.113.11",
            "build.keys=acme/shop",
        ].join("\n"),
    )
    assert.deepEqual([...facts.panels], ["directadmin"])
    assert.deepEqual([...facts.webListeners], ["203.0.113.10:443", "203.0.113.10:80"])
    assert.deepEqual([...facts.firewallPorts], ["22", "80", "443", "9999", "35000:35999"])
    assert.deepEqual([...facts.edgeBinds], ["203.0.113.11"])
    assert.deepEqual([...facts.buildKeys], ["acme/shop"])
    assert.equal(readScanFacts("os=almalinux").docker, "unknown")
    const script = scanScript(policy, loadBuildkit(infraDir))
    for (const key of ["clean.panels=", "os=", "firewall.ports=", "csf.docker=", "docker.version=", "swarm.state=", "edge.binds=", "build.keys=", "cgroup=", "k3s="]) assert.ok(script.includes(key), key)
    assert.doesNotMatch(script, /csf -r|systemctl (restart|stop)|docker (rm|stop|swarm)/, "the scan changes nothing")
})

void test("vps install <component> maps each component onto the verbs that deploy it", () => {
    const line = (commands: ReturnType<typeof componentCommands>): string[] => commands.map((command) => `${command.argv.join(" ")}${command.local ? " (local)" : ""}`)
    const none = { repos: [], labels: [] }
    const box: Machine = { roles: ["monitor"], services: {}, settings: {}, adopted: {} }
    assert.deepEqual(line(componentCommands(catalog, "docker", "box-1", box, none)), ["vps bootstrap box-1"])
    assert.throws(() => componentCommands(catalog, "k3s", "box-1", box, none), /declared, not built/)
    assert.deepEqual(line(componentCommands(catalog, "edge", "box-1", box, { ...none, ip: "203.0.113.11" })), ["vps edge up box-1", "vps edge address box-1 203.0.113.11"])
    assert.throws(() => componentCommands(catalog, "edge", "box-1", box, { ...none, ip: "not-an-ip" }), /no IP/)
    assert.deepEqual(line(componentCommands(catalog, "monitor", "box-1", box, none)), ["vps monitor up box-1"])
    assert.deepEqual(line(componentCommands(catalog, "buildkit", "box-1", box, { ...none, repos: ["acme/shop"] })), ["vps set box-1 --roles +starci.buildkit (local)", "host up --host box-1", "vps build-key add box-1 --repo acme/shop"])
    assert.deepEqual(line(componentCommands(catalog, "runners", "box-1", box, { repos: ["acme/shop"], count: "3", labels: ["shop-build"] })), [
        "vps set box-1 --roles +ci.gh-runners --setting ci.gh-runners.repos=acme/shop --setting ci.gh-runners.count=3 --setting ci.gh-runners.labels=shop-build (local)",
        "host up --host box-1",
    ])
    // Already on with the same settings: only host up, which deploys what is missing.
    const running: Machine = { roles: ["ci"], services: {}, settings: { "ci.gh-runners": { repos: ["acme/shop"], count: 3, labels: ["shop-build"] } }, adopted: {} }
    assert.deepEqual(line(componentCommands(catalog, "runners", "box-1", running, { repos: ["acme/shop"], count: "3", labels: ["shop-build"] })), ["host up --host box-1"])
    assert.throws(() => componentCommands(catalog, "runners", "box-1", box, none), /needs --repo/)
    assert.throws(() => componentCommands(catalog, "buildkit", "box-1", undefined, none), /no machine of this host/)
    assert.throws(() => componentOf("box-1"), /VPS_COMPONENT_UNKNOWN|vps install takes/)
})
