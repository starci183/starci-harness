import { laneIfAny } from "../../shared/lane/holder.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { handedOn, outcomeOf } from "../../shared/outcome.js"
import { dockerUp, dockerPorts } from "./docker.js"
import { readWords } from "./words.js"

/** `starci docker up`: `docker compose up` and nothing more. */
export const dockerUpVerb = defineVerb({
    path: ["docker", "up"],
    summary: "start the services of a compose file, always detached, under the machine's memory pool; it never renews a volume",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/docker-up",
    flags: {
        args: { kind: "rest", summary: "the options of docker compose and of up, then the services, after --" },
        timeout: { kind: "string", summary: "seconds it may go without working (no processor time, no output) before it is stopped" },
    },
    run: async (context, flags) => {
        const words = readWords("up", flags.args)
        const result = await dockerUp(words, { cwd: context.cwd, lane: await laneIfAny(context.cwd), ...handedOn(context, flags.timeout) }, dockerPorts)
        return outcomeOf(context, "docker compose up", "appBuild", result)
    },
})
