import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci app emit`: emit back-end GraphQL, operation and event contract snapshots; @starci/hfs runs it in-process in the app. */
export const appEmitVerb = defineVerb({
    path: ["app", "emit"],
    summary: "emit back-end GraphQL, operation and event contract snapshots",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/app-emit",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "emit", flags.args, false),
})
