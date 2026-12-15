import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { stringify } from "yaml"
import { z } from "zod"
import { checkPrivate } from "../../harness/machines.js"
import { placementPath, readAppPlacement, readPlacement } from "../../harness/vps/placement-files.js"
import { planVpsPlacement } from "../../harness/vps/placement-plan.js"
import { vpsSpecSchema } from "../../harness/vps/spec.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { EXECUTE, OWNER, READERS } from "./shared.js"

type Plan = ReturnType<typeof planVpsPlacement>

/** Import only validated declarations. Credentials, execution state and other hosts stay outside this operation. */
export const vpsImportVerb = defineVerb({
    path: ["vps", "import"],
    summary: "validate one private host file from <from>/vps/<id>.yaml. With --execute create a private .config/vps/<id>.yaml without overwriting an existing file or reaching any server",
    effect: "local-write",
    roles: OWNER,
    schema: "starci/vps-import",
    flags: {
        id: { kind: "string", positional: true, required: true, summary: "VPS id from the filename" },
        from: { kind: "string", required: true, summary: "configuration folder containing vps/<id>.yaml" },
        execute: EXECUTE,
    },
    run: (context, flags): Promise<VerbResult<unknown>> => {
        const spec = readPlacement(flags.id, resolve(context.cwd, flags.from))
        const file = placementPath(flags.id)
        checkPrivate(file, dirname(dirname(dirname(file))))
        if (existsSync(file)) throw new Refusal("VPS_INSTALL_EXISTS", `${file} already exists; review the local declaration directly`)
        if (flags.execute) {
            mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
            writeFileSync(file, stringify(spec), { flag: "wx", mode: 0o600 })
        }
        return Promise.resolve({ data: { file, created: flags.execute }, message: `${flags.execute ? "created" : "would create"} ${file} from validated settings (no provisioning)` })
    },
})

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

export const vpsSchemaVerb = defineVerb({
    path: ["vps", "schema"],
    summary: "print the JSON schema of .config/vps/<id>.yaml for an editor. Use vps plan for catalog and cross-file constraints",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/vps-schema",
    flags: {},
    run: (): Promise<VerbResult<unknown>> => {
        const data = z.toJSONSchema(vpsSpecSchema, { io: "input" })
        return Promise.resolve({ data, message: JSON.stringify(data, null, 2) })
    },
})
