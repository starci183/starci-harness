import { laneIfAny } from "../../core/slot/holder.js"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import { outcomeOf, passThrough, timeoutMsOf } from "../../shared/outcome.js"
import { dockerDown, dockerPorts } from "./docker.js"
import { readWords } from "./words.js"

/** `starci docker down`: `docker compose down` and nothing more. */
export const dockerDownVerb = defineVerb({
    path: ["docker", "down"],
    summary: "stop and remove the containers and networks of a compose file; volumes and images stay, and any spelling that deletes them is refused",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/docker-down",
    flags: {
        args: { kind: "rest", summary: "the options of docker compose and of down, then the services, after --" },
        timeout: { kind: "string", summary: "seconds from its start before it is stopped" },
    },
    run: async (context, flags) => {
        const words = readWords("down", flags.args)
        const result = await dockerDown(words, { cwd: context.cwd, lane: await laneIfAny(context.cwd), timeoutMs: timeoutMsOf(flags.timeout), ...passThrough(context) }, dockerPorts)
        return outcomeOf(context, "docker compose down", "appBuild", result)
    },
})
