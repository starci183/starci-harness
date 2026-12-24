import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseDocument } from "yaml"
import { runPlan, sessionFor } from "../../core/infra/fleet.js"
import { edgeAddressOf, inventoryDir, IP_ADDRESS } from "../../core/infra/policy.js"
import { edgeBindScript, edgeUpPlan, traefikServes } from "../../core/infra/plan.js"
import { probeValues } from "../../core/infra/probe.js"
import { ownerStore } from "../../core/infra/sealed.js"
import type { SealedStore } from "../../core/infra/sealed.js"
import { cloudflareOf } from "../../core/vps/domain.js"
import { pinsOf, planResult, scopeOf } from "../../core/vps/shared.js"
import type { VpsScope } from "../../core/vps/shared.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { headline } from "../../shared/exec.js"
import type { VerbResult } from "../../shared/verb.js"

/** Traefik as the swarm stack of infra/vps/policy.yaml `edge` on 80/443, its Cloudflare token a swarm secret. */
export const upEdge = async (id: string, execute: boolean, progress: (line: string) => void): Promise<VerbResult<unknown>> => {
    const scope = scopeOf(id)
    const plan = edgeUpPlan(scope.policy, scope.server, pinsOf(scope))
    if (!execute) return planResult(plan, undefined)
    const store = await ownerStore()
    const cloudflare = cloudflareOf(scope.policy, scope.infraDir, store)
    return planResult(plan, await runPlan(scope.policy, scope.server, store, plan, { CLOUDFLARE_API_TOKEN: cloudflare.token }, progress))
}

/** The addresses Traefik answers 443 on, read on the server (plan.ts edgeBindScript); none when no Traefik container publishes 443. */
const traefikBinds = async (scope: VpsScope, store: SealedStore): Promise<string[]> => {
    const session = await sessionFor(scope.policy, scope.server, store)
    try {
        const run = await session.run({ script: edgeBindScript(), root: true, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
        if (run.exitCode !== 0) {
            const why = headline(run.stderr) || `exit ${String(run.exitCode)}`
            throw new Refusal("VPS_EDGE_PROBE_FAILED", `reading Traefik's bindings failed on ${scope.server.id}: ${why}`)
        }
        return (probeValues(run.stdout).get("edge.binds") ?? "").split(",").filter((bind) => bind !== "")
    } finally {
        session.close()
    }
}

/** Refuses an edge address before anything is read or changed: it is an IP address, and the server routes its names through Traefik. */
export const checkEdgeAddress = (id: string, address: string): VpsScope => {
    const scope = scopeOf(id)
    if (scope.server.ingressMode !== "edge") throw new Refusal("VPS_EDGE_ADDRESS_MODE", `${scope.server.id} is a ${scope.server.ingressMode} server; an edge address is the target of an edge server's names (ingress.mode: edge)`)
    if (!IP_ADDRESS.test(address)) throw new UsageError(`starci vps up <id> --ip: ${address} is no IP address`)
    return scope
}

/**
 * The address every edge name points at (ingress.edgeAddress of the server's file, else its host): checked against what Traefik really binds and, with
 * `execute`, written to the server's file. Reading it is `vps doctor`'s.
 */
export const setEdgeAddress = async (id: string, address: string, execute: boolean): Promise<VerbResult<unknown>> => {
    const scope = checkEdgeAddress(id, address)
    const { server } = scope
    const binds = await traefikBinds(scope, await ownerStore())
    const current = edgeAddressOf(server)
    const shown = `Traefik answers 443 on ${binds.join(", ") || "nothing (no running Traefik container publishes 443)"}`
    if (!traefikServes(binds, address)) throw new Refusal("VPS_EDGE_ADDRESS_UNBOUND", `${shown}, not on ${address}; the edge names would answer through whatever else holds 80/443 there`)
    const file = join(inventoryDir(scope.policy), `${server.id}.yaml`)
    if (!existsSync(file)) throw new Refusal("VPS_EDGE_ADDRESS_FILE", `${server.id} has no inventory file (${file}); the edge address lives in it`)
    const change = current === address ? "stays" : `${current} ->`
    const head = `${server.id}: the edge address ${change} ${address} (${shown})`
    if (!execute) return { data: { server: server.id, edgeAddress: address, binds, execute: false }, message: `${head}\n  dry run (add --execute): ${file} ingress.edgeAddress = ${address}` }
    const doc = parseDocument(readFileSync(file, "utf8"))
    if (!doc.hasIn(["ingress", "mode"])) doc.setIn(["ingress", "mode"], server.ingressMode)
    doc.setIn(["ingress", "edgeAddress"], address)
    writeFileSync(file, doc.toString())
    return { data: { server: server.id, edgeAddress: address, binds, execute: true }, message: `${head}\n  written to ${file}; re-point an existing name with \`starci vps domain add ${server.id} <sub> --to <service>:<port> --execute\`` }
}
