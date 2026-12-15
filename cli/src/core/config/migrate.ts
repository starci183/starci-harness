import { migrateSettings } from "../../harness/machines.js"
import { defineVerb } from "../../shared/verb.js"

/** Plans the local settings move and private VPS directory without reaching any server. */
export const configMigrateVerb = defineVerb({
    path: ["config", "migrate"],
    summary: "initialize config/settings.yaml and config/vps/ or migrate the local machine settings with a backup, refusing conflicting copies",
    effect: "local-write",
    roles: ["owner"],
    schema: "starci/config-migrate@1",
    flags: {
        execute: { kind: "boolean", summary: "apply the plan to this installation only (default: print the steps without changing files)" },
    },
    run: (_context, flags) => {
        const data = migrateSettings(flags.execute)
        const detail = data.steps.length === 0 ? `unchanged: ${data.target}` : data.steps.join("\n")
        return Promise.resolve({ data, message: `config migrate (${flags.execute ? "executed" : "dry run"})\n${detail}` })
    },
})
