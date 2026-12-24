import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci test ui-review <kind>s/<Name>`: prepare the next review round of a gallery record and print the reviewer's brief; the harness never calls a model, a reviewer that did not build it fills the round. */
export const testUiReviewVerb = defineVerb({
    path: ["test", "ui-review"],
    summary: "prepare the next review round of a block, page, layout or overlay (contexts/media/shape/review-commands.yaml): record the sha256 of each of its pictures in its gallery/shapes/<kind>s/<Name>/shape.yaml and print the brief (the pictures, what to ask of its kind, what the round before found) that a reviewer who did not build it reads, writing one finding per defect; --builder and --reviewer name the models, --out writes the brief to a file, and --all prepares every record that has no settled review, one brief each in the --out folder",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/test-ui-review",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "shape", ["review", ...flags.args], false),
})
