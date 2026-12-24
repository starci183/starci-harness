import { locateFleetInfra } from "../../core/infra/policy.js"
import { UsageError } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { monitorRunFor, stackUp } from "./up-monitor.js"
import { EXECUTE, OWNER, requireAction } from "../../core/vps/shared.js"
import type { VpsData } from "../../core/vps/shared.js"

/**
 * `starci vps ci up <id> [--execute]`, or `up --local`: the CI stack of a server that hosts the role `ci` (infra/roles.yaml), or of this
 * machine's swarm. It is a stack of its own (infra/vps/policy.yaml `ci`: `starci-ci`, its own network, its files under /opt/starci/ci), beside the
 * monitoring stack and never a part of it, rendered and rolled out by the monitoring stack's machinery (core/infra/monitor.ts StackName):
 * the components of infra/vps/ci/components.yaml, digests pinned, the Jenkins admin password made once and sealed like Grafana's. `host up
 * --host <name>` hands a missing or drifted `ci.*` service to this verb.
 */
export const vpsCiVerb = defineVerb({
    path: ["vps", "ci"],
    summary: "`ci up <id>` (or `up --local`): deploy the CI stack of a managed server that hosts the role ci (infra/vps/ci/components.yaml: a shared Jenkins controller configured as code, its plugins pinned, no Docker socket, behind the server's door with its own sealed admin password), a stack of its own (starci-ci) beside the monitoring stack, digests pinned, with its memory budget; a dry run until --execute",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-ci",
    flags: {
        action: { kind: "string", summary: "up", required: true, positional: true },
        id: { kind: "string", summary: "the server id (a machine of settings.yaml, or its .config/vps/servers/<id>.yaml); omitted with --local", positional: true },
        local: { kind: "boolean", summary: "the swarm of this machine (Docker Desktop) instead of a server: the same components, doors on localhost" },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        requireAction(flags.action, ["up"], "ci")
        if (flags.local === (flags.id !== undefined)) throw new UsageError("starci vps ci up takes a server id or --local, one of them")
        return stackUp(monitorRunFor(locateFleetInfra(), flags.id, { with: [], without: [], apps: [] }, "ci"), "ci", flags.execute, context.progress)
    },
})
