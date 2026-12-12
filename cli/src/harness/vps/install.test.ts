// `vps install` without a server: the install files validate against the schema and the role catalog, the probe output reads into facts,
// every case of the decision table decides as its row says (a fact no row knows stops), and the projection gives the commands in order.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { loadHostRoles } from "../host-roles.js"
import type { Machine } from "../machines.js"
import { loadBuildkit } from "./buildkit.js"
import { decideInstall, INSTALL_CONCERNS, installIds, installPlan, installProbeScript, loadInstallSpec, machineCommand, parseInstallSpec, readInstallFacts, wantedMachine } from "./install.js"
import type { InstallContext, InstallFacts, InstallSpec } from "./install.js"
import { loadVpsPolicy, resolvePins } from "./policy.js"

const opsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "ops")
const catalog = loadHostRoles(opsDir)
const policy = loadVpsPolicy(opsDir)
const pins = resolvePins(policy, opsDir)
const hk = loadInstallSpec(catalog, opsDir, "sv-hk-1")

// Documentation addresses (RFC 5737), never a real one.
const server = { id: "sv-hk-1", host: "203.0.113.10", os: "almalinux", sshPort: 9999, ingressMode: "edge", ingress: { mode: "edge", edgeAddress: "203.0.113.11" } } as unknown as InstallContext["server"]

/** The probe output of sv-hk-1 as it is today: DirectAdmin on the host's 80/443, CSF, Docker at its pin, Traefik on the second address. */
const hkProbe = (): string =>
    [
        "clean.panels=directadmin",
        "clean.listeners=203.0.113.10:443,203.0.113.10:80",
        "os=almalinux",
        "firewall=csf",
        "firewall.active=yes",
        "firewall.ports=20,21,25,53,80,110,143,443,465,587,993,995,2222,9999,35000:35999",
        "csf.docker=0",
        `docker.version=${pins.docker}`,
        "swarm.state=active",
        "k3s=absent",
        "cgroup=v2",
        "edge.binds=203.0.113.11",
        "build.keys=nivoos/nivoos",
    ].join("\n")

const contextOf = (facts: InstallFacts, spec: InstallSpec = hk, over: Partial<InstallContext> = {}): InstallContext => ({ spec, facts, server, policy, pins, wanted: wantedMachine(catalog, spec), ...over })
const withFacts = (changes: Readonly<Record<string, string>>): InstallFacts => {
    const lines = hkProbe().split("\n").map((line) => {
        const key = line.slice(0, line.indexOf("="))
        return changes[key] === undefined ? line : `${key}=${changes[key]}`
    })
    return readInstallFacts(lines.join("\n"))
}
const caseOf = (context: InstallContext, concern: string): string => decideInstall(context).find((finding) => finding.concern === concern)?.case ?? "missing"

/** A clean box: no panel, nothing on 80/443, no Docker, no firewall. */
const cleanBox = (): InstallFacts =>
    withFacts({ "clean.panels": "", "clean.listeners": "", os: "almalinux", firewall: "none", "firewall.active": "no", "firewall.ports": "", "csf.docker": "", "docker.version": "none", "swarm.state": "none", "edge.binds": "", "build.keys": "" })
const ownAll = (): InstallSpec => ({ ...hk, coexist: { sshd: "harden", firewall: "own", docker: "own", web: "own", fallback: "none" } })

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

void test("the probe reads into facts; a key it did not print is unknown", () => {
    const facts = readInstallFacts(hkProbe())
    assert.deepEqual([...facts.panels], ["directadmin"])
    assert.deepEqual([...facts.edgeBinds], ["203.0.113.11"])
    assert.equal(readInstallFacts("os=almalinux").docker, "unknown")
    const script = installProbeScript(policy, loadBuildkit(opsDir))
    for (const key of ["clean.panels=", "os=", "firewall.ports=", "csf.docker=", "docker.version=", "swarm.state=", "edge.binds=", "build.keys=", "cgroup=", "k3s="]) assert.ok(script.includes(key), key)
})

void test("sv-hk-1 as it is: DirectAdmin, CSF, Docker and Traefik on the second address are adopted or kept; the plan is host up only", () => {
    const context = contextOf(readInstallFacts(hkProbe()))
    const findings = decideInstall(context)
    assert.deepEqual(findings.filter((finding) => finding.decision === "stop"), [])
    assert.deepEqual(new Set(findings.map((finding) => finding.concern)), new Set(INSTALL_CONCERNS))
    assert.equal(caseOf(context, "panel"), "panel-kept")
    assert.equal(caseOf(context, "bootstrap"), "bootstrap-none")
    assert.equal(caseOf(context, "firewall"), "firewall-open")
    assert.equal(caseOf(context, "docker"), "docker-adopt-pinned")
    assert.equal(caseOf(context, "edge"), "edge-adopt")
    assert.equal(caseOf(context, "runners"), "runners-cgroup-v2")
    assert.equal(caseOf(context, "build-keys"), "build-keys-present")
    const plan = installPlan(context, findings, null)
    assert.deepEqual(plan.commands.map((command) => command.argv.join(" ")), ["host up --host sv-hk-1"])
})

void test("each stop row stops and the plan then runs nothing", () => {
    const stops: [Readonly<Record<string, string>>, string, string][] = [
        [{ os: "ubuntu" }, "os", "os-mismatch"],
        [{ os: "gentoo" }, "os", "unknown"],
        [{ "csf.docker": "1" }, "firewall", "csf-docker-chain"],
        [{ "swarm.state": "locked" }, "swarm", "unknown"],
        [{ "edge.binds": "" }, "edge", "edge-held-fallback"],
        [{ cgroup: "v1" }, "runners", "runners-cgroup-v1"],
    ]
    for (const [changes, concern, expected] of stops) {
        const context = contextOf(withFacts(changes))
        const finding = decideInstall(context).find((one) => one.concern === concern)
        assert.equal(finding?.decision, "stop", `${JSON.stringify(changes)} stops ${concern}`)
        if (expected !== "unknown") assert.equal(finding.case, expected)
        assert.deepEqual(installPlan(context, decideInstall(context), null).commands, [])
    }
    // A box with nothing else the file keeps sshd on: bootstrap would write the whole sshd drop-in.
    assert.equal(caseOf(contextOf(cleanBox()), "bootstrap"), "bootstrap-sshd-conflict")
    // secondary-ip with no second address in the inventory.
    const single = { ...server, ingress: { mode: "edge" } } as unknown as InstallContext["server"]
    assert.equal(caseOf(contextOf(withFacts({ "edge.binds": "" }), hk, { server: single }), "edge"), "edge-no-secondary")
    // The inventory's ingress must be edge for an edge stack.
    assert.equal(caseOf(contextOf(readInstallFacts(hkProbe()), hk, { server: { ...server, ingressMode: "tunnel" } }), "edge"), "edge-inventory-tunnel")
})

void test("a clean box the file owns: bootstrap, swarm init, host up, then the missing build key", () => {
    const context = contextOf(cleanBox(), ownAll())
    const findings = decideInstall(context)
    assert.deepEqual(findings.filter((finding) => finding.decision === "stop"), [])
    assert.equal(caseOf(context, "bootstrap"), "bootstrap-clean")
    assert.equal(caseOf(context, "edge"), "edge-own")
    assert.equal(caseOf(context, "docker"), "docker-bootstrap")
    const plan = installPlan(context, findings, ["vps", "add", "sv-hk-1", "--roles", "edge,monitor,starci,ci"])
    assert.deepEqual(
        plan.commands.map((command) => `${command.argv.join(" ")}${command.execute ? " --execute" : ""}`),
        ["vps add sv-hk-1 --roles edge,monitor,starci,ci", "vps bootstrap sv-hk-1 --execute", "vps swarm init sv-hk-1 --execute", "host up --host sv-hk-1 --execute", "vps build-key add sv-hk-1 --repo nivoos/nivoos --execute"],
    )
})

void test("beside a panel, bootstrap adapts: it adds a missing port to CSF and installs a missing Docker, keeping sshd's logins", () => {
    const ports = contextOf(withFacts({ "firewall.ports": "22,80,9999" }))
    assert.equal(caseOf(ports, "firewall"), "firewall-add-ports")
    assert.equal(caseOf(ports, "bootstrap"), "bootstrap-coexist")
    assert.deepEqual(installPlan(ports, decideInstall(ports), null).commands.map((command) => command.argv.join(" ")), ["vps bootstrap sv-hk-1", "host up --host sv-hk-1"])
    const noDocker = contextOf(withFacts({ "docker.version": "none", "swarm.state": "none", "edge.binds": "", "csf.docker": "0" }), hk, { server: { ...server, ingressMode: "tunnel" } })
    assert.equal(caseOf(noDocker, "docker"), "docker-bootstrap")
    assert.equal(caseOf(noDocker, "bootstrap"), "bootstrap-coexist")
    assert.equal(caseOf(noDocker, "swarm"), "swarm-init")
    assert.equal(caseOf(noDocker, "sshd"), "sshd-keep")
    // No firewall beside a panel: none is imposed.
    assert.equal(caseOf(contextOf(withFacts({ firewall: "none", "firewall.active": "no", "firewall.ports": "" })), "firewall"), "firewall-none-coexist")
})

void test("k3s on the box is kept beside the swarm", () => {
    assert.equal(caseOf(contextOf(withFacts({ k3s: "present" })), "k3s"), "k3s-coexist")
})

void test("the config.yaml entry: added when missing, left when equal, the roles and settings set when they differ", () => {
    const wanted = wantedMachine(catalog, hk)
    const add = machineCommand(catalog, "sv-hk-1", undefined, wanted)
    assert.equal(add?.slice(0, 3).join(" "), "vps add sv-hk-1")
    assert.ok(add.includes("--setting") && add.includes("ci.gh-runners.repos=nivoos/nivoos") && add.includes("ci.gh-runners.count=3") && add.includes("ci.gh-runners.labels=nivo-build"))
    // Today's entry: monitor, ci and starci with BuildKit on and embed off, the runner settings; the edge role is what is missing.
    const today: Machine = { roles: ["monitor", "ci", "starci"], services: { "starci.embed": false, "starci.buildkit": true }, settings: { "ci.gh-runners": { repos: ["nivoos/nivoos"], labels: ["nivo-build"], count: 3 } }, adopted: {} }
    const set = machineCommand(catalog, "sv-hk-1", today, wanted)
    assert.deepEqual(set?.slice(0, 4), ["vps", "set", "sv-hk-1", "--roles"])
    assert.ok(!set.includes("--setting"))
    const done: Machine = { ...today, roles: ["edge", "monitor", "starci", "ci"] }
    assert.equal(machineCommand(catalog, "sv-hk-1", done, wanted), null)
    const fewer: Machine = { ...done, settings: { "ci.gh-runners": { repos: ["nivoos/nivoos"], labels: ["nivo-build"], count: 5 } } }
    assert.deepEqual(machineCommand(catalog, "sv-hk-1", fewer, wanted), ["vps", "set", "sv-hk-1", "--setting", "ci.gh-runners.count=3"])
})
