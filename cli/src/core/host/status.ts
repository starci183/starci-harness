import { hostStatus, loadHost, selectServices } from "../services/host.js"
import { UsageError } from "../../shared/errors.js"
import type { VerbResult } from "../../shared/verb.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { HOST_FILE_FLAGS, hostFileStatus, isHostFile } from "./config.js"
import { loadHostRoles } from "../services/host-roles.js"
import { scheduleNames } from "../services/host-schedule.js"
import { machineStatus } from "./machine.js"
import type { MachineStatus } from "./machine.js"

/** The human lines of a machine's status: each service, its state and evidence, its image and config drift, the gaps, the findings and the model endpoints. */
export const describeMachine = (status: MachineStatus): string => {
    const width = Math.max(0, ...status.services.map((service) => service.id.length))
    const pad = `\n  ${" ".repeat(width)}  `
    const lines = status.services.map((service) => `  ${service.id.padEnd(width)}  ${service.state}: ${service.evidence}${service.drift.map((line) => `${pad}drift: ${line}`).join("")}${service.configDrift.map((line) => `${pad}config drift: ${line}`).join("")}`)
    const endpoints = Object.entries(status.endpoints).flatMap(([id, list]) => (list.length === 0 ? [] : [`  endpoints of ${id} (in router order): ${list.map((endpoint) => `${endpoint.machine} ${endpoint.url}`).join(", ")}`]))
    return [
        `machine ${status.machine} (${status.site}), roles ${status.roles.join(", ")}${status.reached ? "" : `: NOT REACHED (${status.error ?? "no answer"})`}`,
        ...(status.engine === null ? [] : [`  ${status.engine}`]),
        ...lines,
        status.gaps.length === 0 ? "  no gap" : `  gaps: ${status.gaps.join(", ")} (starci host up --host ${status.machine} --execute brings up what is missing)`,
        ...(status.findings.length === 0 ? [] : [`  findings: ${status.findings.join("; ")} (starci host up --host ${status.machine} --execute updates an owned service; an adopted one is reported only)`]),
        ...(status.leftovers.length === 0 ? [] : [`  leftovers: ${status.leftovers.join(", ")}: no role turns it on, its job is still registered (starci host up --host ${status.machine} --execute removes it)`]),
        ...endpoints,
    ].join("\n")
}

/** `starci host status [ids]`: every service of infra/host/services.yaml up, down or not installed, with its evidence; changes nothing. */
export const hostStatusVerb = defineVerb({
    path: ["host", "status"],
    summary: "with one argument naming a host file (.starcistacks/hosts/<host>.yaml of --dir, or --file): each platform and addon up or down with its CPU and memory against its limits, and each domain's HTTPS status; otherwise report each host service of infra/host/services.yaml (up, down, not installed) with its evidence, and the StarCi tasks the harness does not own; with --host <name>, the services that machine's roles turn on, their gaps and the model endpoints",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/host-status",
    flags: {
        ids: { kind: "rest", summary: "the services to report (default every service), or one host name whose host file exists" },
        ...HOST_FILE_FLAGS,
        stack: { kind: "string", summary: "select a stack from infra/host/services.yaml (starci includes the native monitor when installed)" },
        host: { kind: "string", summary: "a machine of settings.yaml: report each service its roles turn on (running, adopted, partial, missing, unsupported, unbuilt), its image drift and config drift (the files its deployer would write now against the server's, read-only) as findings, the gaps, and the endpoints of every served model in router order (`--json` data.endpoints, what the apps' ai-router reads)" },
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const [single] = flags.ids
        if (single !== undefined && flags.ids.length === 1 && flags.host === undefined && flags.stack === undefined && isHostFile(context.cwd, single, flags)) return hostFileStatus(context.cwd, single, flags)
        if (flags.dir !== undefined || flags.file !== undefined) throw new UsageError("--dir and --file name a host file: starci host status <host> --dir <app>")
        if (flags.host !== undefined) {
            if (flags.ids.length > 0 || flags.stack !== undefined) throw new UsageError("host status --host <name> reports the machine's role services; it takes no service ids or --stack")
            const status = await machineStatus(flags.host, context.cwd)
            return { data: status, message: describeMachine(status), ...(status.gaps.length > 0 || !status.reached ? { exitCode: 1 } : {}) }
        }
        const config = loadHost()
        const data = await hostStatus(config, selectServices(config, flags.ids, flags.stack), context.cwd, scheduleNames(loadHostRoles()))
        const width = Math.max(...data.services.map((service) => service.id.length))
        const lines = data.services.map((service) => {
            // A service judged by its schedule alone already carries the schedule's evidence as its own.
            const judgedBySchedule = service.schedule !== undefined && service.evidence.startsWith(service.schedule.evidence)
            const schedule = service.schedule === undefined || judgedBySchedule ? "" : `\n${" ".repeat(width + 2)}schedule ${service.schedule.name}: ${service.schedule.state} (${service.schedule.evidence})`
            return `${service.id.padEnd(width)}  ${service.state}: ${service.evidence}${schedule}`
        })
        const others = data.others.map((task) => `${task.kind}: ${task.name} runs ${task.command} ${task.arguments}\n  ${task.hint}`)
        return { data, message: [`host ${data.platform}, scheduler ${data.scheduler}`, ...lines, ...others].join("\n") }
    },
})
