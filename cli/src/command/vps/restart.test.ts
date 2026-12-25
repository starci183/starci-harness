// `vps restart`: the pure half, without a server. The one service a restart names must be turned on for the machine; an adopted, a missing
// and a non-compose service are refused with their own code; a running compose project whose rendered files drifted is the one `update` step, one that
// runs as rendered has none; and the dry run's diff and memory lines read the 8G -> 32G change of the BuildKit compose file the way the owner will see it.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { registerMachine } from "../../shared/services/machine-settings.js"
import { machineScope } from "../../shared/infra/host-machine.js"
import type { MachineScope, ServiceState } from "../../shared/infra/host-machine.js"
import { bytesLabel, composeLimits, containersScript, judgeRestart, limitsLine, lineDiff, readContainers, restartTarget, sizeBytes } from "./restart.js"
import { buildkitImage, loadBuildkit, renderBuildkit } from "../../shared/infra/buildkit.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const refused = (code: string) => (error: unknown) => error instanceof Error && "code" in error && (error as { code: string }).code === code

/** A temp state base for settings.yaml with the machines `box-1` (starci with buildkit on, monitor) and `box-2` (starci alone, buildkit off by default). */
const boxes = (t: { after: (fn: () => void) => void }): { readonly one: MachineScope; readonly two: MachineScope } => {
    const saved = process.env.STARCI_LOCAL_ROOT
    const dir = mkdtempSync(join(tmpdir(), "starci-restart-"))
    process.env.STARCI_LOCAL_ROOT = dir
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(dir, { recursive: true, force: true })
    })
    registerMachine({ name: "box-1", host: "203.0.113.7", user: "starci-ops", roles: "starci,+starci.buildkit,monitor" }, infraDir)
    registerMachine({ name: "box-2", host: "203.0.113.8", user: "starci-ops", roles: "starci" }, infraDir)
    return { one: machineScope("box-1", infraDir), two: machineScope("box-2", infraDir) }
}

const stateOf = (id: string, state: ServiceState["state"], extra: Partial<ServiceState> = {}): ServiceState => ({
    id,
    summary: "s",
    state,
    evidence: state === "running" ? "buildkit-buildkitd-1 running" : state,
    kind: "host-compose",
    via: "host-compose",
    found: [{ as: "buildkit-buildkitd-1", image: "moby/buildkit", replicas: null }],
    drift: [],
    configDrift: [],
    images: [],
    endpoint: null,
    ...extra,
})

void test("a restart names one service of the machine: the bare name resolves, a service the roles do not turn on is refused, an unknown one too", (t) => {
    const { one, two } = boxes(t)
    assert.equal(restartTarget(one, "buildkit"), "starci.buildkit")
    assert.equal(restartTarget(one, "starci.buildkit"), "starci.buildkit")
    assert.throws(() => restartTarget(two, "buildkit"), refused("HOST_RESTART_NOT_ENABLED"))
    assert.throws(() => restartTarget(one, "nothing"), refused("HOST_SERVICE_UNKNOWN"))
})

void test("an adopted, a missing and a non-compose service are refused; a drifted running compose project is the one update step, an unchanged one has none", (t) => {
    const { one } = boxes(t)
    const only: MachineScope = { ...one, services: ["starci.buildkit"] }
    assert.throws(() => judgeRestart(only, stateOf("starci.buildkit", "adopted")), refused("HOST_RESTART_ADOPTED"))
    for (const state of ["missing", "partial", "unobserved", "unbuilt"] as const) assert.throws(() => judgeRestart(only, stateOf("starci.buildkit", state)), refused("HOST_RESTART_NOT_RUNNING"), state)
    assert.throws(() => judgeRestart(one, stateOf("monitor.portainer", "running")), refused("HOST_RESTART_UNSUPPORTED"))
    const drifted = judgeRestart(only, stateOf("starci.buildkit", "running", { configDrift: ["compose.yaml differs"] }))
    assert.equal(drifted.step?.action, "update")
    assert.match(drifted.step.detail, /config drift: compose\.yaml differs.*the buildkit host-compose adapter/u)
    assert.match(drifted.step.rollback ?? "", /^none: the buildkit compose project keeps no previous version/u)
    assert.equal(judgeRestart(only, stateOf("starci.buildkit", "running")).step, undefined)
})

void test("the dry run reads the 8G to 32G change: the changed compose lines, the container's limits now and the rendered ones", () => {
    const service = loadBuildkit(infraDir)
    const image = buildkitImage(service, infraDir)
    const before = renderBuildkit({ ...service, limits: { ...service.limits, memory: "8G" } }, image).compose
    const after = renderBuildkit(service, image).compose
    assert.deepEqual(lineDiff(before, after), ["- mem_limit: 8G", "- memswap_limit: 8G", "+ mem_limit: 32G", "+ memswap_limit: 32G"])
    assert.deepEqual(lineDiff(after, `${after}\n\n`), [], "trailing whitespace is no change")
    assert.deepEqual(composeLimits(after), { memLimit: "32G", memswapLimit: "32G" })
    assert.deepEqual(composeLimits("services: {}"), { memLimit: undefined, memswapLimit: undefined })
    assert.equal(bytesLabel(8 * 1024 ** 3), "8G")
    assert.equal(bytesLabel(512 * 1024 ** 2), "512M")
    assert.equal(bytesLabel(0), "none")
    assert.equal(sizeBytes("32G"), 32 * 1024 ** 3)
    const running = readContainers(`noise\nctr /buildkit-buildkitd-1 ${String(8 * 1024 ** 3)} ${String(8 * 1024 ** 3)} running\n`)
    assert.deepEqual(running, [{ name: "buildkit-buildkitd-1", memory: 8 * 1024 ** 3, swap: 8 * 1024 ** 3, status: "running" }])
    const [first] = running
    assert.ok(first)
    assert.equal(limitsLine(first, composeLimits(after)), "container buildkit-buildkitd-1 (running): mem_limit 8G -> 32G, memswap_limit 8G -> 32G")
    assert.match(containersScript("buildkit"), /docker ps -a --filter 'label=com\.docker\.compose\.project=buildkit'.*docker inspect/u)
})
