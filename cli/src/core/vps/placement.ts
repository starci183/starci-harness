import { resolve } from "node:path"
import { placementPath, readAppPlacement, readPlacement } from "../infra/placement-files.js"
import { planVpsPlacement } from "../infra/placement-plan.js"
import { UsageError } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { READERS } from "./shared.js"

type Plan = ReturnType<typeof planVpsPlacement>

const outside = (arg: string | undefined): Parameters<typeof planVpsPlacement>[3] => {
    if (arg === undefined) return undefined
    const values = arg.split(",")
    if (values.length !== 3 || values.some((s) => !/^\d+(?:\.\d+)?$/.test(s) || !Number.isFinite(Number(s)))) throw new UsageError("--reserved takes cpus,memoryGiB,diskGiB for workloads outside these declarations")
    return { cpus: Number(values[0]), memoryGiB: Number(values[1]), diskGiB: Number(values[2]) }
}

const summary = (p: Plan): string => {
    const { total, spent, spare } = p.budget
    return [
        `vps plan ${p.id} — ${p.status} (declarations only, no server access)`,
        `  file ${placementPath(p.id)}`,
        ...p.stacks.map((s) => `  addon ${s.name} (${s.use}) on ${s.on}`),
        ...p.ci.map((c) => `  CI ${c.repo} ${c.runner} x${String(c.count)} ${c.labels.join(",")}${c.buildkit ? " + BuildKit" : ""}`),
        ...p.guests.flatMap((guest) => [
            `  VM ${guest.name} for ${guest.repo}: ${String(guest.size.vcpu)} vCPU, ${String(guest.size.memoryGiB)} GiB RAM, ${String(guest.size.diskGiB)} GiB disk`,
            ...guest.units.map((unit) => `    ${unit.unit} -> ${unit.namespace}${unit.pending ? " [pending]" : ""}`),
        ]),
        `  CPU ${String(spent.cpus)}/${String(total.cpus)} (${String(spare.cpus)} left), RAM ${String(spent.memoryGiB)}/${String(total.memoryGiB)} GiB (${String(spare.memoryGiB)} left), disk requested ${String(spent.diskGiB)} GiB`,
        ...p.reasons.map((line) => `  BLOCKED: ${line}`),
        ...p.limitations.map((line) => `  ${line}`),
    ].join("\n")
}

export const vpsPlanVerb = defineVerb({
    path: ["vps", "plan"],
    summary: "offline: validate .config/vps/<id>.yaml and the supplied app checkouts, show addon placement, runners, private k3s VMs and capacity. Exit 1 over budget. No provisioning, credentials or network",
    effect: "read",
    judges: true,
    roles: READERS,
    schema: "starci/vps-plan",
    flags: {
        id: { kind: "string", positional: true, required: true, summary: "the id from the local VPS filename" },
        app: { kind: "list", summary: "app repository root, repeat for each participating project. Without --app only shared infrastructure counts" },
        reserved: { kind: "string", summary: "additional resources already committed to other workloads, in cpus,memoryGiB,diskGiB order" },
    },
    run: (context, flags): Promise<VerbResult<Plan>> => {
        const spec = readPlacement(flags.id)
        const apps = flags.app.map((app) => readAppPlacement(context.cwd, app))
        const plan = planVpsPlacement(flags.id, spec, apps, outside(flags.reserved))
        return Promise.resolve({ data: plan, message: summary(plan), exitCode: plan.status === "FITS" ? 0 : 1 })
    },
})
