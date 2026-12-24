import { laneIfAny } from "../../shared/lane/holder.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { handedOn, outcomeOf } from "../../shared/outcome.js"
import { dockerBuild, dockerPorts } from "./docker.js"
import { readWords } from "./words.js"

/** `starci docker build`: `docker build` and nothing more. */
export const dockerBuildVerb = defineVerb({
    path: ["docker", "build"],
    summary: "build one image from a Dockerfile under the machine's memory pool; it never publishes the image",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/docker-build",
    flags: {
        args: { kind: "rest", required: true, summary: "the options of docker build and the context folder, after --" },
        timeout: { kind: "string", summary: "seconds it may go without working (no processor time, no output) before it is stopped" },
    },
    run: async (context, flags) => {
        const words = readWords("build", flags.args)
        const result = await dockerBuild(words, { cwd: context.cwd, lane: await laneIfAny(context.cwd), ...handedOn(context, flags.timeout) }, dockerPorts)
        return outcomeOf(context, "docker build", "appBuild", result)
    },
})
