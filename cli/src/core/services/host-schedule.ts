import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureTool, headline, runTool } from "../../shared/exec.js"
import { mainCheckoutOf, runtimeRoot } from "../../shared/state/ledger.js"
import { expandArgv, hostInstall, hostUninstall, listScheduledTasks, mainScript, planSchedule, scheduleState } from "./host.js"
import type { HostService, Launcher } from "./host.js"
import type { HostRoles, Placement } from "./host-roles.js"

/**
 * The jobs a role registers with this machine's own scheduler (ops/host-roles.yaml `via: host-schedule`): one adapter per scheduler, the Windows
 * Task Scheduler (the hidden launcher of services/host.ts) and systemd user timers. A job runs this Node and this CLI's main.js by their full paths,
 * never a `starci` shim, and is refused when either is not there to run.
 */

/** A placement of the catalog that is a job of this machine. */
export type SchedulePlacement = Extract<Placement, { via: "host-schedule" }>

/** Where a job stands in this machine's scheduler. */
export interface JobState {
    readonly state: "installed" | "absent" | "disabled" | "differs" | "unreadable"
    readonly evidence: string
}

interface Scheduler {
    readonly state: (job: HostService, cwd: string) => Promise<JobState>
    readonly install: (job: HostService, cwd: string) => Promise<string>
    readonly remove: (job: HostService, cwd: string) => Promise<string>
}

const SOURCE = "starci host up from ops/host-roles.yaml"

const windows: Scheduler = {
    state: async (job, cwd) => scheduleState(planSchedule(job, SOURCE), await listScheduledTasks(cwd)),
    install: async (job, cwd) => (await hostInstall([job], cwd, false, "win32", SOURCE)).map((one) => `scheduled task ${one.evidence} ${one.outcome}`).join(", "),
    remove: async (job, cwd) => (await hostUninstall([job], cwd, false, "win32")).map((one) => `${one.outcome}: ${one.evidence}`).join(", "),
}

/** A token inside a double-quoted systemd value: `%` and `$` are expansions there, and a line break ends the line. */
const unitToken = (token: string): string => {
    if (/[\r\n]/.test(token)) throw new Refusal("HOST_ARGV_UNQUOTABLE", "a unit cannot carry a line break")
    return `"${token.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")}"`
}

/** The systemd user units of a job: a oneshot service and its timer, which catches up at the next start after a missed time (Persistent). */
export const planTimer = (job: HostService, folder: string, path: string): Launcher[] => {
    if (job.install.kind !== "schedule" || job.install.everyMinutes === undefined) throw new Refusal("HOST_NO_SCHEDULE", `${job.id} names no interval, which a timer needs`)
    const schedule = job.install
    if (job.install.everyMinutes !== 60) throw new Refusal("HOST_NO_SCHEDULE", `${job.id}: a timer runs every 60 minutes, not ${String(job.install.everyMinutes)}`)
    const env = { PATH: path, ...schedule.env }
    const service = [
        `# ${SOURCE}`,
        "[Unit]",
        `Description=${schedule.name}`,
        "",
        "[Service]",
        "Type=oneshot",
        `WorkingDirectory=${runtimeRoot().replaceAll("%", "%%")}`,
        ...Object.entries(env).map(([key, value]) => `Environment=${unitToken(`${key}=${value}`)}`),
        `ExecStart=${expandArgv(schedule.argv).map((token) => unitToken(token.replaceAll("$", "$$$$"))).join(" ")}`,
        "",
    ]
    const timer = [`# ${SOURCE}`, "[Unit]", `Description=${schedule.name}`, "", "[Timer]", "OnCalendar=hourly", "Persistent=true", "", "[Install]", "WantedBy=timers.target", ""]
    return [
        { path: join(folder, `starci-${job.id}.service`), content: service.join("\n") },
        { path: join(folder, `starci-${job.id}.timer`), content: timer.join("\n") },
    ]
}

const unitFolder = (): string => join(process.env.XDG_CONFIG_HOME === undefined || process.env.XDG_CONFIG_HOME === "" ? join(homedir(), ".config") : process.env.XDG_CONFIG_HOME, "systemd", "user")

const systemctl = async (args: readonly string[], cwd: string): Promise<void> => {
    await runTool("systemctl", ["--user", ...args], cwd, { timeoutMs: 60_000 })
}

/** The PATH is the installing person's, so it is not compared: another shell's PATH is no drift. */
const withoutPath = (content: string): string => content.replace(/^Environment="PATH=.*\n/m, "")

const systemd: Scheduler = {
    state: async (job, cwd) => {
        const units = planTimer(job, unitFolder(), "")
        const timer = `starci-${job.id}.timer`
        if (!units.some((unit) => existsSync(unit.path))) return { state: "absent", evidence: `no systemd user timer ${timer}` }
        const stale = units.find((unit) => !existsSync(unit.path) || withoutPath(readFileSync(unit.path, "utf8")) !== withoutPath(unit.content))
        if (stale !== undefined) return { state: "differs", evidence: `${stale.path} is missing or not what the harness writes now` }
        const active = await captureTool("systemctl", ["--user", "is-active", timer], cwd, { timeoutMs: 60_000 })
        return active.stdout === "active" ? { state: "installed", evidence: `systemd user timer ${timer} is active` } : { state: "disabled", evidence: `${timer} is ${active.stdout || headline(active.stderr) || "not active"}` }
    },
    install: async (job, cwd) => {
        const folder = unitFolder()
        mkdirSync(folder, { recursive: true })
        for (const unit of planTimer(job, folder, process.env.PATH ?? "")) writeFileSync(unit.path, unit.content)
        await systemctl(["daemon-reload"], cwd)
        await systemctl(["enable", "--now", `starci-${job.id}.timer`], cwd)
        return `systemd user timer starci-${job.id}.timer enabled (it runs while nobody is logged in only after: loginctl enable-linger)`
    },
    remove: async (job, cwd) => {
        const units = planTimer(job, unitFolder(), "")
        if (!units.some((unit) => existsSync(unit.path))) return `absent: no systemd user timer starci-${job.id}.timer`
        await systemctl(["disable", "--now", `starci-${job.id}.timer`], cwd)
        for (const unit of units) rmSync(unit.path, { force: true })
        await systemctl(["daemon-reload"], cwd)
        return `uninstalled: systemd user timer starci-${job.id}.timer`
    },
}

const schedulerOf = (platform: string = process.platform): Scheduler => {
    if (platform === "win32") return windows
    if (platform === "linux") return systemd
    throw new Refusal("HOST_INSTALL_UNSUPPORTED", `scheduling on ${platform} is not built`)
}

/** The job of a placement as a host service with a schedule; its id is the service's, dashed. */
export const jobOf = (id: string, placement: SchedulePlacement): HostService => ({ id: id.replaceAll(".", "-"), summary: placement.schedule.name, platform: "any", install: placement.schedule, requires: [] })

/** The names of the jobs the catalog registers, so the report of the host knows them as the harness's own. */
export const scheduleNames = (catalog: HostRoles): string[] =>
    Object.values(catalog.roles).flatMap((role) => Object.values(role.services).flatMap((service) => (service.on.local?.via === "host-schedule" ? [service.on.local.schedule.name] : [])))

/** Reads where a job stands; changes nothing. */
export const jobState = async (id: string, placement: SchedulePlacement, cwd: string): Promise<JobState> => {
    try {
        return await schedulerOf().state(jobOf(id, placement), cwd)
    } catch (error: unknown) {
        return { state: "unreadable", evidence: error instanceof Error ? error.message : String(error) }
    }
}

/**
 * The road a job runs by: this Node and this CLI's main.js, both on disk, in the harness's main checkout or an installed package. A lane worktree
 * is refused, since it is removed after it lands.
 */
export const requireRoad = (node: string = process.execPath, script: string = mainScript(), root: string = runtimeRoot()): void => {
    const missing = [node, script].filter((path) => !existsSync(path))
    if (missing.length > 0) throw new Refusal("HOST_JOB_NO_ROAD", `the job would run ${missing.join(" and ")}, which is not there; nothing is installed`)
    const main = mainCheckoutOf(root)
    if (main !== root) throw new Refusal("HOST_JOB_NO_ROAD", `${root} is a lane, which is removed after it lands; install the job with the CLI of ${main}`)
}

/** Registers a job, replacing the one of the same name. */
export const installJob = async (id: string, placement: SchedulePlacement, cwd: string): Promise<string> => {
    requireRoad()
    return schedulerOf().install(jobOf(id, placement), cwd)
}

/** Removes a job and its launchers; one that is not there is left so. */
export const removeJob = async (id: string, placement: SchedulePlacement, cwd: string): Promise<string> => schedulerOf().remove(jobOf(id, placement), cwd)
