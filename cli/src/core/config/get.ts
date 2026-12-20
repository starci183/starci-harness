import { getSetting } from "./settings.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"

/** `starci config get <key>`: one harness setting's value and the file that owns it. */
export const configGetVerb = defineVerb({
    path: ["config", "get"],
    summary: "print one harness setting by its dotted key (e.g. heavy.workload.eslint.perFileMb) and the file that owns it",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/config-get",
    flags: { key: { kind: "string", summary: "the dotted key, as config list prints it", required: true, positional: true } },
    run: (_context, flags) => {
        const setting = getSetting(flags.key)
        const source = setting.source === "core" ? "core default" : setting.file
        return Promise.resolve({ data: setting, message: `${setting.key} = ${JSON.stringify(setting.value)} (${source})` })
    },
})
