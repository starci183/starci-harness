import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci app artifact key`: the content key of one built artifact (an image from its Dockerfile, a chart from its folder), printed for the app's CI to tag and label it with; @starci/hfs runs it in-process in the app. */
export const appArtifactVerb = defineVerb({
    path: ["app", "artifact"],
    summary: "print the content key of one built artifact (key --kind image|chart --name <name> --file <Dockerfile>|--path <chart folder>): the git blob ids of what it is made from, so an artifact whose key is already built is retagged, never built again",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/app-artifact",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "artifact", flags.args, false),
})
