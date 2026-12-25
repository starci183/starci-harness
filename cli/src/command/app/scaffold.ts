import { defineVerb } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci app scaffold`: create a StarCi app in its own Git repository (its first commit on main, dev checked out); @starci/hfs runs it in-process in the app. */
export const appScaffoldVerb = defineVerb({
    path: ["app", "scaffold"],
    summary: "create a StarCi app in its own Git repository (its first commit on main, dev checked out)",
    effect: "local-write",
    roles: ["owner"],
    schema: "starci/app-scaffold",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "scaffold", flags.args, false),
})
