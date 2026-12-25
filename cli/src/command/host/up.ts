import { hostUp, loadHost, selectServices } from "../../shared/services/host.js"
import type { VerbResult } from "../../shared/verb.js"
import { defineVerb } from "../../shared/verb.js"

/**
 * `starci host up [ids] [--stack <name>]`: starts every named service, or every service of the stack (and what it requires), that is down, in
 * requires order; idempotent. What a machine's roles turn on is `starci vps up <id>` (`local` for this one).
 */
export const hostUpVerb = defineVerb({
    path: ["host", "up"],
    summary: "start the host services of infra/host/services.yaml that are down, each after what it requires; one already up is left alone. The services a machine's roles turn on are `vps up <id>`'s (`vps up local` for this one)",
    effect: "host",
    roles: ["owner"],
    schema: "starci/host-up",
    flags: {
        ids: { kind: "rest", summary: "the services to bring up, with what they require (default every service)" },
        stack: { kind: "string", summary: "select a stack from infra/host/services.yaml (starci includes the native monitor when installed)" },
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const config = loadHost()
        const outcomes = await hostUp(config, selectServices(config, flags.ids, flags.stack), context.cwd, context.progress)
        const red = outcomes.some((outcome) => outcome.outcome === "still down" || outcome.outcome === "blocked")
        return { data: { outcomes }, message: outcomes.map((outcome) => `${outcome.id}: ${outcome.outcome} (${outcome.evidence})`).join("\n"), ...(red ? { exitCode: 1 } : {}) }
    },
})
