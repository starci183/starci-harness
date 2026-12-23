import { defineVerb, WRITERS } from "../../shared/verb.js"
import { loadPickBook } from "../contexts/pick.js"
import { FORWARDED, runHfs } from "./hfs.js"

/** `starci shape review <kind>s/<Name>`: prepare the next review round of a gallery record and print the reviewer's brief; the harness never calls a model, a reviewer that did not build it fills the round. */
export const shapeReviewVerb = defineVerb({
    path: ["shape", "review"],
    summary: "prepare the next review round of a block, page, layout or overlay (PROJECT-GALLERY-12): record the sha256 of each of its pictures in its gallery/shapes/<kind>s/<Name>/shape.yaml and print the brief (the pictures, what to ask of its kind, what the round before found) that a reviewer who did not build it reads, writing one finding per defect; --builder and --reviewer name the models, --out writes the brief to a file, and --all prepares every record that has no settled review, one brief each in the --out folder",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/shape-review",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "shape", ["review", ...flags.args], false, undefined, { pick: loadPickBook() }),
})

/** `starci shape status`: where the review of each gallery record stands. */
export const shapeStatusVerb = defineVerb({
    path: ["shape", "status"],
    summary: "list the gallery records whose review waits for its reviewer, has an open finding, judged an older picture or needs the owner, with the count of reviewed and not yet reviewed ones (--json for machines); a reminder, never a gate",
    effect: "read",
    roles: WRITERS,
    schema: "starci/shape-status",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "shape", ["status", ...flags.args], true, undefined, { pick: loadPickBook() }),
})

/** `starci shape migrate`: the screens and the older records of a gallery as schema 2 records. */
export const shapeMigrateVerb = defineVerb({
    path: ["shape", "migrate"],
    summary: "rewrite the gallery screens (gallery/pages, gallery/screens) and the schema 1 records of gallery/shapes as schema 2 shape.yaml records with their samples in gallery/data; prints what it would do, the screens no record is seen on (kept in place) and what is left to settle by hand; --execute writes",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/shape-migrate",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "shape", ["migrate", ...flags.args], false),
})
