import { EVERYONE, defineVerb } from "../../shared/verb.js"
import type { run } from "../../shared/heavy/index.js"
import { kindFault } from "./kind.js"
import { toolKind } from "../../shared/packages/script-kind.js"
import { SHARED, answer, callOf, execRequest, perform } from "./request.js"
import type { NpmCall, NpmResult } from "./request.js"

/** Runs one program of the install, or `node <file>`, and returns its result, output included; it prints nothing, so an orchestrator reads the output itself. */
export const npmExec = async (call: NpmCall & { readonly command: readonly string[] }, door?: typeof run): Promise<NpmResult> => perform(execRequest(call, call.command), door)

/** `starci npm exec -- <command>`: one program the install holds, through the machine's one queue. */
export const npmExecVerb = defineVerb({
    path: ["npm", "exec"],
    summary: "run one program of node_modules/.bin, or node <file> or node --test, under the machine's memory pool, never fetching it; its output and exit code are the program's own",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/npm-exec",
    flags: {
        command: { kind: "rest", required: true, summary: "the program and its arguments, after --; tsc, eslint, stylelint, jest, vitest, node --test, next build and vite build say their kind, any other needs --kind" },
        ...SHARED,
    },
    demands: ({ command, kind }) => (Array.isArray(command) ? kindFault(toolKind(command as readonly string[]), kind, `npm exec ${String(command[0])}`) : undefined),
    run: async (context, flags) => answer(context, await npmExec({ ...callOf(context, flags), command: flags.command }), flags.smoke),
})
