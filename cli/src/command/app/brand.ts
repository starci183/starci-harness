import { defineVerb, WRITERS } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../core/app/hfs.js"

/** `starci app brand draw <shot>`: the one way a project's pictures are drawn (PROJECT-BRAND-6). */
export const appBrandVerb = defineVerb({
    path: ["app", "brand"],
    summary: "draw <shot>: the one way a project draws a picture (PROJECT-BRAND-6): joins the art direction of .starcistacks/brand/ with shots/<shot>.yaml and prints the prompt; --execute hands it and the reference pictures to the Codex CLI of this machine, on the person's own Codex sign-in, writes the picture and its .prompt.yaml under statics/ as a draft (approvedBy null) and prints what must not be in it, to be looked for by eye; an approved picture is never drawn over, and --redraw replaces a draft",
    effect: "remote",
    roles: WRITERS,
    schema: "starci/app-brand",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "brand", flags.args, true),
})
