// The host roles without a machine or the network: infra/roles.yaml loads and holds no address, its pins are the deployers' own (the host
// stack's compose files, the VPS embeddings catalog, the monitoring components), the roles of a machine and their toggles give the right union,
// settings.yaml is written and read back under STARCI_LOCAL_ROOT only, the judgement of a server's Docker adopts and reports drift, the plan
// never redeploys what runs, the embed parity guard refuses mixed vectors, and an app's hostServices are judged by settings.yaml.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { registerMachine } from "../vps/machines.js"
import { captureGitSync } from "../../shared/git.js"
import { loadHost, valueAt } from "./host.js"
import { cosine, embedBody, endpointsOf, judgeParity, judgeRemote, machineScope, planUp, readHttp, readObserved, remoteEmbedScript, remoteLockScript, runUpPlan, vectorOf } from "./host-machine.js"
import type { Observed } from "./host-machine.js"
import { judgeNeeds, readHostNeeds, requireHostServices, serverOfRecipient, targetOf } from "./host-needs.js"
import { applyRoles, canonicalService, imageRepository, loadHostRoles, machineServices, placementImages, placementOf, roleService, serviceIds } from "./host-roles.js"
import type { HostRoles, Placement } from "./host-roles.js"
import { allMachines, checkPrivate, configDir, importedFields, machineSealedFile, machinesBaseOf, initSettings, readMachines, editSettings, writeMachine } from "./machines.js"
import type { MachinesRead } from "./machines.js"
import { loadServer, loadVpsPolicy } from "../infra/policy.js"
import { loadService } from "../infra/services.js"
import { loadMonitorComponents } from "../infra/monitor.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const catalog = loadHostRoles(infraDir)

const remote = (id: string): Placement => {
    const placement = placementOf(catalog, id, "remote")
    if (placement === undefined) throw new Error(`${id} has no remote placement`)
    return placement
}
const local = (id: string): Placement => {
    const placement = placementOf(catalog, id, "local")
    if (placement === undefined) throw new Error(`${id} has no local placement`)
    return placement
}

/** A temp state base for settings.yaml; STARCI_LOCAL_ROOT is restored after. */
const withState = (t: { after: (fn: () => void) => void }): string => {
    const saved = process.env.STARCI_LOCAL_ROOT
    const dir = mkdtempSync(join(tmpdir(), "starci-roles-"))
    process.env.STARCI_LOCAL_ROOT = dir
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(dir, { recursive: true, force: true })
    })
    return dir
}

void test("infra/roles.yaml loads: the options of a VPS (app-host on swarm with k3s declared, starci, monitor, ci, edge), dev and backup, no address", () => {
    assert.deepEqual(Object.keys(catalog.roles), ["app-host", "starci", "monitor", "ci", "edge", "dev", "backup"])
    assert.equal(catalog.roles["app-host"]?.engine, "swarm")
    assert.deepEqual(catalog.roles["app-host"].engines, { swarm: "built", k3s: "declared" })
    assert.deepEqual(Object.keys(catalog.roles.starci?.services ?? {}), ["embed", "buildkit", "sonar", "registry"])
    assert.deepEqual(Object.keys(catalog.roles.monitor?.services ?? {}), ["prometheus", "grafana", "loki", "alertmanager", "bot", "exporters", "portainer"])
    assert.deepEqual(Object.keys(catalog.roles.ci?.services ?? {}), ["jenkins", "gh-runners"])
    assert.deepEqual(Object.keys(catalog.roles.edge?.services ?? {}), ["traefik"])
    const text = readFileSync(join(infraDir, "roles.yaml"), "utf8")
    assert.doesNotMatch(text.replaceAll("127.0.0.1", "loopback"), /\b(?:\d{1,3}\.){3}\d{1,3}\b/u, "no machine address in the pushed catalog (loopback only)")
    assert.doesNotMatch(text, /sv-hk-1/u, "no machine is named in the generic catalog")
    for (const id of serviceIds(catalog)) {
        for (const site of ["local", "remote"] as const) {
            const placement = placementOf(catalog, id, site)
            if (placement === undefined) continue
            assert.ok(["swarm-stack", "host-compose", "host-units", "host-schedule"].includes(placement.kind), `${id} ${site}`)
            assert.equal(placement.kind === "host-units", placement.via === "gh-runners", `${id} ${site}: host units are the runners' alone`)
            assert.equal(placement.kind === "host-schedule", placement.via === "host-schedule" && site === "local", `${id} ${site}: a job is this machine's alone`)
            for (const image of placementImages(placement, infraDir)) assert.match(image, /@sha256:[0-9a-f]{64}$/u, `${id} ${site} pins ${image} by digest`)
        }
    }
})

void test("starci.embed pins qwen3-embedding:4b at its native 2560 dimensions by its full manifest digest, the same on the PC and the VPS catalog", () => {
    const model = roleService(catalog, "starci.embed").model
    assert.equal(model?.name, "qwen3-embedding:4b")
    assert.equal(model.dimensions, 2560)
    assert.equal(model.digest, "df5bd2e3c74cd8d069d21dc038f1b359fcdc9458fce1c99bd43c9eb1518ff907")
    assert.equal(model.minCosine, 0.999)
    const policy = loadVpsPolicy(infraDir)
    const embeddings = loadService(policy, infraDir, "embeddings")
    const fallback = embeddings.model?.variants[embeddings.model.default]
    assert.equal(fallback?.name, model.name, "the VPS serves the pinned model by default")
    assert.equal(fallback.digest, model.digest)
    assert.equal(fallback.dimensions, model.dimensions)
    const host = loadHost(infraDir).services.find((service) => service.id === "embeddings")
    assert.deepEqual(host?.check?.json, { path: "models.*.name", includes: model.name }, "the PC's Ollama is judged by the pinned model, at any position of its list")
    assert.deepEqual(valueAt({ models: [{ name: "qwen3-embedding:4b" }, { name: "qwen3-embedding:8b" }] }, "models.*.name"), ["qwen3-embedding:4b", "qwen3-embedding:8b"])
    assert.equal(valueAt({ models: [{ name: "a" }] }, "models.0.name"), "a")
})

void test("the catalog's pins and limits are the deployers' own: the host stack compose files, the VPS embeddings components, the monitoring components", () => {
    const composeImages = ["embeddings.yaml", "sonar.yaml", "registry.yaml", "tunnel.yaml"].flatMap((file) => [...readFileSync(join(infraDir, "host", "stack", file), "utf8").matchAll(/^ +image: (\S+)$/gmu)].map((match) => match[1] ?? ""))
    for (const id of ["starci.embed", "starci.sonar", "starci.registry"]) for (const image of placementImages(local(id), infraDir)) assert.ok(composeImages.includes(image), `${id}: ${image} is what infra/host/stack runs`)
    const policy = loadVpsPolicy(infraDir)
    const embeddings = loadService(policy, infraDir, "embeddings")
    const embed = remote("starci.embed")
    assert.deepEqual(embed.images, Object.values(embeddings.components).map((component) => component.image))
    const megabytes = (size: string): number => (size.endsWith("G") ? Number(size.slice(0, -1)) * 1024 : Number(size.slice(0, -1)))
    assert.equal(megabytes(embed.limits?.memory ?? "0M"), Object.values(embeddings.components).reduce((sum, component) => sum + megabytes(component.resources.memory), 0))
    assert.equal(embed.network, embeddings.network)
    assert.equal(embed.endpoint, embeddings.app.url)
    const components = loadMonitorComponents(policy, infraDir)
    for (const id of serviceIds(catalog).filter((one) => one.startsWith("monitor."))) {
        const placement = remote(id)
        if (placement.via !== "vps-monitor") continue
        assert.deepEqual(placement.images, placement.components.map((name) => components[name]?.image), id)
        const memory = placement.components.reduce((sum, name) => sum + megabytes(components[name]?.resources.memory ?? "0M"), 0)
        assert.equal(megabytes(placement.limits?.memory ?? "0M"), memory, `${id} limits`)
    }
    // The CI stack's services are its own components file's, under its own stack and its own sealed key.
    const ciComponents = loadMonitorComponents(policy, infraDir, "ci")
    const jenkins = remote("ci.jenkins")
    assert.equal(jenkins.via, "vps-ci")
    assert.deepEqual(jenkins.images, jenkins.components.map((name) => ciComponents[name]?.image))
    assert.equal(megabytes(jenkins.limits?.memory ?? "0M"), jenkins.components.reduce((sum, name) => sum + megabytes(ciComponents[name]?.resources.memory ?? "0M"), 0))
    assert.deepEqual(jenkins.components.map((name) => ciComponents[name]?.default), [true])
    assert.equal(jenkins.stack, policy.ci.stack)
    assert.deepEqual(jenkins.secrets, ["ciJenkinsAdminPassword"])
    assert.deepEqual(jenkins.probe, { kind: "http", url: `http://${policy.ci.stack}_jenkins:8080/login`, status: 200, network: "edge" })
    const host = loadHost(infraDir)
    for (const id of serviceIds(catalog)) {
        const placement = placementOf(catalog, id, "local")
        if (placement?.via === "host-stack") for (const one of placement.ids) assert.ok(host.services.some((service) => service.id === one), `${id} names ${one} of infra/host/services.yaml`)
    }
})

void test("a machine's services are the defaults of its roles plus and minus its toggles; local is starci (sonar, registry, embed) and dev", () => {
    assert.deepEqual(machineServices(catalog, catalog.local), ["starci.embed", "starci.sonar", "starci.registry", "dev.docker"])
    const server = applyRoles(catalog, undefined, "app-host,starci,monitor,edge")
    assert.deepEqual(machineServices(catalog, server), ["starci.embed", "monitor.prometheus", "monitor.grafana", "monitor.loki", "monitor.alertmanager", "monitor.exporters", "monitor.portainer", "edge.traefik"])
    const toggled = applyRoles(catalog, server, "+starci.sonar,-starci.embed,+starci.buildkit")
    assert.deepEqual(toggled.services, { "starci.sonar": true, "starci.embed": false, "starci.buildkit": true })
    assert.ok(machineServices(catalog, toggled).includes("starci.buildkit"))
    assert.ok(!machineServices(catalog, toggled).includes("starci.embed"))
    const back = applyRoles(catalog, toggled, "+starci.embed")
    assert.equal(back.services["starci.embed"], undefined, "a toggle equal to the role's default is not stored")
    assert.deepEqual(applyRoles(catalog, server, "-edge,+dev").roles, ["app-host", "starci", "monitor", "dev"])
    assert.throws(() => applyRoles(catalog, server, "-app-host,-starci,-monitor,-edge"), { code: "HOST_ROLES_EMPTY" })
    assert.throws(() => applyRoles(catalog, server, "app-host,+edge"), /mixes a plain list/u)
    assert.throws(() => applyRoles(catalog, undefined, "k8s"), { code: "HOST_ROLE_UNKNOWN" })
    assert.equal(canonicalService(catalog, "embed"), "starci.embed")
    assert.throws(() => canonicalService(catalog, "nope"), { code: "HOST_SERVICE_UNKNOWN" })
})

void test("ci is a role of its own: a machine takes monitor, ci or both; ci.jenkins is on with the role and toggles like any service", () => {
    assert.deepEqual(machineServices(catalog, applyRoles(catalog, undefined, "ci")), ["ci.jenkins", "ci.gh-runners"], "CI without monitoring")
    const monitor = applyRoles(catalog, undefined, "monitor")
    assert.equal(machineServices(catalog, monitor).some((id) => id.includes("jenkins")), false, "monitoring without CI")
    const both = applyRoles(catalog, monitor, "+ci")
    assert.deepEqual(both.roles, ["monitor", "ci"])
    assert.ok(machineServices(catalog, both).includes("ci.jenkins"))
    const off = applyRoles(catalog, both, "-ci.jenkins")
    assert.deepEqual(off.services, { "ci.jenkins": false })
    assert.equal(machineServices(catalog, off).includes("ci.jenkins"), false)
    assert.deepEqual(applyRoles(catalog, off, "+ci.jenkins").services, {})
    assert.deepEqual(applyRoles(catalog, monitor, "+ci.jenkins").services, { "ci.jenkins": true }, "one service of a role the machine does not list")
    assert.equal(canonicalService(catalog, "jenkins"), "ci.jenkins")
    assert.throws(() => applyRoles(catalog, monitor, "+monitor.jenkins"), { code: "HOST_SERVICE_UNKNOWN" }, "Jenkins is no monitor service")
})

void test("a toggle settings.yaml holds for a service the catalog no longer has is refused naming the command, and that command drops it", (t) => {
    withState(t)
    registerMachine({ name: "box-1", host: "203.0.113.7", user: "root", roles: "monitor" }, infraDir)
    // The entry as an older catalog wrote it: Jenkins turned on as a monitor service.
    const read = readMachines()
    const box = read.doc.machines["box-1"]
    assert.ok(box !== undefined)
    writeMachine(read.file, "box-1", { ...box, services: { "monitor.jenkins": true } })
    const stale = readMachines().doc.machines["box-1"]
    assert.ok(stale !== undefined, "settings.yaml still reads")
    assert.throws(() => machineScope("box-1", infraDir), (caught: { code?: string; message?: string }) => caught.code === "HOST_SERVICE_UNKNOWN" && (caught.message ?? "").includes("the machine toggles monitor.jenkins, which is no service") && (caught.message ?? "").includes("starci host config set settings.machines.box-1.roles -monitor.jenkins"))
    const moved = applyRoles(catalog, stale, "+ci,-monitor.jenkins")
    assert.deepEqual(moved, { roles: ["monitor", "ci"], services: {} })
    assert.ok(machineServices(catalog, moved).includes("ci.jenkins"))
    assert.throws(() => applyRoles(catalog, moved, "-monitor.jenkins"), { code: "HOST_SERVICE_UNKNOWN" }, "a service neither the catalog nor the entry holds is still refused")
    assert.throws(() => applyRoles(catalog, stale, "+ci"), { code: "HOST_SERVICE_UNKNOWN" }, "the stale toggle is dropped by name, never silently")
})

void test("vps add registers a machine in settings.yaml with no question, local is always there, an inventory server file is imported and its sealed login kept", (t) => {
    const dir = withState(t)
    const read = readMachines()
    assert.equal(read.exists, false)
    assert.deepEqual(Object.keys(allMachines(read, catalog.local)), ["local"])
    const key = join(dir, "id_test")
    writeFileSync(key, "not a real key, only a path settings.yaml keeps")
    const added = registerMachine({ name: "box-1", host: "203.0.113.7", user: "starci-ops", port: "2222", "ssh-key": key, roles: "app-host,starci,+starci.buildkit" }, infraDir)
    assert.match(added.lines.join("\n"), /registered box-1/u)
    const file = readFileSync(join(dir, ".config", "settings.yaml"), "utf8")
    assert.match(file, /Never pushed/u)
    assert.doesNotMatch(file, /not a real key/u, "the key's path is kept, never its content")
    const box = readMachines().doc.machines["box-1"]
    assert.deepEqual({ host: box?.host, user: box?.user, port: box?.port, roles: box?.roles, services: box?.services }, { host: "203.0.113.7", user: "starci-ops", port: 2222, roles: ["app-host", "starci"], services: { "starci.buildkit": true } })
    assert.throws(() => registerMachine({ name: "box-1", host: "203.0.113.8", roles: "edge" }, infraDir), { code: "HOST_MACHINE_EXISTS" })
    assert.throws(() => registerMachine({ name: "box-2", roles: "edge" }, infraDir), /takes --host/u)
    const policy = loadVpsPolicy(infraDir)
    const server = loadServer(policy, "box-1", join(dir, ".config", "vps", "servers"))
    assert.deepEqual({ id: server.id, host: server.host, port: server.sshPort, login: server.login?.user, sealed: server.sealedFile.replaceAll("\\", "/").endsWith(".config/vps/servers/box-1.enc.yaml") }, { id: "box-1", host: "203.0.113.7", port: 2222, login: "starci-ops", sealed: true }, "a settings.yaml machine is a managed server for every vps verb")
    const inventory = join(dir, "sv-x.yaml")
    const example = readFileSync(join(infraDir, "..", ".config.example", "vps", "server.example.yaml"), "utf8")
    writeFileSync(inventory, example.replace("id: example", "id: sv-x").replace("sshPort: 22", "sshPort: 9999\nuser: root"))
    assert.deepEqual(importedFields(parse(readFileSync(inventory, "utf8")), inventory), { host: "203.0.113.10", user: "root", port: 9999, os: "ubuntu", server: "sv-x" })
    registerMachine({ name: "sv-x", import: inventory, roles: "app-host,monitor" }, infraDir)
    const imported = readMachines().doc.machines["sv-x"]
    assert.deepEqual({ server: imported?.server, user: imported?.user, port: imported?.port }, { server: "sv-x", user: "root", port: 9999 }, "the import takes the user and the port from the inventory file")
    assert.doesNotMatch(readFileSync(join(dir, ".config", "settings.yaml"), "utf8"), /\?/u, "no unknown user is ever written")
    const userless = join(dir, "sv-y.yaml")
    writeFileSync(userless, example.replace("id: example", "id: sv-y"))
    assert.throws(() => registerMachine({ name: "sv-y", import: userless, roles: "monitor" }, infraDir), { code: "HOST_MACHINE_USER" })
    assert.equal(readMachines().doc.machines["sv-y"], undefined, "a machine whose user is unknown is never written")
    registerMachine({ name: "sv-y", import: userless, user: "deploy", roles: "monitor" }, infraDir)
    assert.equal(readMachines().doc.machines["sv-y"]?.user, "deploy")
    assert.throws(() => registerMachine({ name: "box-3", host: "203.0.113.9", roles: "edge" }, infraDir), { code: "HOST_MACHINE_USER" })
    assert.throws(() => importedFields({ schema: "other" }, "f"), { code: "HOST_IMPORT_INVALID" })
    assert.throws(() => importedFields({ schema: "starci/vps-server", id: "sv-z", host: "203.0.113.11", user: "?" }, "f"), { code: "HOST_IMPORT_INVALID" })
    assert.throws(() => importedFields({ schema: "starci/vps-server", id: "sv-z", host: "203.0.113.11", sshPort: "ssh" }, "f"), { code: "HOST_IMPORT_INVALID" })
})

void test("config init initializes a private .config folder, respecting an isolated state root", (t) => {
    const dir = withState(t)
    const config = join(dir, ".config")
    const saved = process.env.STARCI_CONFIG_DIR
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_CONFIG_DIR
        else process.env.STARCI_CONFIG_DIR = saved
    })
    process.env.STARCI_CONFIG_DIR = join(dir, "other")
    assert.equal(configDir(), config)
    assert.equal(initSettings(false).target, join(config, "settings.yaml"))
    assert.equal(existsSync(config), false)
    assert.equal(initSettings(true).steps.length, 3)
    assert.ok(existsSync(join(config, "vps")))
    assert.ok(existsSync(join(config, "vps", "servers")))
    assert.equal(readMachines().file, join(config, "settings.yaml"))
    assert.equal(machineSealedFile("box-1"), join(config, "vps", "servers", "box-1.enc.yaml"))
    assert.deepEqual(initSettings(true).steps, [])
    delete process.env.STARCI_LOCAL_ROOT
    assert.equal(configDir(), join(dir, "other"))
    assert.equal(readMachines().exists, false)
    process.env.STARCI_CONFIG_DIR = join(dir, "node_modules", "settings")
    assert.throws(() => configDir(), { code: "MACHINES_INVALID" })
    process.env.STARCI_CONFIG_DIR = "relative"
    assert.throws(() => configDir(), { code: "MACHINES_INVALID" })
})

void test("private configuration inside a Git checkout refuses tracked, unignored or out-of-root paths", (t) => {
    const root = withState(t)
    const nested = join(root, "nest", ".config")
    const target = join(nested, "vps", "box-1.yaml")
    assert.equal(captureGitSync(["init", "-q", "-b", "dev", root], root).exitCode, 0)
    writeFileSync(join(root, ".gitignore"), "!/nest/\n!/nest/.config/\n!/nest/.config/vps/\n!/nest/.config/vps/box-1.yaml\n")
    assert.throws(() => { checkPrivate(target, nested); }, { code: "MACHINES_INVALID" })
    assert.throws(() => { checkPrivate(join(root, "box-1.yaml"), nested); }, { code: "MACHINES_INVALID" })
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, "tracked")
    assert.equal(captureGitSync(["add", "nest/.config/vps/box-1.yaml"], root).exitCode, 0)
    writeFileSync(join(root, ".gitignore"), "/nest/.config/\n")
    assert.throws(() => { checkPrivate(target, nested); }, { code: "MACHINES_INVALID" })
    assert.doesNotThrow(() => { checkPrivate(join(nested, "settings.yaml"), nested); })
})

void test("a lane resolves its main checkout's private configuration beside the runtime", (t) => {
    const dir = withState(t)
    const main = join(dir, "main")
    const lane = join(dir, "lane")
    mkdirSync(join(main, "cli"), { recursive: true })
    mkdirSync(lane)
    writeFileSync(join(lane, ".git"), `gitdir: ${join(main, ".git", "worktrees", "lane")}\n`)
    const saved = { infra: process.env.STARCI_INFRA_DIR, config: process.env.STARCI_CONFIG_DIR }
    t.after(() => {
        if (saved.infra === undefined) delete process.env.STARCI_INFRA_DIR
        else process.env.STARCI_INFRA_DIR = saved.infra
        if (saved.config === undefined) delete process.env.STARCI_CONFIG_DIR
        else process.env.STARCI_CONFIG_DIR = saved.config
    })
    delete process.env.STARCI_CONFIG_DIR
    delete process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_INFRA_DIR = join(lane, "infra")
    assert.equal(configDir(), join(main, ".config"))
    assert.equal(machineSealedFile("box-1"), join(main, ".config", "vps", "servers", "box-1.enc.yaml"))
})

void test("config init preserves existing settings and creates only missing paths", (t) => {
    const dir = withState(t)
    const file = join(dir, ".config", "settings.yaml")
    const original = "# machine settings\nschema: starci/machines\nhost: {diskFloorMb: 17000}\nmachines:\n  box-1: {roles: [monitor]}\n"
    mkdirSync(dirname(file))
    writeFileSync(file, original)
    const dry = initSettings(false)
    assert.equal(dry.target, file)
    assert.deepEqual(dry.steps, [`create ${join(dirname(file), "vps")}`, `create ${join(dirname(file), "vps", "servers")}`])
    assert.doesNotMatch(JSON.stringify(dry), /box-1|17000/u)
    const done = initSettings(true)
    assert.deepEqual(done.steps, dry.steps)
    assert.equal(readFileSync(file, "utf8"), original)
    const current = readMachines()
    assert.equal(current.doc.host?.diskFloorMb, 17000)
    assert.deepEqual(current.doc.machines["box-1"]?.roles, ["monitor"])
    editSettings(current.file, ["host"], { diskWarnMb: 27000 })
    assert.equal(readMachines().doc.host?.diskWarnMb, 27000)
    assert.deepEqual(initSettings(true).steps, [])
})

void test("settings are confined to the private folder and the exact machine schema", (t) => {
    const dir = withState(t)
    const other = join(dir, "settings.yaml")
    writeFileSync(other, "schema: starci/machines\nhost: {diskFloorMb: 20000}\n")
    assert.equal(readMachines().exists, false)
    const current = initSettings(true)
    const { doc } = readMachines()
    assert.equal(doc.schema, "starci/machines")
    assert.equal(doc.host, undefined)
    assert.throws(() => readMachines(other), { code: "MACHINES_INVALID" })
    assert.throws(() => { writeMachine(other, "box-1", undefined); }, { code: "MACHINES_INVALID" })
    for (const invalid of ["schema: starci/machines-extra", "machines: {}", "schema: starci/machines\nunknown: true", "schema: [private-value"]) {
        writeFileSync(current.target, invalid)
        assert.throws(() => initSettings(true), { code: "MACHINES_INVALID", message: /^(?!.*private-value).+$/u })
        assert.equal(readFileSync(current.target, "utf8"), invalid)
    }
})

void test("links cannot redirect local settings", (t) => {
    const dir = withState(t)
    const alias = join(dir, ".config")
    assert.equal(existsSync(alias), false)
    const other = join(dir, "other")
    mkdirSync(other)
    symlinkSync(other, alias, process.platform === "win32" ? "junction" : "dir")
    assert.throws(() => configDir(), { code: "MACHINES_INVALID" })
    assert.equal(existsSync(join(other, "settings.yaml")), false)
})

void test("a linked VPS directory is never used as a private installation directory", (t) => {
    const dir = withState(t)
    const config = join(dir, ".config")
    const other = join(dir, "other")
    mkdirSync(config)
    mkdirSync(other)
    symlinkSync(other, join(config, "vps"), process.platform === "win32" ? "junction" : "dir")
    assert.throws(() => initSettings(true), { code: "MACHINES_INVALID" })
    assert.equal(existsSync(join(config, "settings.yaml")), false)
    rmSync(join(config, "vps"), { recursive: true, force: true })
    mkdirSync(join(config, "vps"))
    symlinkSync(other, join(config, "vps", "servers"), process.platform === "win32" ? "junction" : "dir")
    assert.throws(() => configDir(), { code: "MACHINES_INVALID" })
})

void test("settings.yaml lives in the harness home: STARCI_LOCAL_ROOT, else STARCI_INFRA_DIR's checkout, the working folder's home, the built checkout; never a package", () => {
    const home = join(tmpdir(), "home", ".claude")
    assert.equal(machinesBaseOf({ localRoot: join(tmpdir(), "state"), home }), join(tmpdir(), "state"))
    assert.equal(machinesBaseOf({ infraDir: join(home, "infra"), home: join(tmpdir(), "other"), checkout: join(tmpdir(), "built") }), join(home, ".runtime"))
    assert.equal(machinesBaseOf({ home, checkout: join(tmpdir(), "built") }), join(home, ".runtime"))
    assert.equal(machinesBaseOf({ checkout: join(tmpdir(), "built") }), join(tmpdir(), "built", ".runtime"))
    const published = join(tmpdir(), "app", "node_modules", "starci-harness")
    assert.equal(machinesBaseOf({ infraDir: join(published, "infra"), home }), join(home, ".runtime"), "a package's infra/ never holds the state")
    assert.throws(() => machinesBaseOf({}), { code: "HOST_STATE_NOT_FOUND" })
    assert.throws(() => machinesBaseOf({ infraDir: join(published, "infra") }), { code: "HOST_STATE_NOT_FOUND" })
    assert.throws(() => machinesBaseOf({ localRoot: join(published, ".runtime") }), { code: "HOST_STATE_NOT_FOUND" })
})

const observed = (text: string): Observed => readObserved(text)

void test("a server's Docker is judged: a stack runs, a service under another name is adopted with its drift, a missing one is missing, buildkit is unbuilt", () => {
    const seen = observed(
        [
            "swarm=active",
            "stack starci-embeddings",
            "svc starci-embeddings_model|1/1|ollama/ollama:0.30.11@sha256:c484b703176aa19dfc0a54cbfb60ab8094b38faa04283fb77eba1d33319e5eca",
            "svc starci-embeddings_gate|1/1|caddy:2.10.2@sha256:c3d7ee5d2b11f9dc54f947f68a734c84e9c9666c92c88a7f30b9cba5da182adb",
            `svc proxy_traefik|1/1|traefik:v3.1.0@sha256:${"a".repeat(64)}`,
            "ctr portainer|portainer/portainer-ce:2.33.8|",
            "ctr nivo_api.1.x|ghcr.io/x/nivo-api:1|",
        ].join("\n"),
    )
    assert.equal(seen.swarm, "active")
    const images = (id: string): string[] => placementImages(remote(id), infraDir)
    const embed = judgeRemote("starci.embed", "e", remote("starci.embed"), images("starci.embed"), seen, new Set())
    assert.equal(embed.state, "running")
    assert.deepEqual(embed.drift, [])
    const traefik = judgeRemote("edge.traefik", "t", remote("edge.traefik"), images("edge.traefik"), seen, new Set())
    assert.equal(traefik.state, "adopted")
    assert.equal(traefik.found[0]?.as, "proxy_traefik")
    assert.equal(traefik.drift.length, 1, "a running image that is not the pin is reported, never changed")
    const portainer = judgeRemote("monitor.portainer", "p", remote("monitor.portainer"), images("monitor.portainer"), seen, new Set())
    assert.equal(portainer.state, "adopted")
    assert.equal(judgeRemote("monitor.grafana", "g", remote("monitor.grafana"), images("monitor.grafana"), seen, new Set()).state, "missing")
    assert.equal(judgeRemote("starci.buildkit", "b", remote("starci.buildkit"), [], seen, new Set()).state, "unbuilt")
    assert.equal(judgeRemote("starci.buildkit", "b", remote("starci.buildkit"), [], seen, new Set(["buildkit"])).state, "missing", "once its adapter is registered it deploys")
    const partial = observed("swarm=active\nstack starci-monitor\nsvc starci-monitor_prometheus|1/1|prom/prometheus:x\nsvc starci-monitor_socket-proxy|1/1|x")
    assert.equal(judgeRemote("monitor.grafana", "g", remote("monitor.grafana"), images("monitor.grafana"), partial, new Set()).state, "partial", "a monitor stack running without a component is never changed by host up")
    assert.equal(imageRepository("docker.io/library/caddy:2@sha256:x"), "caddy")
    // The CI stack is judged by its own stack: a Jenkins of the monitoring stack's name is no ci.jenkins running, only one found by its image.
    const ci = observed("swarm=active\nstack starci-ci\nsvc starci-ci_jenkins|1/1|jenkins/jenkins:x")
    assert.equal(judgeRemote("ci.jenkins", "j", remote("ci.jenkins"), images("ci.jenkins"), ci, new Set()).state, "running")
    assert.equal(judgeRemote("ci.jenkins", "j", remote("ci.jenkins"), images("ci.jenkins"), partial, new Set()).state, "missing")
    assert.equal(judgeRemote("ci.jenkins", "j", remote("ci.jenkins"), images("ci.jenkins"), observed("swarm=active\nsvc starci-monitor_jenkins|1/1|jenkins/jenkins:x"), new Set()).state, "adopted")
    assert.equal(judgeRemote("monitor.grafana", "g", remote("monitor.grafana"), images("monitor.grafana"), ci, new Set()).state, "missing", "and the CI stack is no monitoring stack")
})

void test("host up plans keep, adopt, deploy and skip; it never redeploys what runs and names each deploy's rollback", (t) => {
    withState(t)
    registerMachine({ name: "box-1", host: "203.0.113.7", user: "starci-ops", roles: "app-host,starci,monitor,edge,+starci.buildkit,-starci.embed" }, infraDir)
    const scope = machineScope("box-1", infraDir)
    const seen = observed(`swarm=active\nsvc proxy_traefik|1/1|traefik:v3.6.12\nctr portainer|portainer/portainer-ce:2.33.8|`)
    const states = scope.services.map((id) => judgeRemote(id, "s", remote(id), placementImages(remote(id), infraDir), seen, new Set()))
    const plan = planUp(scope, states)
    const byId = Object.fromEntries(plan.map((step) => [step.id, step]))
    assert.equal(byId["edge.traefik"]?.action, "adopt")
    assert.equal(byId["monitor.portainer"]?.action, "adopt")
    assert.equal(byId["monitor.grafana"]?.action, "deploy")
    assert.match(byId["monitor.grafana"].rollback ?? "", /docker stack rm starci-monitor/u)
    assert.equal(byId["starci.buildkit"]?.action, "skip")
    assert.equal(byId["starci.embed"], undefined, "a service turned off is not planned")
    assert.ok(plan.every((step) => step.action !== "deploy" || step.rollback !== null), "every deploy has a rollback")
})

void test("host up brings ci up when the machine has the role: its own deployer and its own rollback, the monitoring stack untouched; one up per stack", async (t) => {
    withState(t)
    registerMachine({ name: "box-1", host: "203.0.113.7", user: "starci-ops", roles: "monitor,ci" }, infraDir)
    const scope = machineScope("box-1", infraDir)
    assert.ok(scope.services.includes("ci.jenkins"))
    // The monitoring stack runs whole; nothing of CI does.
    const running = scope.services.filter((id) => remote(id).via === "vps-monitor").flatMap((id) => { const placement = remote(id); return placement.via === "vps-monitor" ? placement.components : [] })
    const seen = observed(["swarm=active", "stack starci-monitor", ...running.map((name) => `svc starci-monitor_${name}|1/1|x`), "ctr portainer|portainer/portainer-ce:2.33.8|"].join("\n"))
    const plan = planUp(scope, scope.services.map((id) => judgeRemote(id, "s", remote(id), placementImages(remote(id), infraDir), seen, new Set())))
    const byId = Object.fromEntries(plan.map((step) => [step.id, step]))
    assert.equal(byId["ci.jenkins"]?.action, "deploy")
    assert.match(byId["ci.jenkins"].detail, /the CI stack \(jenkins\)/u)
    assert.match(byId["ci.jenkins"].rollback ?? "", /docker stack rm starci-ci /u)
    assert.deepEqual(plan.filter((step) => step.id.startsWith("monitor.") && step.action === "deploy"), [], "the monitoring stack is kept")
    const deployed: string[] = []
    const outcomes = await runUpPlan(scope, plan, { deploy: (step) => { deployed.push(step.id); return Promise.resolve({ ok: true, detail: "up" }) }, awaitHealthy: () => Promise.resolve({ ok: true, evidence: "200" }), rollback: () => Promise.resolve("removed"), progress: () => undefined }, { rollback: true })
    assert.deepEqual(deployed, ["ci.jenkins", "ci.gh-runners"], "the CI stack's deployer and the runners' own, nothing of the monitoring stack")
    assert.equal(outcomes.find((outcome) => outcome.id === "ci.jenkins")?.outcome, "deployed")
    // A machine with neither stack running: one up for the monitoring stack, one for the CI stack, whatever the number of services.
    const empty = planUp(scope, scope.services.map((id) => judgeRemote(id, "s", remote(id), placementImages(remote(id), infraDir), observed("swarm=active"), new Set())))
    const ups: string[] = []
    const all = await runUpPlan(scope, empty, { deploy: (_step, placement) => { ups.push(placement.via); return Promise.resolve({ ok: true, detail: "up" }) }, awaitHealthy: () => Promise.resolve({ ok: true, evidence: "ok" }), rollback: () => Promise.resolve("removed"), progress: () => undefined }, { rollback: true })
    assert.deepEqual(ups.filter((via) => via === "vps-monitor" || via === "vps-ci"), ["vps-monitor", "vps-ci"])
    assert.ok(all.filter((outcome) => outcome.id.startsWith("monitor.") && outcome.action === "deploy").every((outcome) => outcome.outcome === "deployed"), "the monitor services share their stack's one outcome")
})

void test("the endpoints of starci.embed are listed local first, then the servers in settings.yaml order; a machine with it off is left out", (t) => {
    withState(t)
    registerMachine({ name: "sv-a", host: "203.0.113.7", user: "u", roles: "app-host,starci" }, infraDir)
    registerMachine({ name: "sv-b", host: "203.0.113.8", user: "u", roles: "app-host,starci,-starci.embed" }, infraDir)
    const machines = allMachines(readMachines(), catalog.local)
    const list = endpointsOf(catalog, machines, "starci.embed")
    assert.deepEqual(list.map((endpoint) => [endpoint.machine, endpoint.url, endpoint.dimensions]), [
        ["local", "https://embed.starci.org/v1", 2560],
        ["sv-a", "http://embeddings-gate:8080/v1", 2560],
    ])
})

void test("the embed parity guard: equal dimensions and cosine >= 0.999 pass; another dimension or another vector space is HOST_EMBED_MISMATCH", () => {
    const model = roleService(catalog, "starci.embed").model
    if (model === undefined) throw new Error("no model")
    const base = Array.from({ length: 2560 }, (_, index) => Math.sin(index + 1))
    const near = base.map((value, index) => value + (index % 7 === 0 ? 1e-4 : 0))
    assert.ok(cosine(base, near) > 0.999)
    assert.equal(judgeParity(model, [{ machine: "local", vector: base }, { machine: "sv-a", vector: near }]).verdict, "equal")
    const other = Array.from({ length: 2560 }, (_, index) => Math.cos(index * 3))
    const mixed = judgeParity(model, [{ machine: "local", vector: base }, { machine: "sv-a", vector: other }])
    assert.equal(mixed.code, "HOST_EMBED_MISMATCH")
    assert.equal(judgeParity(model, [{ machine: "local", vector: base }, { machine: "sv-a", vector: base.slice(0, 1024) }]).code, "HOST_EMBED_MISMATCH")
    assert.equal(judgeParity(model, [{ machine: "local", vector: base }, { machine: "sv-a", error: "unreachable" }]).verdict, "unjudged")
    assert.equal(judgeParity(model, [{ machine: "local", vector: base }]).verdict, "single")
    assert.deepEqual(vectorOf(JSON.stringify({ data: [{ embedding: [0.1, 0.2] }] })), [0.1, 0.2])
    assert.equal(typeof vectorOf("nope"), "string")
    assert.deepEqual(JSON.parse(embedBody(model)), { model: "qwen3-embedding:4b", input: model.probeText })
})

void test("the remote probes hold no secret value: the key is read from the step's environment and the body from a heredoc", () => {
    const model = roleService(catalog, "starci.embed").model
    if (model === undefined) throw new Error("no model")
    const script = remoteEmbedScript("curlimages/curl:8@sha256:x", "starci-embeddings", "http://embeddings-gate:8080/v1", model)
    assert.match(script, /-e SERVICE_KEY --network 'starci-embeddings'/u)
    assert.match(script, /Bearer \$SERVICE_KEY/u)
    assert.match(script, /http:\/\/embeddings-gate:8080\/v1\/embeddings/u)
    assert.deepEqual(readHttp("<html>login</html>\nstatus=200\n"), { status: 200, body: "<html>login</html>" })
    assert.equal(readHttp("status=000").status, 0)
    assert.match(remoteLockScript("me:1", 6), /mkdir "\$L"/u)
})

const stacks = (environments: Record<string, unknown>): string => JSON.stringify({ environments })

void test("an app's hostServices are judged by settings.yaml: served by an ordered list, refused HOST_SERVICE_MISSING when none hosts it", (t) => {
    const dir = withState(t)
    const empty: MachinesRead = readMachines()
    const needs = readHostNeeds(stacks({ "prod/app": { hostServices: { needs: { embed: ["local", "sv-a"] } }, deploy: { remote: { serverRecipient: "age1dypvrqkgumsr0e37d5ejenzs6gnczfqwwtegusat35t5sy7ne57sfn3kd8" } } }, "dev/app": {} }), "f")
    assert.equal(needs.length, 1)
    const production = needs[0]
    if (production === undefined) throw new Error("no production")
    assert.equal(serverOfRecipient(production.serverRecipient ?? "", infraDir), "sv-hk-1", "the target is the server whose key the environment seals to")
    assert.equal(targetOf(production, infraDir), "sv-hk-1")
    assert.equal(judgeNeeds(catalog, empty, production, "sv-a").state, "unjudged", "a host with no settings.yaml (CI) does not judge")
    registerMachine({ name: "sv-a", host: "203.0.113.7", user: "u", roles: "app-host,starci,-starci.embed" }, infraDir)
    const read = readMachines()
    const served = judgeNeeds(catalog, read, production, "sv-a")
    assert.equal(served.state, "ok")
    assert.deepEqual(served.served, { "starci.embed": "local" }, "local first")
    writeMachine(read.file, "local", { roles: ["dev"], services: {}, settings: {}, adopted: {} })
    const missing = judgeNeeds(catalog, readMachines(), production, "sv-a")
    assert.equal(missing.code, "HOST_SERVICE_MISSING")
    assert.match(missing.detail, /none of local, sv-a hosts it/u)
    assert.equal(judgeNeeds(catalog, readMachines(), { ...production, needs: { embed: [] } }, "sv-a").code, "HOST_SERVICE_MISSING", "[] is the target alone")
    assert.equal(judgeNeeds(catalog, readMachines(), production, "sv-z").code, "HOST_MACHINE_UNKNOWN")
    registerMachine({ name: "sv-c", host: "203.0.113.9", user: "u", roles: "starci" }, infraDir)
    assert.equal(judgeNeeds(catalog, readMachines(), production, "sv-c").code, "HOST_ROLE_MISSING")
    assert.throws(() => readHostNeeds(stacks({ "prod/app": { hostServices: { need: {} } } }), "f"), { code: "HOST_NEEDS_INVALID" })
    const app = join(dir, "app")
    mkdirSync(join(app, ".starcistacks"), { recursive: true })
    writeFileSync(join(app, ".starcistacks", "application-stacks.yaml"), stacks({ "prod/app": { hostServices: { machine: "sv-a", needs: { "starci.embed": [] } } } }))
    assert.throws(() => requireHostServices(app, "prod/app", readMachines(), infraDir), { code: "HOST_SERVICE_MISSING" })
    assert.deepEqual(requireHostServices(app, "staging/app", readMachines(), infraDir), [], "an environment that declares nothing judges nothing")
    // A host with no settings.yaml (a CI runner) judges nothing and refuses nothing.
    assert.deepEqual(requireHostServices(app, "prod/app", { file: "none", exists: false, doc: { schema: "starci/machines", machines: {} } }, infraDir).map((verdict) => verdict.state), ["unjudged"])
})

void test("requireHostServices reads no host state for an app that declares no hostServices: a CI runner without a harness home deploys (HOST_STATE_NOT_FOUND)", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "host-needs-ci-"))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true })
    })
    mkdirSync(join(dir, ".starcistacks"), { recursive: true })
    writeFileSync(join(dir, ".starcistacks", "application-stacks.yaml"), stacks({ "prod/app": { deploy: {} } }))
    const saved = { local: process.env.STARCI_LOCAL_ROOT, infra: process.env.STARCI_INFRA_DIR }
    // Inside node_modules is never a harness home, so machinesBase refuses HOST_STATE_NOT_FOUND here, as on a runner.
    process.env.STARCI_LOCAL_ROOT = join(dir, "node_modules", "state")
    t.after(() => {
        if (saved.local === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved.local
        if (saved.infra === undefined) delete process.env.STARCI_INFRA_DIR
        else process.env.STARCI_INFRA_DIR = saved.infra
    })
    assert.throws(() => readMachines(), { code: "HOST_STATE_NOT_FOUND" }, "the runner's state")
    assert.deepEqual(requireHostServices(dir, "prod/app"), [], "nothing declared, nothing read")
    writeFileSync(join(dir, ".starcistacks", "application-stacks.yaml"), stacks({ "prod/app": { hostServices: { machine: "sv-a", needs: { "starci.embed": [] } } } }))
    assert.deepEqual(requireHostServices(dir, "prod/app").map((verdict) => verdict.state), ["unjudged"], "declared, yet unjudgeable on a host with no harness home")
})

void test("the remote catalog of monitor services covers the default monitoring components exactly once, and no optional one", () => {
    const policy = loadVpsPolicy(infraDir)
    const components = loadMonitorComponents(policy, infraDir)
    const listed = serviceIds(catalog).flatMap((id) => {
        const placement = placementOf(catalog, id, "remote")
        return placement?.via === "vps-monitor" ? placement.components : []
    })
    // `alert-bots` (the monitor bot) is a default too: on wherever an app has a bot ready
    const defaults = Object.entries(components).filter(([, component]) => component.default !== false).map(([name]) => name)
    assert.deepEqual([...listed].sort((a, b) => a.localeCompare(b)), [...defaults].sort((a, b) => a.localeCompare(b)))
    assert.equal(new Set(listed).size, listed.length)
    const unused: HostRoles = catalog
    assert.ok(unused.waitSeconds > 0)
})
