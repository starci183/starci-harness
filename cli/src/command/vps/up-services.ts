import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { stateBase } from "../../shared/state/ledger.js"
import { configDir } from "../../core/services/machines.js"
import { lookupSecret, secretHome } from "../../core/config/secret-env.js"
import { runSteps, sessionFor } from "../../core/infra/fleet.js"
import type { StepOutcome } from "../../core/infra/fleet.js"
import type { DesiredFile } from "../../core/infra/drift.js"
import { withPrivateDir } from "../../core/infra/local.js"
import { loadMonitorComponents, selectComponents } from "../../core/infra/monitor.js"
import { inventoryDir, loadServer, loadVpsPolicy, locateFleetInfra } from "../../core/infra/policy.js"
import type { ManagedServer, VpsPolicy } from "../../core/infra/policy.js"
import { ownerStore, requireKey } from "../../core/infra/sealed.js"
import type { SealedStore } from "../../core/infra/sealed.js"
import {
    capacityScript,
    chooseModel,
    judgeCapacity,
    loadService,
    megabytes,
    readCapacity,
    renderService,
    selectServiceComponents,
    serviceBudget,
    serviceDesiredFiles,
    serviceDownPlan,
    serviceImages,
    serviceNames,
    serviceStatusScript,
    serviceUpPlan,
    SERVICE_KEY,
} from "../../core/infra/services.js"
import type { Keep, Measured, RunningShared, ServiceTarget, SharedService } from "../../core/infra/services.js"
import type { SshSession } from "../../core/infra/ssh.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { isUnitId } from "../../shared/stack-units.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbContext, VerbResult } from "../../shared/verb.js"
import type { MachineRestart } from "../../core/host/machine.js"
import { runHfs } from "../../core/app/hfs.js"
import { localSession } from "./up-monitor.js"
import { EXECUTE, OWNER, planResult, requireAction } from "../../core/vps/shared.js"
import type { VpsData } from "../../core/vps/shared.js"

/** The sealed file of the local swarm's shared-service keys: `.config/vps/services/local.enc.yaml`, never tracked. */
const localSealedFile = (): string => join(configDir(), "vps", "services", "local.enc.yaml")

/** The policy, the catalog entry and where it runs, for one run of the verb. */
interface Scope {
    readonly infraDir: string
    readonly policy: VpsPolicy
    readonly service: SharedService
    readonly server: ManagedServer | undefined
    readonly target: ServiceTarget
}

const scopeOf = (id: string | undefined, local: boolean, name: string): Scope => {
    if (local === (id !== undefined)) throw new UsageError("starci vps service takes a server id or --local, one of them")
    const infraDir = locateFleetInfra()
    const policy = loadVpsPolicy(infraDir)
    const server = id === undefined ? undefined : loadServer(policy, id, inventoryDir(policy))
    return { infraDir, policy, service: loadService(policy, infraDir, name), server, target: server === undefined ? { kind: "local" } : { kind: "server", server } }
}

const keepOf = (policy: VpsPolicy): Keep => ({ memoryMb: megabytes(policy.services.capacity.keepMemory), cpus: policy.services.capacity.keepCpus, diskMb: megabytes(policy.services.capacity.keepDisk) })

/**
 * The other shared stacks that run on the box: every other catalog service whose stack exists, with the components and model its server file
 * chooses, and the monitoring and CI stacks with their components; each counted by its memory limits and CPU reservations.
 */
const othersOf = (scope: Scope, measured: Measured): RunningShared[] => {
    const services = serviceNames(scope.policy, scope.infraDir).filter((name) => name !== scope.service.name).map((name) => loadService(scope.policy, scope.infraDir, name)).filter((other) => measured.stacks.includes(other.stack)).map((other): RunningShared => {
        const choice = scope.server?.services?.[other.name]
        const budget = serviceBudget(other, selectServiceComponents(other, choice?.components), chooseModel(other, choice?.model, true))
        return { stack: other.stack, memoryMb: budget.memoryMb, reserveCpus: budget.reserveCpus }
    })
    const stacks = (["monitor", "ci"] as const).filter((kind) => measured.stacks.includes(scope.policy[kind].stack)).map((kind): RunningShared => {
        const components = loadMonitorComponents(scope.policy, scope.infraDir, kind)
        const selected = selectComponents(components, kind === "monitor" ? scope.server?.monitor?.components : undefined)
        const memoryMb = selected.reduce((total, name) => total + megabytes(components[name]?.resources.memory ?? "0M"), 0)
        const reserveCpus = Math.round(selected.reduce((total, name) => total + Number(components[name]?.resources.reserveCpus ?? "0"), 0) * 100) / 100
        return { stack: scope.policy[kind].stack, memoryMb, reserveCpus }
    })
    return [...services, ...stacks]
}

/** Runs the read-only capacity probe in a session and reads it. */
const measure = async (scope: Scope, session: SshSession, probeImage: string): Promise<Measured> => {
    const run = await session.run({ script: capacityScript(scope.target, probeImage), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
    if (run.exitCode !== 0) throw new Refusal("VPS_SERVICE_CAPACITY_UNREAD", `the capacity probe failed (exit ${String(run.exitCode)}); nothing was changed`)
    return readCapacity(run.stdout)
}

/**
 * The gate's key: the one sealed in the server's <id>.enc.yaml (or the local file); on the first run made here (32 random bytes), or taken once from
 * the harness secret loader with --key-from-host, then sealed. A sealed key is never replaced by a run; the value is never printed.
 */
const keyOf = (store: SealedStore, file: string, service: SharedService, fromHost: string | undefined): string => {
    const sealed = existsSync(file) ? store.open(file) : {}
    const held = sealed[service.key.sealed] ?? ""
    if (held !== "") {
        if (fromHost !== undefined && lookupSecret(fromHost)?.value !== held) throw new Refusal("VPS_SERVICE_KEY_SEALED", `${file} already seals the key of ${service.name} (${service.key.sealed}) and ${fromHost} is another value; a run never replaces a sealed key. Rotation is the owner's: remove ${service.key.sealed} from the file, run up again, then grant every app again`)
        return held
    }
    let value: string
    if (fromHost === undefined) value = randomBytes(32).toString("base64url")
    else {
        const found = lookupSecret(fromHost)?.value
        if (found === undefined) throw new Refusal("VPS_SERVICE_KEY_MISSING", `${fromHost} is not set; ${secretHome(fromHost)}`)
        value = found
    }
    mkdirSync(dirname(file), { recursive: true })
    store.write(file, { [service.key.sealed]: value })
    return value
}

/** The app a grant names: an existing folder that holds `.starcistacks`. */
const appRoot = (path: string): string => {
    const root = resolve(path)
    if (!existsSync(join(root, ".starcistacks"))) throw new Refusal("VPS_SERVICE_GRANT_APP", `${root} holds no .starcistacks: --app names the app's root`)
    return root
}

interface UpFlags { readonly with: readonly string[]; readonly without: readonly string[]; readonly "acknowledge-reindex": boolean; readonly "key-from-host"?: string | undefined; readonly execute: boolean }

/** What `service up` renders: the components, the model, the budget, the images, the files under `base` and the plan; nothing is written. */
const renderUp = (scope: Scope, flags: Pick<UpFlags, "with" | "without" | "acknowledge-reindex">) => {
    const { service, server, target } = scope
    const choice = server?.services?.[service.name]
    const toggles = { ...(choice?.components ?? {}), ...Object.fromEntries(flags.with.map((name) => [name, true])), ...Object.fromEntries(flags.without.map((name) => [name, false])) }
    const selected = selectServiceComponents(service, toggles)
    const model = chooseModel(service, choice?.model, flags["acknowledge-reindex"])
    const budget = serviceBudget(service, selected, model)
    const images = serviceImages(service, selected, scope.infraDir)
    const render = renderService(service, selected, images, model)
    const base = target.kind === "local" ? join(stateBase(), "services", service.name, "stack").replaceAll("\\", "/") : `/opt/starci/services/${service.name}`
    return { selected, model, budget, images, render, base, plan: serviceUpPlan(service, target, render, budget, model, base) }
}

/**
 * The files `vps service up <id> --service <name>` (no toggles, the pinned model) writes on the server before it redeploys, rendered and never
 * written: `host up --host` compares them with the server's for its config drift (core/infra/drift.ts).
 */
export const serviceDesired = (infraDir: string, id: string, name: string): DesiredFile[] => {
    const policy = loadVpsPolicy(infraDir)
    const server = loadServer(policy, id, inventoryDir(policy))
    const scope: Scope = { infraDir, policy, service: loadService(policy, infraDir, name), server, target: { kind: "server", server } }
    const { render, base } = renderUp(scope, { with: [], without: [], "acknowledge-reindex": false })
    return serviceDesiredFiles(scope.service, render, base)
}

/** `service up`: plan, capacity, key, steps. */
const up = async (scope: Scope, flags: UpFlags, progress: (line: string) => void): Promise<VerbResult<VpsData>> => {
    const { service, server, target } = scope
    const { selected, model, budget, images, render, plan } = renderUp(scope, flags)
    // The capacity probe runs in a throwaway container of the lightest image of the service on the local swarm.
    const probeImage = Object.entries(images).map(([name, image]) => ({ image, mb: megabytes(service.components[name]?.resources.memory ?? "0M") })).sort((left, right) => left.mb - right.mb)[0]?.image ?? ""
    const data = { service: service.name, components: selected, budget, model: model === null ? null : { id: model.id, name: model.variant.name, digest: model.variant.digest, reindex: model.reindex } }
    const capacity = async (session: SshSession): Promise<string[]> => {
        const measured = await measure(scope, session, probeImage)
        return judgeCapacity(service, budget, measured, othersOf(scope, measured), keepOf(scope.policy))
    }
    if (!flags.execute) {
        const lines = target.kind === "local" ? await capacity(localSession()) : ["  note: the capacity of the server is measured before the first step of --execute; a service that does not fit is refused there (VPS_SERVICE_CAPACITY)"]
        const result = planResult(plan, undefined, lines)
        return { ...result, data: { ...result.data, ...data } }
    }
    const store = await ownerStore()
    const key = render.keyed ? keyOf(store, server?.sealedFile ?? localSealedFile(), service, flags["key-from-host"]) : undefined
    const session = server === undefined ? localSession() : await sessionFor(scope.policy, server, store)
    let outcomes: StepOutcome[]
    let lines: string[]
    try {
        lines = await capacity(session)
        for (const line of lines) progress(line.trim())
        outcomes = await runSteps(scope.policy, session, plan.steps, key === undefined ? {} : { [SERVICE_KEY]: key }, progress)
    } finally {
        session.close()
    }
    const result = planResult(plan, outcomes, lines)
    return { ...result, data: { ...result.data, ...data } }
}

/** `service status`: the read-only state of the stack, its model line and its network. */
const status = async (scope: Scope): Promise<VerbResult<VpsData>> => {
    const session = scope.server === undefined ? localSession() : await sessionFor(scope.policy, scope.server, await ownerStore())
    try {
        const run = await session.run({ script: serviceStatusScript(scope.service), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
        if (run.exitCode !== 0) throw new Refusal("VPS_SERVICE_STATUS", `the status probe of ${scope.service.name} failed (exit ${String(run.exitCode)})`)
        const lines = run.stdout.trim().split(/\r?\n/).filter((line) => line !== "")
        const where = scope.server?.id ?? "local"
        return { data: { service: scope.service.name, stack: scope.service.stack, lines }, message: [`service status ${scope.service.name} ${where}:`, ...lines.map((line) => `  ${line}`)].join("\n") }
    } finally {
        session.close()
    }
}

interface GrantFlags { readonly app?: string | undefined; readonly env?: string | undefined; readonly member?: string | undefined; readonly key?: string | undefined; readonly execute: boolean }

/**
 * `service grant`: seals the gate's key into one app environment's member through `starci app secret set` (PROJECT-STACKS-5), the copy its opt-in
 * `environments.<env>/<stack>.services.<name>` grants to its consumers. Reaches no server: the key is opened from the sealed file `up` wrote.
 */
const grant = async (scope: Scope, flags: GrantFlags, context: VerbContext): Promise<VerbResult<VpsData>> => {
    if (flags.app === undefined || flags.env === undefined) throw new UsageError("starci vps service grant takes --app <path> and --env <env>")
    if (!isUnitId(flags.env)) throw new UsageError(`--env ${flags.env} is no unit: name one as <env>/<stack> (dev, staging or prod, then the stack)`)
    const root = appRoot(flags.app)
    const member = flags.member ?? scope.service.app.member
    const key = flags.key ?? scope.service.app.key
    if (!/^[a-z][a-z0-9-]*$/.test(member) || !/^[A-Z][A-Z0-9_]*$/.test(key)) throw new UsageError("--member is a member name (ai) and --key a KEY name (EMBEDDINGS_API_KEY)")
    const file = scope.server?.sealedFile ?? localSealedFile()
    const step = `seal the key of ${scope.service.name} (${file}, ${scope.service.key.sealed}) as ${key} of ${root}/.starcistacks/${flags.env}/secrets/${member}.enc.yaml through starci app secret set`
    const optIn = `environments.${flags.env}.services.${scope.service.name}: {member: ${member}${key === scope.service.app.key ? "" : `, key: ${key}`}}`
    if (!flags.execute) return { data: { service: scope.service.name, app: root, env: flags.env, member, key, execute: false }, message: [`service grant ${scope.service.name}: dry run (add --execute to apply)`, `  1. ${step}`, `  note: the environment opts in with ${optIn}`].join("\n") }
    const store = await ownerStore()
    if (!existsSync(file)) throw new Refusal("VPS_SERVICE_KEY_MISSING", `${file} does not exist: run starci vps service up ${scope.server?.id ?? "--local"} --service ${scope.service.name} --execute first`)
    const value = requireKey(store.open(file), scope.service.key.sealed, file)
    const sealed = await withPrivateDir(async (dir) => {
        writeFileSync(join(dir, key), value, { mode: 0o600 })
        return runHfs({ ...context, cwd: root, treeRoot: root }, "secret", ["set", "--env", flags.env ?? "", member, key, "--from-file", `${key}=${join(dir, key)}`], false)
    })
    const failed = sealed.exitCode !== undefined && sealed.exitCode !== 0
    if (failed) throw new Refusal("VPS_SERVICE_GRANT_FAILED", `starci app secret set refused sealing ${key} into ${basename(root)} ${flags.env}/${member}; nothing else changed`)
    return { data: { service: scope.service.name, app: root, env: flags.env, member, key, execute: true }, message: [`service grant ${scope.service.name}: sealed ${key} into ${root}/.starcistacks/${flags.env}/secrets/${member}.enc.yaml`, `  note: the environment opts in with ${optIn}; commit the member with it`].join("\n") }
}

/** The lines `service restart` prints: the state, each file that differs with its changed lines, each container's limits, the step and what it touches. */
const restartLines = (done: MachineRestart): string[] => {
    const { state, step } = done
    return [
        `service restart ${done.machine} ${done.service}: ${done.execute ? "executed" : "dry run (add --execute to apply)"}`,
        `  state: ${state.state} (${state.evidence})`,
        ...(state.configDrift.length === 0 && state.drift.length === 0 ? [] : [`  drift: ${[...state.configDrift, ...state.drift].join("; ")}`]),
        ...done.files.flatMap((file) => [`  ${file.label}:`, ...file.changes.map((line) => `    ${line}`)]),
        ...done.limits.map((line) => `  ${line}`),
        ...(step === null ? ["  nothing to restart: the service already runs as its deployer renders it"] : [`  step: ${step.detail}`, `  rollback: ${step.rollback ?? "none"}`, "  recreates the container, so a build running through it is killed; the cache volume is kept"]),
        `  touches only ${done.service}: no other service, app stack, firewall or Docker setting`,
        ...(done.outcome === null ? [] : [`  outcome: ${done.outcome.outcome} (${done.outcome.detail})`]),
    ]
}

/** `service restart <id> --service <name>`: one service of a machine, through machineRestart (core/host/machine.ts). */
const restart = async (flags: { readonly id?: string | undefined; readonly service: string; readonly local: boolean; readonly execute: boolean }, context: VerbContext): Promise<VerbResult<VpsData>> => {
    if (flags.local || flags.id === undefined) throw new UsageError("starci vps service restart takes a server id: restart <id> --service <name>")
    const { machineRestart } = await import("../../core/host/machine.js")
    const done = await machineRestart(flags.id, flags.service, context, { execute: flags.execute })
    const failed = done.outcome !== null && done.outcome.outcome !== "updated"
    return { data: { ...done }, message: restartLines(done).join("\n"), ...(failed ? { exitCode: 1 } : {}) }
}

/**
 * `starci vps service up|status|down|grant <id> --service <name>` (or `--local`): an opt-in shared service of a managed server, from the catalog
 * infra/vps/services/<name>/components.yaml (the embeddings server first); `up` and `down` are dry runs until --execute, `up` refuses a service that
 * does not fit the box, and `grant` seals the service's key into an app environment.
 */
export const vpsServiceVerb = defineVerb({
    path: ["vps", "service"],
    summary: "`service restart <id> --service <name>`: re-render and restart ONE service of a server, a host-compose project its roles turn on and the harness owns (buildkit): it judges that service alone, refuses one that is not enabled, adopted, not running or not a compose project of its own, and is a dry run until --execute that reads the server read-only and prints the files that differ with their changed lines and each container's memory limits now against the rendered ones; --execute takes the host lock (one writer per host), runs that one deployer step (`compose up -d --wait`, which recreates the container only when its rendered config or image changed: a build in flight is killed, the cache volume stays), waits for its health and touches no other service. And `service up|status|down|grant <id> --service <name>` (or `--local`): an opt-in shared service of a managed server from infra/vps/services/<name>/components.yaml (embeddings: one CPU embeddings server, qwen3-embedding:4b (2560 dimensions) pinned by digest, behind a bearer-key gate), one stack per server, its components toggled, digests pinned, refused when it does not fit the measured memory, CPUs and disk; `grant` seals its key into an app environment's member; a dry run until --execute",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-service",
    flags: {
        action: { kind: "string", summary: "up | status | down | grant | restart", required: true, positional: true },
        id: { kind: "string", summary: "the server id (its .config/vps/servers/<id>.yaml); omitted with --local", positional: true },
        service: { kind: "string", summary: "the shared service, a folder of infra/vps/services (embeddings); with restart, the service of the machine's roles (buildkit or starci.buildkit)", required: true },
        local: { kind: "boolean", summary: "the swarm of this machine (Docker Desktop) instead of a server: the same stack and the same capacity check" },
        with: { kind: "list", summary: "up: a component to turn on for this run, beside the server file's services.<name>.components (repeat)" },
        without: { kind: "list", summary: "up: a component to turn off for this run (repeat)" },
        "acknowledge-reindex": { kind: "boolean", summary: "up: accept a model variant the server file chooses instead of the pinned default, which forces every app to re-embed its index" },
        "key-from-host": { kind: "string", summary: "up: take the gate's key once from this harness secret (EMBEDDINGS_API_KEY) instead of generating it; a sealed key is never replaced" },
        app: { kind: "string", summary: "grant: the app's root folder" },
        env: { kind: "string", summary: "grant: the app's unit, <env>/<stack> (its .starcistacks/<env>/<stack>)" },
        member: { kind: "string", summary: "grant: the sealed member that holds the key (default the catalog's app.member, ai)" },
        key: { kind: "string", summary: "grant: the key name in that member (default the catalog's app.key, EMBEDDINGS_API_KEY)" },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        const action = requireAction(flags.action, ["up", "status", "down", "grant", "restart"], "service")
        if (action === "restart") return restart(flags, context)
        const scope = scopeOf(flags.id, flags.local, flags.service)
        if (action === "up") return up(scope, flags, context.progress)
        if (action === "status") return status(scope)
        if (action === "grant") return grant(scope, flags, context)
        const plan = serviceDownPlan(scope.service, scope.target)
        if (!flags.execute) return planResult(plan, undefined)
        if (scope.server === undefined) {
            const session = localSession()
            try {
                return planResult(plan, await runSteps(scope.policy, session, plan.steps, {}, context.progress))
            } finally {
                session.close()
            }
        }
        const store = await ownerStore()
        const session = await sessionFor(scope.policy, scope.server, store)
        try {
            return planResult(plan, await runSteps(scope.policy, session, plan.steps, {}, context.progress))
        } finally {
            session.close()
        }
    },
})
