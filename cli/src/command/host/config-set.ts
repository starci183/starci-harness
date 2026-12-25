import { parseValue, setSetting } from "./config-settings.js"
import { isMachineKey, setMachineValue } from "../../shared/services/machine-settings.js"
import { assertKeyRole } from "../../shared/role.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"

/**
 * `starci host config set <key> <value>`: the one door that changes a harness setting. It writes the value into the YAML file that
 * owns the key, keeping its comments and layout, after that file's own loaders accepted the whole new file. The right follows the key: a machine of settings.yaml is the owner's alone.
 */
export const hostConfigSetVerb = defineVerb({
    path: ["host", "config", "set"],
    summary: "change one harness setting in the YAML file that owns it, comments kept; the whole file is validated first and a refused value leaves it untouched",
    effect: "local-write",
    roles: ["owner", "debug"],
    schema: "starci/host-config-set",
    flags: {
        key: { kind: "string", summary: "the dotted key: the name of the settings file, then the path in it; a machine of settings.yaml is settings.machines.<name>. with roles, host, user, port, sshKey or settings.<role>.<service>.<key>", required: true, positional: true },
        value: { kind: "string", summary: "the new value: JSON when it parses (6, true, null, [\"a\"], \"6\" for a string), else the text. Roles of a machine: a plain list (app-host,starci) replaces them, +ci,-edge adds and removes, +starci.sonar,-starci.embed turns one service on or off; null gives a service setting its default back", required: true, positional: true },
    },
    run: (_context, flags): Promise<VerbResult<unknown>> => {
        if (isMachineKey(flags.key)) {
            assertKeyRole(flags.key, ["owner"])
            return Promise.resolve(setMachineValue(flags.key, flags.value))
        }
        const set = setSetting(flags.key, parseValue(flags.value))
        return Promise.resolve({ data: set, message: `${set.key}: ${JSON.stringify(set.previous)} -> ${JSON.stringify(set.value)} (${set.file})` })
    },
})
