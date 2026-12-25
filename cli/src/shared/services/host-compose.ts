import { locateInfra } from "../config/infra.js"
import { buildkitDesiredFiles, buildkitDoctorScript, buildkitDownPlan, buildkitImage, buildkitUpPlan, loadBuildkit, renderBuildkit } from "../infra/buildkit.js"
import type { DesiredFile } from "../infra/drift.js"
import type { ManagedServer, VpsPolicy } from "../infra/policy.js"
import { collectorDesiredFiles, collectorDownPlan, collectorPingScript, collectorUpPlan, loadCollector, renderCollector } from "../infra/collector.js"
import type { StepSecret, VpsPlan } from "../infra/plan.js"
import { ownerStore } from "../infra/sealed.js"
import { Refusal } from "../errors.js"

/**
 * The integration point of a `host-compose` service of infra/roles.yaml (a host-level docker compose project under
 * /opt/starci/services/<project>, never a Swarm stack): the deployer `host up --execute` hands a missing one to, its rollback, and the real
 * call `host doctor` makes. BuildKit (`starci.buildkit`, rootless, never privileged, no docker socket) is the first: lane t190-buildkit builds
 * its definition (infra/vps/services/buildkit/) and registers its adapter in HOST_COMPOSE_ADAPTERS under its project name `buildkit`. Until an
 * adapter is registered, `host doctor` and `host up` report the service HOST_SERVICE_UNBUILT and deploy nothing for it.
 */
export interface HostComposeAdapter {
    /** The compose project (`project` of the placement). */
    readonly project: string
    /** The idempotent plan that renders the project's files, seals what it needs from the key model and runs `docker compose up -d`. */
    readonly up: (policy: VpsPolicy, server: ManagedServer, infraDir: string) => VpsPlan
    /** The rollback: `docker compose -p <project> down` (its volumes stay). */
    readonly down: (policy: VpsPolicy, server: ManagedServer) => VpsPlan
    /** The files `up` writes before it runs compose (the same render), for the read-only config drift of `vps up` and `host doctor --host`. */
    readonly files: (policy: VpsPolicy, server: ManagedServer, infraDir: string) => DesiredFile[]
    /** The doctor's real call, run on the server: its last line is `ok <evidence>` or `fail <why>` (BuildKit: `buildctl debug workers` over the gate). */
    readonly ping: (server: ManagedServer) => string
    /** The secrets the steps of `up` read, opened from the server's sealed file; absent when they read none. */
    readonly secrets?: (server: ManagedServer) => Promise<Partial<Record<StepSecret, string>>>
}

/**
 * The verdict line of the BuildKit ping, appended to its read-only doctor script (cli/src/shared/infra/buildkit.ts): `ok workers <ids>` when the
 * kernel runs it rootless, the container is unprivileged and starci-build gets workers through the socket; else `fail <why>`.
 */
const BUILDKIT_VERDICT = `
if [ -n "$B" ]; then echo "fail $B"
elif [ -z "$ID" ]; then echo "fail no buildkitd container in the project"
elif [ "$(docker inspect --format '{{.HostConfig.Privileged}}' "$ID")" != false ]; then echo "fail buildkitd runs privileged"
elif [ -z "$WORKERS" ]; then echo "fail starci-build gets no workers through the socket"
else echo "ok workers $WORKERS"; fi`

/** BuildKit (`starci.buildkit`): the rootless compose project of infra/vps/services/buildkit. */
export const BUILDKIT_ADAPTER: HostComposeAdapter = {
    project: "buildkit",
    up: (_policy, server, infraDir) => {
        const service = loadBuildkit(infraDir)
        return buildkitUpPlan(service, renderBuildkit(service, buildkitImage(service, infraDir)), server.id)
    },
    files: (_policy, _server, infraDir) => {
        const service = loadBuildkit(infraDir)
        return buildkitDesiredFiles(service, renderBuildkit(service, buildkitImage(service, infraDir)))
    },
    down: (_policy, server) => buildkitDownPlan(loadBuildkit(locateInfra()), server.id),
    ping: () => [buildkitDoctorScript(loadBuildkit(locateInfra())), BUILDKIT_VERDICT.trim()].join("\n"),
}

/** The host collector of the monitoring (`monitor.collector`): the compose project of infra/vps/services/collector. */
export const COLLECTOR_ADAPTER: HostComposeAdapter = {
    project: "collector",
    up: (policy, server, infraDir) => {
        const service = loadCollector(infraDir)
        return collectorUpPlan(service, renderCollector(policy, server, service, infraDir), policy.swarm.network, server.id)
    },
    files: (policy, server, infraDir) => {
        const service = loadCollector(infraDir)
        return collectorDesiredFiles(service, renderCollector(policy, server, service, infraDir))
    },
    down: (_policy, server) => collectorDownPlan(loadCollector(locateInfra()), server.id),
    ping: () => collectorPingScript(loadCollector(locateInfra())),
    secrets: async (server) => {
        const { sealed } = loadCollector(locateInfra())
        const value = (await ownerStore()).open(server.sealedFile)[sealed] ?? ""
        if (value === "") throw new Refusal("VPS_COLLECTOR_TOKEN", `${server.sealedFile} seals no ${sealed}: the owner seals the token the monitoring centre holds for ${server.id} there`)
        return { MONITOR_PUSH_TOKEN: value }
    },
}

/** The registered host-compose adapters, by project. */
export const HOST_COMPOSE_ADAPTERS: ReadonlyMap<string, HostComposeAdapter> = new Map<string, HostComposeAdapter>([[BUILDKIT_ADAPTER.project, BUILDKIT_ADAPTER], [COLLECTOR_ADAPTER.project, COLLECTOR_ADAPTER]])

/** The projects that have an adapter. */
export const hostComposeProjects = (): ReadonlySet<string> => new Set(HOST_COMPOSE_ADAPTERS.keys())

/** Reads a ping script's verdict from its last line. */
export const readPing = (stdout: string): { readonly ok: boolean; readonly evidence: string } => {
    const last = stdout.trim().split(/\r?\n/).at(-1) ?? ""
    if (last.startsWith("ok")) return { ok: true, evidence: last.slice(2).trim() || "answered" }
    return { ok: false, evidence: last.startsWith("fail") ? last.slice(4).trim() : last || "no answer" }
}
