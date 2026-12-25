import { EVERYONE, defineVerb } from "../../shared/verb.js"
import type { run } from "../../shared/heavy/index.js"
import { kindFault } from "./kind.js"
import { scriptKind } from "../../shared/packages/script-kind.js"
import { SHARED, answer, callOf, perform, scriptRequest } from "./request.js"
import type { NpmCall, NpmResult } from "./request.js"

/** Runs one script of the package `call.cwd` lies in and returns its result, output included; it prints nothing. */
export const npmRun = async (call: NpmCall & { readonly script: string; readonly args?: readonly string[] }, door?: typeof run): Promise<NpmResult> => perform(scriptRequest(call, call.script, call.args ?? []), door)

/** `starci npm run <script> [-- args]`: one script of the package, through the machine's one queue. */
export const npmRunVerb = defineVerb({
    path: ["npm", "run"],
    summary: "run one script of the package under the machine's memory pool; its output and exit code are the script's own",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/npm-run",
    flags: {
        script: { kind: "string", required: true, positional: true, summary: "the script of package.json; build, test, lint and typecheck say their kind, any other needs --kind" },
        args: { kind: "rest", summary: "the script's own arguments, after --, handed over as they are" },
        ...SHARED,
    },
    demands: ({ script, kind }) => (typeof script === "string" ? kindFault(scriptKind(script), kind, `npm run ${script}`) : undefined),
    run: async (context, flags) => answer(context, await npmRun({ ...callOf(context, flags), script: flags.script, args: flags.args }), flags.smoke),
})
