import { serveWorker } from "../../shared/hfs/check-host.js"
import { defineVerb, EVERYONE, type VerbResult } from "../../shared/verb.js"
import { EXIT_USAGE, Refusal } from "../../shared/errors.js"
import { appRootOf } from "../../shared/heavy/memory-plan.js"
import { applyHfsEnv } from "../../shared/hfs/hfs.js"
import { isEngine, manageChecks } from "../../shared/hfs/check-daemon.js"

export const daemonAction = (action: string): "restart" | "stop" | "serve" => {
    if (action === "serve" || action === "restart" || action === "stop") return action
    throw new Refusal("CLI_USAGE", "Run starci app daemon restart or starci app daemon stop.", EXIT_USAGE)
}

export const appDaemonVerb = defineVerb({
    path: ["app", "daemon"],
    summary: "serve, restart or stop the local app check workers of this checkout",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/app-daemon",
    flags: {
        action: { kind: "string", required: true, positional: true, summary: "restart, stop or serve" },
        gate: { kind: "string", summary: "the local worker to serve in the foreground" },
    },
    run: async (context, flags): Promise<VerbResult<{ action: string; workers: Awaited<ReturnType<typeof manageChecks>> }>> => {
        const action = daemonAction(flags.action)
        const cwd = appRootOf(context.cwd)
        if (action === "restart") applyHfsEnv(context)
        if (action === "serve") {
            const gate = flags.gate
            if (!gate || !isEngine(gate)) throw new Refusal("CLI_USAGE", "Use starci app daemon serve --gate <types|lint|test|hfs>.", EXIT_USAGE)
            await serveWorker(cwd, gate)
            // An engine may leave handles open; the worker has closed and its booking is given back.
            setTimeout(() => process.exit(), 1000).unref()
            return { data: { action, workers: [] }, message: "retired" }
        }
        if (flags.gate !== undefined) throw new Refusal("CLI_USAGE", "Remove --gate to restart or stop this checkout's workers.", EXIT_USAGE)
        const workers = await manageChecks(cwd, action)
        const message = workers.length ? workers.map(worker => `${worker.gate} ${String(worker.previous)} → ${worker.current === undefined ? "stopped" : String(worker.current)}`).join("\n") : "No local check workers running. The next --files request starts its engines."
        return { data: { action, workers }, message }
    },
})
