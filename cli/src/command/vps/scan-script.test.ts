import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { loadBuildkit } from "../../shared/infra/buildkit.js"
import { readScanFacts, scanScript } from "./scan-script.js"
import { loadVpsPolicy } from "../../shared/infra/policy.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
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
