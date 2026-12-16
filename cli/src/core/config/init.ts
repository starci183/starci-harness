import { initSettings } from "../../harness/machines.js"
import { defineVerb } from "../../shared/verb.js"

/** Initializes the private settings file and VPS directory without reaching any server. */
export const configInitVerb = defineVerb({
    path: ["config", "init"],
    summary: "initialize .config/settings.yaml, .config/vps/ and .config/vps/servers/ once, preserving existing files",
    effect: "local-write",
    roles: ["owner"],
    schema: "starci/config-init",
    flags: {
        execute: { kind: "boolean", summary: "apply the plan to this installation only (default: print the steps without changing files)" },
    },
    run: (_context, flags) => {
        const data = initSettings(flags.execute)
        const detail = data.steps.length === 0 ? `unchanged: ${data.target}` : data.steps.join("\n")
        return Promise.resolve({ data, message: `config init (${flags.execute ? "executed" : "dry run"})\n${detail}` })
    },
})
