// The install file and the scan without a server: the install files validate against the schema and the role catalog, the file projects
// onto the machine's config.yaml entry, and the scan's output reads into facts. No decision is made here: the skill /install-vps decides.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { loadHostRoles } from "../host-roles.js"
import type { Machine } from "../machines.js"
import { loadBuildkit } from "./buildkit.js"
import { componentCommands, componentOf, installIds, loadInstallSpec, machineCommand, parseInstallSpec, readScanFacts, scanScript, wantedMachine } from "./install.js"
import { loadVpsPolicy } from "./policy.js"

const opsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "ops")
const catalog = loadHostRoles(opsDir)
const policy = loadVpsPolicy(opsDir)
const hk = loadInstallSpec(catalog, opsDir, "sv-hk-1")

void test("the sv-hk-1 install file validates and asks for its roles, services and runner settings", () => {
    assert.deepEqual(installIds(opsDir), ["sv-hk-1"])
    const wanted = wantedMachine(catalog, hk)
    assert.deepEqual([...wanted.roles], ["edge", "monitor", "starci", "ci"])
    assert.ok(wanted.services.includes("starci.buildkit"))
    assert.ok(!wanted.services.includes("starci.embed"))
    assert.ok(wanted.services.includes("ci.gh-runners") && wanted.services.includes("edge.traefik"))
    assert.deepEqual(wanted.settings["ci.gh-runners"], { repos: ["nivoos/nivoos"], count: 3, labels: ["nivo-build"] })
    const text = readFileSync(join(opsDir, "vps", "install", "sv-hk-1.yaml"), "utf8")
    assert.doesNotMatch(text, /\b\d{1,3}(?:\.\d{1,3}){3}\b/, "an install file holds no address")
})

void test("an install file is refused for an unknown service, a wrong setting, build keys without BuildKit or a login of another name", () => {
    const raw = parse(readFileSync(join(opsDir, "vps", "install", "sv-hk-1.yaml"), "utf8")) as Record<string, unknown>
    const file = "/x/ops/vps/install/sv-hk-1.yaml"
    assert.throws(() => parseInstallSpec(catalog, { ...raw, stacks: { starci: { nothing: true } } }, file), /no service/)
    assert.throws(() => parseInstallSpec(catalog, { ...raw, stacks: { ci: { "gh-runners": { count: "three", repos: ["a/b"] } } } }, file), /takes a number/)
    assert.throws(() => parseInstallSpec(catalog, { ...raw, stacks: { ci: { "gh-runners": { repos: [] } } }, buildKeys: [] }, file), /no repos/)
    assert.throws(() => parseInstallSpec(catalog, { ...raw, stacks: { monitor: { prometheus: true } } }, file), /buildKeys need/)
    assert.throws(() => parseInstallSpec(catalog, { ...raw, login: { inventory: "sv-hk-2" } }, file), /not its id/)
    assert.throws(() => parseInstallSpec(catalog, raw, "/x/ops/vps/install/other.yaml"), /named <id>.yaml/)
    assert.throws(() => parseInstallSpec(catalog, { ...raw, verify: ["http://nivo.vn"] }, file), /invalid/)
})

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
            "build.keys=nivoos/nivoos",
        ].join("\n"),
    )
    assert.deepEqual([...facts.panels], ["directadmin"])
    assert.deepEqual([...facts.webListeners], ["203.0.113.10:443", "203.0.113.10:80"])
    assert.deepEqual([...facts.firewallPorts], ["22", "80", "443", "9999", "35000:35999"])
    assert.deepEqual([...facts.edgeBinds], ["203.0.113.11"])
    assert.deepEqual([...facts.buildKeys], ["nivoos/nivoos"])
    assert.equal(readScanFacts("os=almalinux").docker, "unknown")
    const script = scanScript(policy, loadBuildkit(opsDir))
    for (const key of ["clean.panels=", "os=", "firewall.ports=", "csf.docker=", "docker.version=", "swarm.state=", "edge.binds=", "build.keys=", "cgroup=", "k3s="]) assert.ok(script.includes(key), key)
    assert.doesNotMatch(script, /csf -r|systemctl (restart|stop)|docker (rm|stop|swarm)/, "the scan changes nothing")
})

void test("the config.yaml entry: added when missing, left when equal, the roles and settings set when they differ", () => {
    const wanted = wantedMachine(catalog, hk)
    const add = machineCommand(catalog, "sv-hk-1", undefined, wanted)
    assert.equal(add?.slice(0, 3).join(" "), "vps add sv-hk-1")
    assert.ok(add.includes("--setting") && add.includes("ci.gh-runners.repos=nivoos/nivoos") && add.includes("ci.gh-runners.count=3") && add.includes("ci.gh-runners.labels=nivo-build"))
    // The entry before the file: monitor, ci and starci with BuildKit on and embed off, the runner settings; the edge role is what is missing.
    const before: Machine = { roles: ["monitor", "ci", "starci"], services: { "starci.embed": false, "starci.buildkit": true }, settings: { "ci.gh-runners": { repos: ["nivoos/nivoos"], labels: ["nivo-build"], count: 3 } }, adopted: {} }
    const set = machineCommand(catalog, "sv-hk-1", before, wanted)
    assert.deepEqual(set?.slice(0, 4), ["vps", "set", "sv-hk-1", "--roles"])
    assert.ok(!set.includes("--setting"))
    const done: Machine = { ...before, roles: ["edge", "monitor", "starci", "ci"] }
    assert.equal(machineCommand(catalog, "sv-hk-1", done, wanted), null)
    const more: Machine = { ...done, settings: { "ci.gh-runners": { repos: ["nivoos/nivoos"], labels: ["nivo-build"], count: 5 } } }
    assert.deepEqual(machineCommand(catalog, "sv-hk-1", more, wanted), ["vps", "set", "sv-hk-1", "--setting", "ci.gh-runners.count=3"])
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
    assert.deepEqual(line(componentCommands(catalog, "runners", "box-1", box, { repos: ["acme/shop"], count: "3", labels: ["nivo-build"] })), [
        "vps set box-1 --roles +ci.gh-runners --setting ci.gh-runners.repos=acme/shop --setting ci.gh-runners.count=3 --setting ci.gh-runners.labels=nivo-build (local)",
        "host up --host box-1",
    ])
    // Already on with the same settings: only host up, which deploys what is missing.
    const running: Machine = { roles: ["ci"], services: {}, settings: { "ci.gh-runners": { repos: ["acme/shop"], count: 3, labels: ["nivo-build"] } }, adopted: {} }
    assert.deepEqual(line(componentCommands(catalog, "runners", "box-1", running, { repos: ["acme/shop"], count: "3", labels: ["nivo-build"] })), ["host up --host box-1"])
    assert.throws(() => componentCommands(catalog, "runners", "box-1", box, none), /needs --repo/)
    assert.throws(() => componentCommands(catalog, "buildkit", "box-1", undefined, none), /no machine of this host/)
    assert.throws(() => componentOf("sv-hk-1"), /VPS_COMPONENT_UNKNOWN|vps install takes/)
})
