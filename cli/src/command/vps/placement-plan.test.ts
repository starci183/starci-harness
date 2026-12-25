import assert from "node:assert/strict"
import test from "node:test"
import type { AppPlacement } from "../../shared/infra/app-placement.js"
import { planVpsPlacement } from "./placement-plan.js"
import { loadVpsPolicy } from "../../shared/infra/policy.js"
import { capsFor } from "../../shared/infra/runner.js"
import { parseVpsSpec } from "./spec.js"

const id = "box-1"
const file = ".config/vps/box-1.yaml"
const size = { vcpu: 2, memoryGiB: 4, diskGiB: 30 }
const limits = { cpus: 1, memoryGiB: 2 }
const host = {
    schema: "starci/vps-install",
    resources: { cpuThreads: 32, memoryGiB: 64, reserve: { ...limits, diskGiB: 10 } },
    k3ses: true,
    platforms: {
        engine: { kind: "docker", swarm: true },
        pool: { kind: "libvirt" },
        tools: { kind: "k3s", on: "pool", size },
    },
    addons: {
        builds: { use: "starci.buildkit", on: "engine", limits },
        manager: { use: "rancher", on: "tools", limits },
    },
}
const spec = parseVpsSpec(host, file)
const zero = { cpus: 0, memoryGiB: 0, diskGiB: 0 }
const guest = (vps: string) => ({
    vps,
    size,
    units: [
        { unit: "staging/app", chart: "charts/site", namespace: "preview", pending: true },
        { unit: "prod/app", chart: "charts/site", namespace: "stable", pending: false },
    ],
})
const first: AppPlacement = {
    repo: "org/site",
    visibility: "private",
    runner: { use: "self-hosted", vps: id, count: 2, labels: ["site-build"] },
    buildkit: { vps: id },
    k3ses: { web: { ...guest(id), terraform: "terraform/app" } },
}
const second: AppPlacement = {
    repo: "org/tools",
    visibility: "private",
    runner: { use: "variable", vps: id, count: 1, labels: ["tools-build"] },
    k3ses: { api: guest(id) },
}

void test("placement orders declarations deterministically and counts one runner pool per repository", () => {
    const reserved = { cpus: 2, memoryGiB: 3, diskGiB: 19 }
    const plan = planVpsPlacement(id, spec, [second, first], reserved)
    assert.equal(plan.status, "FITS")
    assert.deepEqual(plan, planVpsPlacement(id, spec, [first, second], reserved))
    assert.deepEqual(plan.stacks.map((s) => s.name), ["builds", "manager"])
    assert.deepEqual(plan.guests.map((g) => g.name), ["api", "web"])
    assert.equal(plan.guests[1]?.terraform, "terraform/app")
    assert.deepEqual(plan.guests.at(1)?.units, guest(id).units)
    assert.deepEqual(plan.ci.map((c) => [c.repo, c.count, c.labels, c.buildkit]), [
        ["org/site", 2, ["site-build"], true],
        ["org/tools", 1, ["tools-build"], false],
    ])
    const caps = capsFor(loadVpsPolicy().runner, 3)
    assert.deepEqual(plan.budget.runners, { cpus: caps.cpus, memoryGiB: caps.memoryMb / 1024, diskGiB: caps.diskMb / 1024 })
    assert.deepEqual(plan.budget.host, { cpus: 4, memoryGiB: 8, diskGiB: 40 })
    assert.deepEqual(plan.budget.apps, { cpus: 4, memoryGiB: 8, diskGiB: 60 })
    assert.deepEqual(plan.budget.spent, { cpus: 10 + caps.cpus, memoryGiB: 19 + caps.memoryMb / 1024, diskGiB: 119 + caps.diskMb / 1024 })
    const split = { ...first, k3ses: { ...first.k3ses, preview: guest(id) } }
    const more = planVpsPlacement(id, spec, [second, split], reserved)
    assert.deepEqual(more.ci, plan.ci)
    assert.deepEqual(more.budget.runners, plan.budget.runners)
    assert.deepEqual(more.budget.apps, { cpus: 6, memoryGiB: 12, diskGiB: 90 })
})

void test("only local runner, VM and builder requests accrue to the selected host", () => {
    const remote: AppPlacement = {
        ...first,
        runner: { use: "self-hosted", vps: "elsewhere", count: 2, labels: ["site-build"] },
        buildkit: { vps: "elsewhere" },
        k3ses: { web: guest("elsewhere") },
    }
    const empty = planVpsPlacement(id, spec, [remote])
    assert.deepEqual(empty.ci, [])
    assert.deepEqual(empty.guests, [])
    assert.deepEqual(empty.budget.runners, zero)
    assert.deepEqual(empty.budget.apps, zero)
    const split = planVpsPlacement(id, spec, [{ ...remote, k3ses: first.k3ses }])
    assert.equal(split.ci[0]?.runnerVps, "elsewhere")
    assert.equal(split.ci.at(0)?.count, 0)
    assert.equal(split.ci.at(0)?.buildkit, false)
    const builders = planVpsPlacement(id, spec, [{ ...remote, buildkit: { vps: id } }])
    assert.equal(builders.ci[0]?.buildkit, true)
    assert.deepEqual(builders.guests, [])
    const hosted: AppPlacement = { ...second, visibility: "public", runner: { use: "github" } }
    const github = planVpsPlacement(id, spec, [hosted])
    assert.deepEqual(github.budget.runners, zero)
    assert.equal(github.ci[0]?.runner, "github")
    assert.equal(github.guests.length, 1)
})

void test("placement refuses duplicate ownership, runner directory collisions, disabled destinations and invalid reservations", () => {
    const invalid = { code: "VPS_INSTALL_INVALID" }
    assert.throws(() => planVpsPlacement(id, spec, [first, { ...second, k3ses: first.k3ses }]), invalid)
    assert.throws(() => planVpsPlacement(id, spec, [{ ...first, k3ses: { tools: guest(id) } }]), invalid)
    assert.throws(() => planVpsPlacement(id, spec, [first, { ...second, repo: "Org/SITE" }]), invalid)
    assert.throws(() => planVpsPlacement(id, spec, [{ ...first, repo: "org/a.b" }, { ...second, repo: "org/a-b" }]), invalid)
    assert.throws(() => planVpsPlacement(id, { ...spec, k3ses: false }, [first]), invalid)
    assert.throws(() => planVpsPlacement(id, { ...spec, addons: {} }, [first]), invalid)
    for (const cpus of [-1, Number.NaN, Number.POSITIVE_INFINITY]) assert.throws(() => planVpsPlacement(id, spec, [], { ...zero, cpus }), invalid)
})

void test("placement reports capacity breaches and runner policy limits separately from spare resources", () => {
    const full = planVpsPlacement(id, spec, [], { cpus: 28, memoryGiB: 56, diskGiB: 0 })
    assert.deepEqual(full.budget.spare, { cpus: 0, memoryGiB: 0 })
    assert.equal(full.status, "FITS")
    const over = planVpsPlacement(id, spec, [], { cpus: 29, memoryGiB: 58, diskGiB: 0 })
    assert.equal(over.status, "OVER_BUDGET")
    assert.equal(over.reasons.length, 2)
    assert.deepEqual(over.budget.spare, { cpus: -1, memoryGiB: -2 })
    const many: AppPlacement = { ...first, runner: { use: "self-hosted", vps: id, count: 9, labels: ["jobs"] } }
    const jobs = planVpsPlacement(id, spec, [many])
    assert.ok(jobs.budget.spare.memoryGiB > 0)
    assert.equal(jobs.status, "OVER_BUDGET")
    assert.match(jobs.reasons.join(" "), /Runner memory/)
})
