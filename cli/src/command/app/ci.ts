import { defineVerb } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci app ci`: verify app boot, manage declared GitHub CI secrets and variables, verify custody, or run managed CI locally; @starci/hfs runs it in-process in the app. */
export const appCiVerb = defineVerb({
    path: ["app", "ci"],
    summary: "verify app boot, manage declared GitHub CI secrets and variables, verify custody, or run managed CI locally",
    effect: "remote",
    roles: ["owner"],
    schema: "starci/app-ci",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "ci", flags.args, true),
})
