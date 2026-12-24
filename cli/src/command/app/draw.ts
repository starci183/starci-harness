import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci app draw <shot>`: the one way a project's pictures are drawn (contexts/media/brand/one-road.yaml). */
export const appDrawVerb = defineVerb({
    path: ["app", "draw"],
    summary: "<shot>: the one way a project draws a picture (contexts/media/brand/one-road.yaml): joins the art direction of .starcistacks/brand/ with shots/<shot>.yaml and prints the prompt; --execute hands it and the reference pictures to the Codex CLI of this machine, on the person's own Codex sign-in, writes the picture and its .prompt.yaml under statics/ as a draft (approvedBy null) and prints what must not be in it, to be looked for by eye; an approved picture is never drawn over, and --redraw replaces a draft",
    effect: "remote",
    roles: EVERYONE,
    schema: "starci/app-draw",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "draw", flags.args, true),
})
