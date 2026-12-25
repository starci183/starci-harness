import type { VerbResult } from "../../shared/verb.js"
import { stackUp } from "./up-monitor.js"
import { monitorRunFor } from "../../shared/infra/monitor-desired.js"

/**
 * The CI stack of a server that hosts the role `ci` (infra/roles.yaml), or of this machine's swarm (`id` undefined). It is a stack of its own
 * (infra/vps/policy.yaml `ci`: `starci-ci`, its own network, its files under /opt/starci/ci), beside the monitoring stack and never a part of it,
 * rendered and rolled out by the monitoring stack's machinery (shared/infra/monitor.ts StackName): the components of infra/vps/ci/components.yaml,
 * digests pinned, the Jenkins admin password made once and sealed like Grafana's.
 */
export const upCi = (infraDir: string, id: string | undefined, execute: boolean, progress: (line: string) => void): Promise<VerbResult<unknown>> =>
    stackUp(monitorRunFor(infraDir, id, { with: [], without: [], apps: [] }, "ci"), "ci", execute, progress)
