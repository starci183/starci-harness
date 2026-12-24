import { setTimeout as sleep } from "node:timers/promises"
import { hostStatus, loadHost, probeService, selectServices } from "../services/host.js"
import type { HostConfig } from "../services/host.js"
import { HOST_COMPOSE_ADAPTERS, hostComposeProjects, readPing } from "../services/host-compose.js"
import {
    embedBody,
    endpointsOf,
    engineLine,
    imagesOf,
    judgeParity,
    judgeRemote,
    jsonAt,
    machineScope,
    observeScript,
    readHttp,
    readObserved,
    remoteEmbedScript,
    remoteHttpScript,
    unsupported,
    vectorOf,
    withConfigDrift,
} from "../services/host-machine.js"
import type { EmbedReading, MachineScope, ModelEndpoint, Observed, Parity, ServiceState } from "../services/host-machine.js"
import { placementOf, roleService, serviceIds, stackKindOf } from "../services/host-roles.js"
import type { Placement, ServedModel } from "../services/host-roles.js"
import type { SchedulePlacement } from "../services/host-schedule.js"
import { lookupSecret } from "../config/secret-env.js"
import { configDriftScript, readConfigDrift } from "../infra/drift.js"
import type { DesiredFile } from "../infra/drift.js"
import { sessionFor } from "../infra/fleet.js"
import { loadMonitorComponents, monitorDesiredFiles } from "../infra/monitor.js"
import type { StackName } from "../infra/monitor.js"
import { edgeDesiredFiles, uiDesiredFiles } from "../infra/plan.js"
import { inventoryDir, loadServer, loadVpsPolicy, resolvePins } from "../infra/policy.js"
import type { ManagedServer, VpsPolicy } from "../infra/policy.js"
import { ownerStore } from "../infra/sealed.js"
import type { SealedStore } from "../infra/sealed.js"
import { loadService } from "../infra/services.js"
import type { SshSession } from "../infra/ssh.js"
import { Refusal } from "../../shared/errors.js"
import { headline } from "../../shared/exec.js"
import { heldLine, registeredRoots, serverAlerts, serverRecipientOf } from "../infra/alerts.js"
import { monitorRunFor } from "../../shared/infra/monitor-desired.js"
import { serviceDesired } from "../../shared/infra/desired.js"
import { judgeRunners, readRunnerObservation, runnerObserveScript, runnerSlots } from "../infra/runner.js"
import { jobState } from "../services/host-schedule.js"
import { BACKUP_SERVICE } from "../services/backup-pull.js"
import { backupBlockers, backupSummary } from "../../shared/services/backup-plan.js"
import { doctorRunners, settingsOf } from "./runners.js"

/**
 * The half of `starci vps up`, `vps restart` and `host doctor --host <name>` that reads a machine (contexts/machine/vps/role-catalog.yaml): it observes a
 * server's Docker over its login (read-only), judges each service of the machine's roles, compares what each owned running service's deployer would write
 * with the server's files (config drift, read-only) and calls one service's doctor. What changes a machine is command/vps/.
 */

/** How a run reaches a server: its policy, its managed-server view and an open session; `local` has none. */
export interface Reach {
    readonly policy: VpsPolicy
    readonly server: ManagedServer
    readonly session: SshSession
    readonly store: () => Promise<SealedStore>
}

const POLL_MS = 10_000

/** A store that opens nothing: a settings.yaml machine logs in with its key file, so its session needs no sealed login. */
const lazyStore = (): (() => Promise<SealedStore>) => {
    let opened: Promise<SealedStore> | undefined
    return () => (opened ??= ownerStore())
}

/** Opens the session of a server; `local` is never reached over ssh. */
export const openReach = async (scope: MachineScope): Promise<Reach | null> => {
    if (scope.site === "local") return null
    const policy = loadVpsPolicy(scope.infraDir)
    const server = loadServer(policy, scope.name, inventoryDir(policy))
    const store = lazyStore()
    const session = await sessionFor(policy, server, server.login === undefined ? await store() : { open: () => ({}), write: () => undefined })
    return { policy, server, session, store }
}

export const run = async (reach: Reach, script: string, secrets: Readonly<Record<string, string>> = {}): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> =>
    reach.session.run({ script, root: true, secrets, timeoutMs: reach.policy.ssh.commandTimeoutSeconds * 1000 })

/** What the server's Docker runs (one read-only probe). */
export const observe = async (reach: Reach): Promise<Observed> => {
    const answer = await run(reach, `${observeScript()}
${runnerObserveScript(reach.policy)}`)
    if (answer.exitCode !== 0) throw new Refusal("HOST_UNREACHABLE", `the read-only probe of ${reach.server.id} failed: ${headline(answer.stderr) || `exit ${String(answer.exitCode)}`}`)
    return { ...readObserved(answer.stdout), runner: readRunnerObservation(answer.stdout) }
}

/** What the database copies hold when their job is installed, else what keeps it from being installed. */
const copyNotes = async (scope: MachineScope, installed: boolean): Promise<readonly string[]> => (installed ? backupSummary(scope).lines : (await backupBlockers(scope)).map((one) => `first: ${one}`))

/** Judges a job of this machine: its place in the scheduler, and for the database copies what they hold or what keeps the job from being installed. */
const judgeJob = async (scope: MachineScope, id: string, summary: string, placement: SchedulePlacement, cwd: string): Promise<ServiceState> => {
    const job = await jobState(id, placement, cwd)
    const there = job.state === "installed" || job.state === "differs"
    const notes = id === BACKUP_SERVICE ? await copyNotes(scope, there) : []
    const missing = job.state === "unreadable" ? "unobserved" : "missing"
    return { id, summary, state: there ? "running" : missing, evidence: [job.evidence, ...notes].join("; "), kind: placement.kind, via: placement.via, found: [], drift: [], configDrift: job.state === "differs" ? [job.evidence] : [], images: [], endpoint: null }
}

/** The jobs still registered on this machine whose service no role turns on any more. */
const leftoverJobs = async (scope: MachineScope, cwd: string): Promise<string[]> => {
    if (scope.site !== "local") return []
    const left: string[] = []
    for (const id of serviceIds(scope.catalog)) {
        const placement = placementOf(scope.catalog, id, "local")
        if (placement?.via !== "host-schedule" || scope.services.includes(id)) continue
        const job = await jobState(id, placement, cwd)
        if (job.state !== "absent" && job.state !== "unreadable") left.push(id)
    }
    return left
}

/** What every service of one machine is judged against, read once. */
interface JudgeFacts {
    readonly observed: Observed | null
    /** The infra/host/services.yaml services of the local placements, checked. */
    readonly local: Awaited<ReturnType<typeof hostStatus>>["services"]
    readonly registry: ReturnType<typeof hostComposeProjects>
    readonly cwd: string
}

/** What a judged service always says of its placement. */
const placed = (id: string, summary: string, placement: Placement, images: ServiceState["images"]): Pick<ServiceState, "id" | "summary" | "kind" | "via" | "found" | "drift" | "configDrift" | "images" | "endpoint"> => ({ id, summary, kind: placement.kind, via: placement.via, found: [], drift: [], configDrift: [], images, endpoint: placement.endpoint ?? null })

/** Judges a service of this machine: a job by the scheduler, a stack by the checks of its services. */
const judgeLocal = async (scope: MachineScope, id: string, placement: Placement, facts: JudgeFacts): Promise<ServiceState> => {
    const summary = roleService(scope.catalog, id).summary
    if (placement.via === "host-schedule") return judgeJob(scope, id, summary, placement, facts.cwd)
    if (placement.via !== "host-stack") return unsupported(scope.catalog, id, scope.site)
    const mine = facts.local.filter((service) => placement.ids.includes(service.id))
    const down = mine.filter((service) => service.state !== "up" && service.state !== "other platform")
    const evidence = mine.map((service) => `${service.id} ${service.state}`).join(", ")
    const why = down.map((service) => `${service.id}: ${service.evidence}`).join("; ")
    return { ...placed(id, summary, placement, imagesOf(placement, scope.infraDir)), state: down.length === 0 ? "running" : "missing", evidence: down.length === 0 ? evidence : `${evidence}; ${why}` }
}

/** Judges a service of a server from what its Docker answered; a server that was not reached leaves it unobserved. */
const judgeServer = (scope: MachineScope, id: string, placement: Placement, facts: JudgeFacts): ServiceState => {
    const summary = roleService(scope.catalog, id).summary
    const images = imagesOf(placement, scope.infraDir)
    if (facts.observed === null) return { ...placed(id, summary, placement, images), state: "unobserved", evidence: "the server was not reached" }
    if (placement.via !== "gh-runners") return judgeRemote(id, summary, placement, images, facts.observed, facts.registry)
    const policy = loadVpsPolicy(scope.infraDir)
    const settings = settingsOf(policy, scope.catalog, scope.machine)
    return judgeRunners(summary, placement, settings, runnerSlots(policy.runner, scope.name, settings), facts.observed.runner ?? { rootless: "", runners: [] }, scope.name)
}

/** Judges every service of the machine: a server from its Docker, `local` from the infra/host/services.yaml checks of each placement's services. */
export const judgeAll = async (scope: MachineScope, observed: Observed | null, host: HostConfig, cwd: string): Promise<ServiceState[]> => {
    // One read of the infra/host/services.yaml checks for every local placement (the scheduler is listed once).
    const localIds = scope.site === "local" ? [...new Set(scope.services.flatMap((id) => {
        const placement = placementOf(scope.catalog, id, "local")
        return placement?.via === "host-stack" ? placement.ids : []
    }))] : []
    const local = localIds.length === 0 ? [] : (await hostStatus(host, selectServices(host, localIds), cwd)).services
    const facts: JudgeFacts = { observed, local, registry: hostComposeProjects(), cwd }
    const states: ServiceState[] = []
    for (const id of scope.services) {
        const placement = placementOf(scope.catalog, id, scope.site)
        if (placement === undefined) states.push(unsupported(scope.catalog, id, scope.site))
        else states.push(scope.site === "local" ? await judgeLocal(scope, id, placement, facts) : judgeServer(scope, id, placement, facts))
    }
    return states
}

/** The components a run of a stack (monitor, ci) deploys: every component of the machine's services of that stack; all other defaults turned off. */
export const stackToggles = (policy: VpsPolicy, infraDir: string, wanted: readonly string[], kind: StackName): { readonly with: string[]; readonly without: string[] } => {
    const components = loadMonitorComponents(policy, infraDir, kind)
    // A component on by `alert-bots` (the monitor bot) follows whether an app on the server has a bot ready, never forced on by vps up.
    return { with: wanted.filter((name) => components[name]?.default !== "alert-bots"), without: Object.keys(components).filter((name) => !wanted.includes(name) && components[name]?.default !== false) }
}

/** Every component of the machine's services of one stack (monitor, ci): one stack, deployed and compared as a whole. */
export const stackWanted = (scope: MachineScope, kind: StackName): string[] =>
    scope.services.flatMap((id) => {
        const placement = placementOf(scope.catalog, id, scope.site)
        return placement !== undefined && (placement.via === "vps-monitor" || placement.via === "vps-ci") && stackKindOf(placement) === kind ? placement.components : []
    })

/**
 * The files the deployer of an owned placement would write now (its own render, the one its `cmp -s` compares before it redeploys), or null when
 * it cannot tell (a host-stack service of this machine: compose up --no-recreate).
 */
const desiredFiles = (scope: MachineScope, reach: Reach, placement: Placement): DesiredFile[] | null => {
    const stack = stackKindOf(placement)
    if (stack !== undefined) {
        const toggles = stackToggles(reach.policy, scope.infraDir, stackWanted(scope, stack), stack)
        const stackRun = monitorRunFor(scope.infraDir, scope.name, { with: toggles.with, without: toggles.without, apps: [] }, stack)
        return monitorDesiredFiles(stackRun.render, stackRun.base, stack)
    }
    if (placement.via === "vps-service") return serviceDesired(scope.infraDir, scope.name, placement.name)
    if (placement.via === "vps-ui") return uiDesiredFiles(reach.policy, resolvePins(reach.policy, scope.infraDir))
    if (placement.via === "vps-edge") return edgeDesiredFiles(reach.policy, resolvePins(reach.policy, scope.infraDir))
    if (placement.via === "host-compose") return HOST_COMPOSE_ADAPTERS.get(placement.project)?.files(reach.policy, reach.server, scope.infraDir) ?? null
    return null
}

/** The comparison of one deployer's files with the server's: the drift, or why it was not compared. */
type Compared = { readonly drift: readonly string[] } | { readonly note: string }

/** Compares one placement's rendered files with the server's, read-only. */
const compareFiles = async (scope: MachineScope, reach: Reach, placement: Placement): Promise<Compared> => {
    try {
        const files = desiredFiles(scope, reach, placement)
        if (files === null || files.length === 0) return { drift: [] }
        const answer = await run(reach, configDriftScript(files))
        if (answer.exitCode !== 0) return { note: `the config drift probe failed: ${headline(answer.stderr) || `exit ${String(answer.exitCode)}`}` }
        const read = readConfigDrift(files, answer.stdout)
        return read.unread.length > 0 ? { note: `the config drift probe did not read ${read.unread.join(", ")}` } : { drift: read.drift }
    } catch (caught: unknown) {
        return { note: `config not compared: ${caught instanceof Error ? caught.message : String(caught)}` }
    }
}

/**
 * Reads the config drift of every owned running service of a server, read-only (one sha256 per file the deployer writes, vps/drift.ts); the
 * monitor services share one stack (and the ci services another) and each stack is compared once. A comparison that cannot run is noted in the evidence, never a drift.
 */
export const withConfigDrifts = async (scope: MachineScope, reach: Reach | null, states: readonly ServiceState[]): Promise<ServiceState[]> => {
    if (reach === null) return [...states]
    const compared = new Map<string, Compared>()
    const out: ServiceState[] = []
    for (const state of states) {
        const placement = placementOf(scope.catalog, state.id, scope.site)
        if (state.state !== "running" || placement === undefined) {
            out.push(state)
            continue
        }
        const key = stackKindOf(placement) ?? state.id
        const found = compared.get(key) ?? (await compareFiles(scope, reach, placement))
        compared.set(key, found)
        out.push("drift" in found ? withConfigDrift(state, found.drift) : { ...state, evidence: `${state.evidence}; ${found.note}` })
    }
    return out
}

/** The findings of a machine's services: each owned running service whose deployer would render it otherwise, or whose pinned images moved. */
const findingsOf = (services: readonly ServiceState[]): string[] =>
    services.flatMap((service) => [
        ...(service.configDrift.length === 0 ? [] : [`${service.id}: config drift: ${service.configDrift.join(", ")}`]),
        ...(service.drift.length === 0 ? [] : [`${service.id}: image drift${service.state === "adopted" ? " (adopted: reported only)" : ""}: ${service.drift.join("; ")}`]),
    ])

/** What `machineStatus` reports of one machine. */
export interface MachineStatus {
    readonly machine: string
    readonly site: "local" | "remote"
    readonly roles: readonly string[]
    readonly services: readonly ServiceState[]
    readonly engine: string | null
    readonly gaps: readonly string[]
    /** The Docker swarm state of a server (`active`, `inactive`, `unknown`); null for local and for a server that was not reached. */
    readonly swarm: string | null
    /** The config and image drift of the services, read-only: `vps up <name> --execute` updates an owned one; an adopted one is reported only. */
    readonly findings: readonly string[]
    /** The services no role turns on whose job is still registered on this machine: `vps up local --execute` removes it. */
    readonly leftovers: readonly string[]
    /** The endpoints of every served model across the machines, in the order the apps' router tries them (`starci.embed`: local, then the VPS). */
    readonly endpoints: Readonly<Record<string, readonly ModelEndpoint[]>>
    readonly reached: boolean
    readonly error: string | null
}

const GAP_STATES = new Set(["missing", "partial", "unsupported", "unbuilt", "unobserved"])

/** The endpoints of every service with a model, across all machines. */
const allEndpoints = (scope: MachineScope): Record<string, ModelEndpoint[]> =>
    Object.fromEntries(Object.entries(scope.catalog.roles).flatMap(([role, entry]) => Object.entries(entry.services).flatMap(([name, service]) => (service.model === undefined ? [] : [[`${role}.${name}`, endpointsOf(scope.catalog, scope.machines, `${role}.${name}`)]]))))

/** Reads a machine's services; changes nothing. A server that cannot be reached is reported, never refused. */
export const machineStatus = async (name: string, cwd: string): Promise<MachineStatus> => {
    const scope = machineScope(name)
    const host = loadHost(scope.infraDir)
    let reach: Reach | null = null
    let observed: Observed | null = null
    let error: string | null = null
    let services: ServiceState[]
    try {
        reach = await openReach(scope)
        if (reach !== null) observed = await observe(reach)
    } catch (caught: unknown) {
        error = caught instanceof Error ? caught.message : String(caught)
    }
    try {
        services = await withConfigDrifts(scope, observed === null ? null : reach, await judgeAll(scope, observed, host, cwd))
    } finally {
        reach?.session.close()
    }
    const gaps = services.filter((service) => GAP_STATES.has(service.state)).map((service) => `${service.id}: ${service.state}`)
    return { machine: name, site: scope.site, roles: scope.machine.roles, services, engine: engineLine(scope, scope.site === "local" ? null : observed), swarm: observed?.swarm ?? null, gaps, findings: findingsOf(services), leftovers: await leftoverJobs(scope, cwd), endpoints: allEndpoints(scope), reached: scope.site === "local" || observed !== null, error }
}

/** One service's doctor call. */
export interface DoctorCall {
    readonly id: string
    readonly ok: boolean | null
    readonly evidence: string
}

/** What `host doctor --host` found. */
export interface MachineDoctor {
    readonly machine: string
    readonly calls: readonly DoctorCall[]
    readonly parity: Readonly<Record<string, Parity>>
    /** The config and image drift found, read-only and never red: `vps up <name> --execute` updates an owned service. */
    readonly findings: readonly string[]
    readonly red: boolean
}

/** The pinned curl image for remote HTTP and embedding probes. */
const CURL_IMAGE = "curlimages/curl:8.15.0@sha256:4026b29997dc7c823b51c164b71e2b51e0fd95cce4601f78202c513d97da2922"

/** The gate key a server's embed service was sealed with (vps up), opened from its sealed file. */
const remoteEmbedKey = async (reach: Reach, infraDir: string, placement: Placement): Promise<string> => {
    if (placement.via !== "vps-service") throw new Refusal("HOST_PROBE_INVALID", "the embed probe of a server reads the key of its vps-service")
    const service = loadService(reach.policy, infraDir, placement.name)
    const store = await reach.store()
    const value = store.open(reach.server.sealedFile)[service.key.sealed] ?? ""
    if (value === "") throw new Refusal("HOST_SECRET_MISSING", `${reach.server.sealedFile} holds no ${service.key.sealed}: starci vps up ${reach.server.id} --service ${placement.name} --execute seals it`)
    return value
}

/** The embed probe on one machine: one fixed text, the vector it answers. */
const embedOn = async (scope: MachineScope, reach: Reach | null, model: ServedModel, placement: Placement): Promise<EmbedReading> => {
    try {
        if (reach === null) {
            const key = lookupSecret("EMBEDDINGS_API_KEY")?.value
            if (key === undefined) return { machine: scope.name, error: "EMBEDDINGS_API_KEY is not set (the harness .config/secret.env)" }
            const url = `${(placement.endpoint ?? "").replace(/\/$/, "")}/embeddings`
            const answer = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: embedBody(model), signal: AbortSignal.timeout(60_000) })
            const text = await answer.text()
            if (answer.status !== 200) return { machine: scope.name, error: `POST ${url} answered ${String(answer.status)}` }
            const vector = vectorOf(text)
            return typeof vector === "string" ? { machine: scope.name, error: vector } : { machine: scope.name, vector }
        }
        const key = await remoteEmbedKey(reach, scope.infraDir, placement)
        const answer = await run(reach, remoteEmbedScript(CURL_IMAGE, placement.network ?? "", placement.endpoint ?? "", model), { SERVICE_KEY: key })
        if (answer.exitCode !== 0) return { machine: scope.name, error: headline(answer.stderr) || `exit ${String(answer.exitCode)}` }
        const vector = vectorOf(answer.stdout.trim())
        return typeof vector === "string" ? { machine: scope.name, error: vector } : { machine: scope.name, vector }
    } catch (caught: unknown) {
        return { machine: scope.name, error: caught instanceof Error ? caught.message : String(caught) }
    }
}

/** The doctor call of one running service. */
const callOne = async (scope: MachineScope, reach: Reach | null, host: HostConfig, state: ServiceState, observed: Observed | null, cwd: string, readings: Map<string, EmbedReading>): Promise<DoctorCall> => {
    const placement = placementOf(scope.catalog, state.id, scope.site)
    if (placement === undefined || (state.state !== "running" && state.state !== "adopted")) return { id: state.id, ok: null, evidence: `not called: ${state.state}` }
    const probe = placement.probe
    if (probe.kind === "host") {
        const status = await hostStatus(host, selectServices(host, placement.via === "host-stack" ? placement.ids : []), cwd)
        const down = status.services.filter((service) => service.state !== "up" && service.state !== "other platform")
        return { id: state.id, ok: down.length === 0, evidence: status.services.map((service) => `${service.id}: ${service.evidence}`).join("; ") }
    }
    if (probe.kind === "replicas") {
        const mine = state.found.filter((item) => item.replicas !== null)
        const bad = mine.filter((item) => !/^(\d+)\/\1\b/.test(item.replicas ?? "") || (item.replicas ?? "").startsWith("0/"))
        if (mine.length === 0) return { id: state.id, ok: observed !== null && state.found.length > 0, evidence: state.found.length > 0 ? `containers ${state.found.map((item) => item.as).join(", ")} run` : "nothing found" }
        return { id: state.id, ok: bad.length === 0, evidence: mine.map((item) => `${item.as} ${item.replicas ?? ""}`).join(", ") }
    }
    if (placement.via === "host-schedule") {
        const copies = state.id === BACKUP_SERVICE ? backupSummary(scope) : { lines: [], warned: false }
        return { id: state.id, ok: !copies.warned, evidence: [state.evidence, ...(copies.warned ? ["a copy is too old"] : [])].join("; ") }
    }
    if (probe.kind === "hook" && placement.via === "gh-runners") {
        const answer = await doctorRunners(loadVpsPolicy(scope.infraDir), scope.catalog, scope.machine, scope.name)
        return { id: state.id, ok: answer.ok, evidence: answer.evidence }
    }
    if (probe.kind === "hook") {
        const adapter = placement.via === "host-compose" ? HOST_COMPOSE_ADAPTERS.get(placement.project) : undefined
        if (adapter === undefined || reach === null) return { id: state.id, ok: null, evidence: `no ${probe.name} ping hook is registered (HOST_SERVICE_UNBUILT)` }
        const answer = await run(reach, adapter.ping(reach.server))
        const verdict = readPing(answer.stdout)
        return { id: state.id, ok: answer.exitCode === 0 && verdict.ok, evidence: verdict.evidence }
    }
    if (probe.kind === "embed") {
        const model = roleService(scope.catalog, state.id).model
        if (model === undefined) return { id: state.id, ok: false, evidence: "the catalog pins no model for it" }
        const reading = await embedOn(scope, reach, model, placement)
        readings.set(scope.name, reading)
        if ("error" in reading) return { id: state.id, ok: false, evidence: reading.error }
        const ok = reading.vector.length === model.dimensions
        return { id: state.id, ok, evidence: `${model.name} answered a vector of ${String(reading.vector.length)} dimensions${ok ? "" : `, not ${String(model.dimensions)} (HOST_EMBED_MISMATCH)`}` }
    }
    // http
    if (reach === null) {
        const found = await probeService({ http: { url: probe.url, status: probe.status }, ...(probe.json === undefined ? {} : { json: probe.json }) }, cwd, 30)
        return { id: state.id, ok: found.up, evidence: found.evidence }
    }
    const answer = await run(reach, remoteHttpScript(CURL_IMAGE, probe.network ?? placement.network ?? "", probe.url))
    const read = readHttp(answer.stdout)
    if (read.status !== probe.status) return { id: state.id, ok: false, evidence: `GET ${probe.url} on ${probe.network ?? placement.network ?? "?"} answered ${String(read.status)}, not ${String(probe.status)}` }
    if (probe.json === undefined) return { id: state.id, ok: true, evidence: `GET ${probe.url} answered ${String(read.status)}` }
    let value: unknown
    try {
        value = jsonAt(JSON.parse(read.body), probe.json.path)
    } catch {
        value = undefined
    }
    return { id: state.id, ok: value === probe.json.equals, evidence: `GET ${probe.url}: ${probe.json.path} = ${value === undefined ? "absent" : JSON.stringify(value)}` }
}

/** The embed readings of the other machines serving a model, for the parity guard; a machine that cannot be reached is an error reading. */
const otherReadings = async (scope: MachineScope, id: string, model: ServedModel): Promise<EmbedReading[]> => {
    const others = endpointsOf(scope.catalog, scope.machines, id).filter((endpoint) => endpoint.machine !== scope.name)
    const readings: EmbedReading[] = []
    for (const endpoint of others) {
        const other = machineScope(endpoint.machine, scope.infraDir, scope.read)
        const placement = placementOf(other.catalog, id, other.site)
        if (placement === undefined) continue
        let reach: Reach | null = null
        try {
            reach = await openReach(other)
            readings.push(await embedOn(other, reach, model, placement))
        } catch (caught: unknown) {
            readings.push({ machine: endpoint.machine, error: caught instanceof Error ? caught.message : String(caught) })
        } finally {
            reach?.session.close()
        }
    }
    return readings
}

/** Which app on the server has no alert bot ready: its alerts are held (contexts/machine/monitoring/no-bot.yaml); a warning, never red. */
const alertBotsCall = (server: ManagedServer, infraDir: string): DoctorCall => {
    const alerts = serverAlerts(server.projects, registeredRoots(), serverRecipientOf(server.id, infraDir))
    const ready = alerts.bots.map((bot) => `${bot.project}/${bot.env}`)
    return { id: "monitor.alert-bots", ok: alerts.lacking.length === 0 ? true : null, evidence: `${ready.length === 0 ? "no app alert bot is ready" : `alert bots ready: ${ready.join(", ")}`}${alerts.lacking.length === 0 ? "" : `; ${heldLine(alerts) ?? ""}`}` }
}

/**
 * `host doctor --host`: one real call per running service (an embed vector of the pinned dimensions, the Grafana login page, a status API, a
 * BuildKit ping hook, each Swarm service at its replicas), then the parity of every served model across the machines that serve it.
 */
export const machineDoctor = async (name: string, cwd: string): Promise<MachineDoctor> => {
    const scope = machineScope(name)
    const host = loadHost(scope.infraDir)
    const reach = await openReach(scope)
    const calls: DoctorCall[] = []
    const readings = new Map<string, EmbedReading>()
    const parity: Record<string, Parity> = {}
    const findings: string[] = []
    try {
        const observed = reach === null ? null : await observe(reach)
        const states = await withConfigDrifts(scope, reach, await judgeAll(scope, observed, host, cwd))
        findings.push(...findingsOf(states))
        for (const state of states) calls.push(await callOne(scope, reach, host, state, observed, cwd, readings))
        if (reach !== null && scope.services.includes("monitor.alertmanager")) calls.push(alertBotsCall(reach.server, scope.infraDir))
    } finally {
        reach?.session.close()
    }
    for (const id of scope.services) {
        const model = roleService(scope.catalog, id).model
        const own = readings.get(scope.name)
        if (model === undefined || own === undefined) continue
        parity[id] = judgeParity(model, [own, ...(await otherReadings(scope, id, model))])
    }
    const red = calls.some((call) => call.ok === false) || Object.values(parity).some((entry) => entry.code !== null)
    return { machine: name, calls, parity, findings, red }
}

/** Waits until a deployed service judges running and its doctor call answers, or its wait passes. */
export const awaitHealthy = async (scope: MachineScope, reach: Reach | null, id: string, host: HostConfig, cwd: string, waitSeconds: number): Promise<DoctorCall> => {
    const deadline = Date.now() + waitSeconds * 1000
    for (;;) {
        const observed = reach === null ? null : await observe(reach).catch(() => null)
        const [state] = await judgeAll({ ...scope, services: [id] }, observed, host, cwd)
        // A job is healthy once it is registered: its first copy comes with its first run, and an old copy is the doctor's to say.
        if (state?.via === "host-schedule") return { id, ok: state.state === "running", evidence: state.evidence }
        const call = state === undefined ? { id, ok: false, evidence: "not judged" } : await callOne(scope, reach, host, state, observed, cwd, new Map())
        if (call.ok === true || Date.now() >= deadline) return call
        await sleep(POLL_MS)
    }
}
