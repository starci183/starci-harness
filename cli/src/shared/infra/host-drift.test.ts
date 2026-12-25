// The config drift of `vps up` without a server: the files a deployer would write now are compared with the server's by one sha256 each
// (the same digest the read-only script prints, checked in a real bash when one is here); an owned running service whose rendered config differs
// or whose pinned images moved is planned `update`, an identical one `keep`, an adopted
// one with drift stays `adopt` (reported only); and `--execute` hands exactly the update and deploy steps to their deployer.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { registerMachine } from "../services/machine-settings.js"
import { judgeRemote, machineScope, planUp, readObserved, runUpPlan, withConfigDrift } from "./host-machine.js"
import type { MachineScope, ServiceState, UpHooks, UpStep } from "./host-machine.js"
import { loadHostRoles, placementImages, placementOf } from "./host-roles.js"
import type { Placement } from "./host-roles.js"
import { configDriftScript, contentDigest, readConfigDrift } from "./drift.js"
import type { DesiredFile } from "./drift.js"
import { ciRunFor } from "./ci-desired.js"
import { ciDesiredFiles } from "./ci-stack.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const catalog = loadHostRoles(infraDir)

const remote = (id: string): Placement => {
    const placement = placementOf(catalog, id, "remote")
    if (placement === undefined) throw new Error(`${id} has no remote placement`)
    return placement
}

/** A temp state base for settings.yaml with one machine `box-1` (app-host, monitor, ci, edge); STARCI_LOCAL_ROOT is restored after. */
const boxScope = (t: { after: (fn: () => void) => void }): MachineScope => {
    const saved = process.env.STARCI_LOCAL_ROOT
    const dir = mkdtempSync(join(tmpdir(), "starci-drift-"))
    process.env.STARCI_LOCAL_ROOT = dir
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(dir, { recursive: true, force: true })
    })
    registerMachine({ name: "box-1", host: "203.0.113.7", user: "starci-ops", roles: "app-host,monitor,ci,edge" }, infraDir)
    return machineScope("box-1", infraDir)
}

/** The server's Docker: the CI stack and the collector at their pins; Portainer and Traefik under other names (adopted), Traefik off its pin. */
const observedBox = (scope: MachineScope): ReturnType<typeof readObserved> => {
    const jenkins = placementImages(remote("ci.jenkins"), infraDir)[0] ?? ""
    const collector = placementImages(remote("monitor.collector"), infraDir).map((image, index) => `ctr collector-${String(index)}|${image}|collector`)
    assert.ok(scope.services.includes("monitor.collector"))
    return readObserved(["swarm=active", "stack starci-ci", `svc starci-ci_jenkins|1/1|${jenkins}`, ...collector, `svc proxy_traefik|1/1|traefik:v3.1.0@sha256:${"a".repeat(64)}`, "ctr portainer|portainer/portainer-ce:2.33.8|"].join("\n"))
}

const judged = (scope: MachineScope): ServiceState[] => {
    const seen = observedBox(scope)
    return scope.services.map((id) => judgeRemote(id, "s", remote(id), placementImages(remote(id), infraDir), seen, new Set()))
}

/** The CI files `vps up` renders (the files its `cmp -s` compares before it redeploys). */
const ciFiles = (): DesiredFile[] => {
    const run = ciRunFor(infraDir, undefined)
    return ciDesiredFiles(run.render, "/opt/starci/ci")
}

/** What the read-only script answers for a server holding `held` (by label; a file absent from it is not on the server). */
const answer = (files: readonly DesiredFile[], held: Readonly<Record<string, string>>): string =>
    files.map((file, index) => (held[file.label] === undefined ? `file ${String(index)} absent` : `file ${String(index)} ${contentDigest(held[file.label] ?? "")}`)).join("\n")

/** Applies one comparison to the CI service. */
const withCiDrift = (scope: MachineScope, states: readonly ServiceState[], drift: readonly string[]): ServiceState[] => states.map((state) => (placementOf(scope.catalog, state.id, scope.site)?.via === "vps-ci" ? withConfigDrift(state, drift) : state))

const byId = (plan: readonly UpStep[]): Partial<Record<string, UpStep>> => Object.fromEntries(plan.map((step) => [step.id, step]))

void test("a CI stack running 1/1 whose rendered config differs from the server's is planned update, naming the files", (t) => {
    const scope = boxScope(t)
    const files = ciFiles()
    const stack = files.find((file) => file.label === "ci/stack.yml")
    assert.ok(stack?.content.includes("dns_search"), "the rendered stack carries the dns_search fix")
    // The server holds the stack file of before the fix (no dns_search) and every other file as rendered.
    const held = Object.fromEntries(files.map((file) => [file.label, file === stack ? file.content.replaceAll(/^\s*dns_search:\n(?:\s*- .*\n)+/gm, "") : file.content]))
    const read = readConfigDrift(files, answer(files, held))
    assert.deepEqual(read, { drift: ["ci/stack.yml differs"], unread: [] })
    const plan = byId(planUp(scope, withCiDrift(scope, judged(scope), read.drift)))
    assert.equal(plan["ci.jenkins"]?.action, "update", "it runs 1/1 but its config drifted")
    assert.match(plan["ci.jenkins"].detail, /^config drift: ci\/stack\.yml differs: the CI stack \(jenkins\), then wait for its health$/u)
    assert.match(plan["ci.jenkins"].rollback ?? "", /^docker service rollback starci-ci_/u, "an update rolls back to the previous spec, never docker stack rm")
})

void test("identical rendered files give keep; a file not on the server is drift; an unread file is no drift", (t) => {
    const scope = boxScope(t)
    const files = ciFiles()
    const same = readConfigDrift(files, answer(files, Object.fromEntries(files.map((file) => [file.label, `${file.content}\n\n`]))))
    assert.deepEqual(same, { drift: [], unread: [] }, "trailing newlines are not a change: the deployers write content.trimEnd()")
    const plan = byId(planUp(scope, withCiDrift(scope, judged(scope), same.drift)))
    assert.equal(plan["ci.jenkins"]?.action, "keep", "ci.jenkins runs as rendered")
    const missing = readConfigDrift(files, answer(files, Object.fromEntries(files.filter((file) => file.label !== "ci/jenkins/plugins.txt").map((file) => [file.label, file.content]))))
    assert.deepEqual(missing.drift, ["ci/jenkins/plugins.txt is not on the server"])
    assert.deepEqual(readConfigDrift(files, "").unread.length, files.length, "an empty answer is unread, never a drift")
    assert.deepEqual(readConfigDrift(files, "").drift, [])
})

void test("an owned running service whose pinned image moved is planned update; an adopted service with drift stays adopt, reported only", (t) => {
    const scope = boxScope(t)
    const states = judged(scope).map((state) => (state.id === "monitor.collector" ? { ...state, drift: [`grafana/alloy runs sha256:${"b".repeat(64)}, not the pinned sha256:${"c".repeat(64)}`] } : state))
    const plan = byId(planUp(scope, states))
    assert.equal(plan["monitor.collector"]?.action, "update")
    assert.match(plan["monitor.collector"].detail, /^image drift: grafana\/alloy runs/u)
    assert.equal(plan["ci.jenkins"]?.action, "keep")
    const traefik = states.find((state) => state.id === "edge.traefik")
    assert.ok(traefik !== undefined)
    assert.equal(traefik.state, "adopted")
    assert.equal(traefik.drift.length, 1)
    // An adopted service is never compared: a config drift handed to it is not taken, and its image drift never makes an update.
    assert.deepEqual(withConfigDrift(traefik, ["edge/stack.yml differs"]).configDrift, [])
    assert.equal(plan["edge.traefik"]?.action, "adopt")
    assert.match(plan["edge.traefik"].detail, /drift \(reported only\)/u)
    assert.equal(plan["monitor.portainer"]?.action, "adopt")
    assert.equal(plan["edge.traefik"].rollback, null)
})

void test("--execute hands exactly the update and deploy steps to their deployer, and rolls an unhealthy update back", async (t) => {
    const scope = boxScope(t)
    const states = withCiDrift(scope, judged(scope), ["ci/stack.yml differs"])
    const plan = planUp(scope, states)
    const calls: string[] = []
    const rolled: string[] = []
    const progress: string[] = []
    const hooks: UpHooks = {
        deploy: (step, placement) => {
            calls.push(`${step.action} ${step.id} via ${placement.via}`)
            return Promise.resolve({ ok: true, detail: "ci-stack: changed" })
        },
        awaitHealthy: (step) => Promise.resolve({ ok: true, evidence: `${step.id} 1/1` }),
        rollback: (step) => {
            rolled.push(step.id)
            return Promise.resolve("rolled")
        },
        progress: (line) => {
            progress.push(line)
        },
    }
    const outcomes = await runUpPlan(scope, plan, hooks, { rollback: true })
    assert.deepEqual(calls.filter((call) => call.startsWith("update")), ["update ci.jenkins via vps-ci"], "traefik and portainer are adopted, never deployed")
    const outcome = Object.fromEntries(outcomes.map((one) => [one.id, one.outcome]))
    assert.equal(outcome["ci.jenkins"], "updated")
    assert.equal(outcome["edge.traefik"], "adopted")
    assert.equal(outcome["monitor.portainer"], "adopted")
    assert.deepEqual(rolled, [])
    // Nothing drifted: nothing is handed to a deployer.
    calls.length = 0
    await runUpPlan(scope, planUp(scope, judged(scope)), hooks, { rollback: true })
    assert.deepEqual(calls.filter((call) => call.startsWith("update")), [])
    // An update that never turns healthy is rolled back by the hook, once.
    const unhealthy = await runUpPlan(scope, plan, { ...hooks, awaitHealthy: () => Promise.resolve({ ok: false, evidence: "0/1" }) }, { rollback: true })
    assert.deepEqual(rolled, ["ci.jenkins", "ci.gh-runners"])
    assert.equal(unhealthy.find((one) => one.id === "ci.jenkins")?.outcome, "rolled back")
})

/** Git for Windows' bash on win32 (never WSL's), bash elsewhere; null when none is here. */
const realBash = (): string | null => {
    if (process.platform !== "win32") return "bash"
    const git = join(process.env.ProgramFiles ?? "C:/Program Files", "Git", "bin", "bash.exe")
    return existsSync(git) ? git : null
}

void test("the read-only script prints the same digest as contentDigest for a file written the way the deployers write it, and absent for none", (t) => {
    const bash = realBash()
    if (bash === null) {
        t.skip("no bash on this machine")
        return
    }
    const dir = mkdtempSync(join(tmpdir(), "starci-drift-sh-"))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true })
    })
    const content = "version: \"3.8\"\nservices:\n  a:\n    dns_search:\n      - .\n"
    const written = join(dir, "stack.yml").replaceAll("\\", "/")
    // The deployers write content.trimEnd() and one newline (a heredoc).
    writeFileSync(written, `${content.trimEnd()}\n`)
    const files: DesiredFile[] = [
        { path: written, label: "stack.yml", content },
        { path: join(dir, "none.yml").replaceAll("\\", "/"), label: "none.yml", content: "x" },
        { path: written, label: "other.yml", content: "something else" },
    ]
    const run = spawnSync(bash, ["-s"], { input: configDriftScript(files), encoding: "utf8" })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(readConfigDrift(files, run.stdout), { drift: ["none.yml is not on the server", "other.yml differs"], unread: [] })
})
