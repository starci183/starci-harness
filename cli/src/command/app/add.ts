import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci app add`: add one canonical back-end capability or front-end unit, service, spec or image and register its patterns; @starci/hfs runs it in-process in the app. */
export const appAddVerb = defineVerb({
    path: ["app", "add"],
    summary: "add one canonical back-end capability or front-end unit, service, spec or image and register its patterns",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/app-add",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "add", flags.args, false),
})
