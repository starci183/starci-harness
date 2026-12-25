import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci test world`: bring the test world of an app up or down and read its status; @starci/hfs runs it in-process in the app. */
export const testWorldVerb = defineVerb({
    path: ["test", "world"],
    summary: "bring the test world of an app up or down and read its status (up, down, status)",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/test-world",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "world", flags.args, false),
})
