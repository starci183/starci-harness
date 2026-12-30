import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci test ui-review <record> --by <model> --out <brief.md>`: the one quick look at a shape record; the harness never calls a model, another agent than the builder reads the brief. */
export const testUiReviewVerb = defineVerb({
    path: ["test", "ui-review"],
    summary: "the one quick look at a shape record (contexts/media/shape/review-commands.yaml): print the brief for a reviewer who did not build it, naming the live sheet of its shapes; <record> is the folder of its component under fe, --by names the reviewer's model, --out writes the brief to a file, --all puts every record that is due into one brief, --again looks a second time on the owner's word",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/test-ui-review",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "shape", ["review", ...flags.args], false),
})
