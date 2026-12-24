import { Refusal } from "../../shared/errors.js"
import type { AppCluster, AppPlacement } from "../../shared/infra/app-placement.js"
import { loadVpsPolicy } from "../../shared/infra/policy.js"
import { allowance, capsFor } from "../../shared/infra/runner.js"
import { resolveVpsAddons } from "./spec.js"
import type { VpsSpec } from "./spec.js"
import { repoSlug } from "../../shared/infra/app-placement.js"
import type { RunnerPolicy } from "../../shared/infra/app-placement.js"

/** One reservation on a host. Disk is provisioned capacity, not measured usage. */
export interface PlacementResources {
    readonly cpus: number
    readonly memoryGiB: number
    readonly diskGiB: number
}

type CpuMemory = Pick<PlacementResources, "cpus" | "memoryGiB">
type Resolution = ReturnType<typeof resolveVpsAddons>
type Guest = Omit<AppCluster, "vps"> & { readonly name: string; readonly repo: string }

interface CiPlacement {
    readonly repo: string
    readonly runner: AppPlacement["runner"]["use"]
    readonly runnerVps?: string
    readonly count: number
    readonly labels: readonly string[]
    readonly buildkit: boolean
}

interface Budget {
    readonly total: CpuMemory
    readonly host: PlacementResources
    readonly apps: PlacementResources
    readonly runners: PlacementResources
    readonly reserved: PlacementResources
    readonly spent: PlacementResources
    readonly spare: CpuMemory
}

/** A declaration-only projection for one host. No resource is allocated or retired. */
export interface VpsPlacementPlan {
    readonly id: string
    readonly status: "FITS" | "OVER_BUDGET"
    readonly stacks: Resolution["stacks"]
    readonly ci: readonly CiPlacement[]
    readonly guests: readonly Guest[]
    readonly budget: Budget
    readonly reasons: readonly string[]
    readonly limitations: readonly string[]
}

const zero: PlacementResources = { cpus: 0, memoryGiB: 0, diskGiB: 0 }

const sum = (a: PlacementResources, b: PlacementResources): PlacementResources => ({
    cpus: a.cpus + b.cpus,
    memoryGiB: a.memoryGiB + b.memoryGiB,
    diskGiB: a.diskGiB + b.diskGiB,
})

const claim = (owners: Map<string, string>, name: string, repo: string, kind: string): void => {
    const prior = owners.get(name)
    if (prior !== undefined) throw new Refusal("VPS_INSTALL_INVALID", `${kind} ${name} claimed by both ${prior} and ${repo}`)
    owners.set(name, repo)
}

const collectGuests = (id: string, spec: VpsSpec, apps: readonly AppPlacement[]): Guest[] => {
    const owners = new Map(Object.keys(spec.platforms).map((name) => [name, "host platforms"]))
    const guests: Guest[] = []
    for (const { repo, k3ses } of apps) {
        for (const [name, { vps, size, units, terraform }] of Object.entries(k3ses)) {
            if (vps !== id) continue
            if (!spec.k3ses) throw new Refusal("VPS_INSTALL_INVALID", `${id} does not accept k3s clusters (${repo}, ${name})`)
            claim(owners, name, repo, "guest")
            guests.push({ repo, name, size, units, ...(terraform === undefined ? {} : { terraform }) })
        }
    }
    return guests.sort((a, b) => a.name.localeCompare(b.name))
}

const collectCi = (id: string, apps: readonly AppPlacement[], guests: readonly Guest[], uses: Resolution["uses"]): CiPlacement[] => {
    const repositories = new Map<string, string>()
    const folders = new Map<string, string>()
    const localGuests = new Set(guests.map((g) => g.repo))
    const ci: CiPlacement[] = []
    for (const { repo, runner, buildkit } of apps) {
        claim(repositories, repo.toLowerCase(), repo, "repository")
        const runnerVps = runner.use === "github" ? undefined : runner.vps
        const localBuilder = buildkit?.vps === id
        if (runnerVps !== id && !localBuilder && !localGuests.has(repo)) continue
        if (localBuilder && !uses.has("starci.buildkit")) throw new Refusal("VPS_INSTALL_INVALID", `${repo} requests BuildKit on ${id} without an enabled starci.buildkit addon`)
        const own = runner.use !== "github" && runner.vps === id
        if (own) claim(folders, repoSlug(repo), repo, "runner directory")
        const { count, labels } = own ? runner : { count: 0, labels: [] }
        ci.push({ repo, runner: runner.use, ...(runnerVps === undefined ? {} : { runnerVps }), count, labels, buildkit: localBuilder })
    }
    return ci.sort((a, b) => a.repo.localeCompare(b.repo))
}

const runnerCharge = (policy: RunnerPolicy, ci: readonly CiPlacement[]): PlacementResources => {
    const count = ci.reduce((n, item) => n + item.count, 0)
    if (count === 0) return zero
    // One shared runner image has one keepDisk allowance, even for several repositories.
    const caps = capsFor(policy, count)
    return { cpus: caps.cpus, memoryGiB: caps.memoryMb / 1024, diskGiB: caps.diskMb / 1024 }
}

const hostCharge = (spec: VpsSpec, overhead: CpuMemory): PlacementResources => {
    const diskGiB = Object.values(spec.platforms).reduce((disk, p) => disk + (p.kind === "k3s" ? p.size.diskGiB : 0), spec.resources.reserve.diskGiB)
    return { ...overhead, diskGiB }
}

const guestCharge = (guests: readonly Guest[]): PlacementResources =>
    guests.reduce((used, { size }) => sum(used, { cpus: size.vcpu, memoryGiB: size.memoryGiB, diskGiB: size.diskGiB }), zero)

const overages = (budget: Budget, policy: RunnerPolicy, besideApps: boolean): string[] => {
    const { spare, runners, total } = budget
    const reasons: string[] = []
    if (spare.cpus < 0) reasons.push(`CPU requests exceed capacity by ${String(-spare.cpus)} threads`)
    if (spare.memoryGiB < 0) reasons.push(`Memory requests exceed capacity by ${String(-spare.memoryGiB)} GiB`)
    const allowed = allowance(policy, { totalMb: total.memoryGiB * 1024, cpus: total.cpus, appStacks: [] }, besideApps ? ["app-host"] : [])
    if (runners.memoryGiB > 0 && runners.memoryGiB * 1024 > allowed.memoryMb) reasons.push(`Runner memory exceeds the policy allowance of ${String(allowed.memoryMb / 1024)} GiB`)
    return reasons
}

/** Project the selected app declarations and any additional reservations onto one VPS without connecting to it. */
export const planVpsPlacement = (id: string, spec: VpsSpec, apps: readonly AppPlacement[], reserved: PlacementResources = zero): VpsPlacementPlan => {
    if (![reserved.cpus, reserved.memoryGiB, reserved.diskGiB].every((n) => Number.isFinite(n) && n >= 0)) throw new Refusal("VPS_INSTALL_INVALID", "Additional reservations require nonnegative CPU, memory and disk amounts")
    const { stacks, overhead, uses } = resolveVpsAddons(spec)
    const policy = loadVpsPolicy().runner
    const guests = collectGuests(id, spec, apps)
    const ci = collectCi(id, apps, guests, uses)
    const total = { cpus: spec.resources.cpuThreads, memoryGiB: spec.resources.memoryGiB }
    const host = hostCharge(spec, overhead)
    const runners = runnerCharge(policy, ci)
    const appGuests = guestCharge(guests)
    const spent = [host, runners, appGuests, reserved].reduce((used, charge) => sum(used, charge), zero)
    const spare = { cpus: Number((total.cpus - spent.cpus).toFixed(9)), memoryGiB: Number((total.memoryGiB - spent.memoryGiB).toFixed(9)) }
    const budget = { total, host, runners, reserved, apps: appGuests, spent, spare }
    const reasons = overages(budget, policy, guests.length > 0)
    const limitations = [
        "Only supplied declarations and additional reservations are counted. Check omitted apps, VM ownership and available resources on the host before provisioning.",
        "Disk includes VM sizes, runner storage and reserves. Actual disk capacity, volumes and caches are unverified.",
    ]
    return { id, status: reasons.length === 0 ? "FITS" : "OVER_BUDGET", stacks, ci, guests, budget, reasons, limitations }
}
