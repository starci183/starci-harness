import { laneIfAny } from "../../core/slot/holder.js"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import { outcomeOf, passThrough, timeoutMsOf } from "../../shared/outcome.js"
import { dockerBuild, dockerPorts } from "./docker.js"
import { readWords } from "./words.js"

/** `starci docker build`: `docker build` and nothing more. */
export const dockerBuildVerb = defineVerb({
    path: ["docker", "build"],
    summary: "build one image from a Dockerfile under the machine's memory pool; it never publishes the image",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/docker-build",
    flags: {
        args: { kind: "rest", required: true, summary: "the options of docker build and the context folder, after --" },
        timeout: { kind: "string", summary: "seconds from its start before it is stopped" },
    },
    run: async (context, flags) => {
        const words = readWords("build", flags.args)
        const result = await dockerBuild(words, { cwd: context.cwd, lane: await laneIfAny(context.cwd), timeoutMs: timeoutMsOf(flags.timeout), ...passThrough(context) }, dockerPorts)
        return outcomeOf(context, "docker build", "appBuild", result)
    },
})
