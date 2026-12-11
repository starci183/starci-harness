import { defineVerb, WRITERS } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "./hfs.js"

/**
 * `starci app stacks migrate [--map <old>=<env>/<stack>]... [--stack <name>] [--placeholder <stack>]... [--execute]`: moves an app's
 * `.starcistacks/` from the one-level layout `<env>/` to `<env>/<stack>/` (contexts/project/stacks.md PROJECT-STACKS-1). It moves with git mv,
 * rewrites the declaration, `.sops.yaml`, `.gitignore` and every reference, keeps each sealed member byte-identical (never decrypted), and lists by
 * name the secrets and variables each renamed GitHub Environment `<env>-<stack>` must be given again. Dry until --execute.
 */
export const appStacksVerb = defineVerb({
    path: ["app", "stacks"],
    summary: "migrate .starcistacks to <env>/<stack> units (migrate [--map old=<env>/<stack>] [--execute]): git mv, rewritten declaration, .sops.yaml and references, sealed files byte-identical; dry until --execute",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/app-stacks@1",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "stacks", flags.args, true),
})
