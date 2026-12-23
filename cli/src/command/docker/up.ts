import { laneIfAny } from "../../core/slot/holder.js"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import { outcomeOf, passThrough, timeoutMsOf } from "../../shared/outcome.js"
import { dockerUp, dockerPorts } from "./docker.js"
import { readWords } from "./words.js"

/** `starci docker up`: `docker compose up` and nothing more. */
export const dockerUpVerb = defineVerb({
    path: ["docker", "up"],
    summary: "start the services of a compose file, always detached, under the machine's memory pool; it never renews a volume",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/docker-up",
    flags: {
        args: { kind: "rest", summary: "the options of docker compose and of up, then the services, after --" },
        timeout: { kind: "string", summary: "seconds from its start before it is stopped" },
    },
    run: async (context, flags) => {
        const words = readWords("up", flags.args)
        const result = await dockerUp(words, { cwd: context.cwd, lane: await laneIfAny(context.cwd), timeoutMs: timeoutMsOf(flags.timeout), ...passThrough(context) }, dockerPorts)
        return outcomeOf(context, "docker compose up", "appBuild", result)
    },
})
