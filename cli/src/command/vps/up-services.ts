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
import type { VerbContext, VerbResult } from "../../shared/verb.js"
import { runHfs } from "../../core/app/hfs.js"
import { localSession } from "./up-monitor.js"
import { planResult } from "../../core/vps/shared.js"
import type { VpsData } from "../../core/vps/shared.js"

/** The sealed file of the local swarm's shared-service keys: `.config/vps/services/local.enc.yaml`, never tracked. */
export const localSealedFile = (): string => join(configDir(), "vps", "services", "local.enc.yaml")

/** The policy, the catalog entry and where it runs, for one run of the verb. */
export interface Scope {
    readonly infraDir: string
    readonly policy: VpsPolicy
    readonly service: SharedService
    readonly server: ManagedServer | undefined
    readonly target: ServiceTarget
}

/** The shared service a name means on a server (its inventory file) or, with no id, on this machine's swarm. */
export const serviceScope = (id: string | undefined, name: string): Scope => {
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
        if (fromHost !== undefined && lookupSecret(fromHost)?.value !== held) throw new Refusal("VPS_SERVICE_KEY_SEALED", `${file} already seals the key of ${service.name} (${service.key.sealed}) and ${fromHost} is another value; a run never replaces a sealed key. Rotation is the owner's: remove ${service.key.sealed} from the file, run vps up again, then grant every app again`)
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

/** The flags of `vps up --service <name>` that reach a shared service. */
export interface ServiceFlags {
    readonly acknowledgeReindex: boolean
    readonly keyFromHost: string | undefined
}

/** What a run renders: the components the server file turns on, the model, the budget, the images, the files under `base` and the plan; nothing is written. */
const renderUp = (scope: Scope, acknowledgeReindex: boolean) => {
    const { service, server, target } = scope
    const choice = server?.services?.[service.name]
    const selected = selectServiceComponents(service, choice?.components ?? {})
    const model = chooseModel(service, choice?.model, acknowledgeReindex)
    const budget = serviceBudget(service, selected, model)
    const images = serviceImages(service, selected, scope.infraDir)
    const render = renderService(service, selected, images, model)
    const base = target.kind === "local" ? join(stateBase(), "services", service.name, "stack").replaceAll("\\", "/") : `/opt/starci/services/${service.name}`
    return { selected, model, budget, images, render, base, plan: serviceUpPlan(service, target, render, budget, model, base) }
}

/**
 * The files a run of the shared service writes on the server before it redeploys, rendered and never written: `vps up` compares them with the
 * server's for its config drift (core/infra/drift.ts).
 */
export const serviceDesired = (infraDir: string, id: string, name: string, acknowledgeReindex = false): DesiredFile[] => {
    const policy = loadVpsPolicy(infraDir)
    const server = loadServer(policy, id, inventoryDir(policy))
    const scope: Scope = { infraDir, policy, service: loadService(policy, infraDir, name), server, target: { kind: "server", server } }
    const { render, base } = renderUp(scope, acknowledgeReindex)
    return serviceDesiredFiles(scope.service, render, base)
}

/** Deploys one shared service: plan, capacity, key, steps. */
export const upService = async (scope: Scope, flags: ServiceFlags, execute: boolean, progress: (line: string) => void): Promise<VerbResult<VpsData>> => {
    const { service, server, target } = scope
    const { selected, model, budget, images, render, plan } = renderUp(scope, flags.acknowledgeReindex)
    // The capacity probe runs in a throwaway container of the lightest image of the service on the local swarm.
    const probeImage = Object.entries(images).map(([name, image]) => ({ image, mb: megabytes(service.components[name]?.resources.memory ?? "0M") })).sort((left, right) => left.mb - right.mb)[0]?.image ?? ""
    const data = { service: service.name, components: selected, budget, model: model === null ? null : { id: model.id, name: model.variant.name, digest: model.variant.digest, reindex: model.reindex } }
    const capacity = async (session: SshSession): Promise<string[]> => {
        const measured = await measure(scope, session, probeImage)
        return judgeCapacity(service, budget, measured, othersOf(scope, measured), keepOf(scope.policy))
    }
    if (!execute) {
        const lines = target.kind === "local" ? await capacity(localSession()) : ["  note: the capacity of the server is measured before the first step of --execute; a service that does not fit is refused there (VPS_SERVICE_CAPACITY)"]
        const result = planResult(plan, undefined, lines)
        return { ...result, data: { ...result.data, ...data } }
    }
    const store = await ownerStore()
    const key = render.keyed ? keyOf(store, server?.sealedFile ?? localSealedFile(), service, flags.keyFromHost) : undefined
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

/** The read-only state of one shared service's stack, its model line and its network, for `vps doctor`. */
export const serviceStatusLines = async (scope: Scope, session: SshSession): Promise<string[]> => {
    const run = await session.run({ script: serviceStatusScript(scope.service), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
    if (run.exitCode !== 0) throw new Refusal("VPS_SERVICE_STATUS", `the status probe of ${scope.service.name} failed (exit ${String(run.exitCode)})`)
    return run.stdout.trim().split(/\r?\n/).filter((line) => line !== "")
}

export interface GrantFlags { readonly app?: string | undefined; readonly env?: string | undefined; readonly member?: string | undefined; readonly key?: string | undefined; readonly execute: boolean }

/**
 * `vps grant <id> --service <name>`: seals the gate's key into one app environment's member through `starci app secret set` (contexts/project/secrets/sealed-form.yaml), the copy
 * its opt-in `environments.<env>/<stack>.services.<name>` grants to its consumers. Reaches no server: the key is opened from the sealed file `vps up` wrote.
 */
export const grantService = async (scope: Scope, flags: GrantFlags, context: VerbContext): Promise<VerbResult<VpsData>> => {
    if (flags.app === undefined || flags.env === undefined) throw new UsageError("starci vps grant <id> --service <name> takes --app <path> and --env <env>")
    if (!isUnitId(flags.env)) throw new UsageError(`--env ${flags.env} is no unit: name one as <env>/<stack> (dev, staging or prod, then the stack)`)
    const root = appRoot(flags.app)
    const member = flags.member ?? scope.service.app.member
    const key = flags.key ?? scope.service.app.key
    if (!/^[a-z][a-z0-9-]*$/.test(member) || !/^[A-Z][A-Z0-9_]*$/.test(key)) throw new UsageError("--member is a member name (ai) and --key a KEY name (EMBEDDINGS_API_KEY)")
    const file = scope.server?.sealedFile ?? localSealedFile()
    const step = `seal the key of ${scope.service.name} (${file}, ${scope.service.key.sealed}) as ${key} of ${root}/.starcistacks/${flags.env}/secrets/${member}.enc.yaml through starci app secret set`
    const ownKey = key === scope.service.app.key ? "" : `, key: ${key}`
    const optIn = `environments.${flags.env}.services.${scope.service.name}: {member: ${member}${ownKey}}`
    if (!flags.execute) return { data: { service: scope.service.name, app: root, env: flags.env, member, key, execute: false }, message: [`grant ${scope.service.name}: dry run (add --execute to apply)`, `  1. ${step}`, `  note: the environment opts in with ${optIn}`].join("\n") }
    const store = await ownerStore()
    if (!existsSync(file)) throw new Refusal("VPS_SERVICE_KEY_MISSING", `${file} does not exist: run starci vps up ${scope.server?.id ?? "local"} --service ${scope.service.name} --execute first`)
    const value = requireKey(store.open(file), scope.service.key.sealed, file)
    const sealed = await withPrivateDir(async (dir) => {
        writeFileSync(join(dir, key), value, { mode: 0o600 })
        return runHfs({ ...context, cwd: root, treeRoot: root }, "secret", ["set", "--env", flags.env ?? "", member, key, "--from-file", `${key}=${join(dir, key)}`], false)
    })
    const failed = sealed.exitCode !== undefined && sealed.exitCode !== 0
    if (failed) throw new Refusal("VPS_SERVICE_GRANT_FAILED", `starci app secret set refused sealing ${key} into ${basename(root)} ${flags.env}/${member}; nothing else changed`)
    return { data: { service: scope.service.name, app: root, env: flags.env, member, key, execute: true }, message: [`grant ${scope.service.name}: sealed ${key} into ${root}/.starcistacks/${flags.env}/secrets/${member}.enc.yaml`, `  note: the environment opts in with ${optIn}; commit the member with it`].join("\n") }
}
