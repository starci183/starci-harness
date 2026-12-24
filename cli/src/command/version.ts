import { EVERYONE, defineVerb } from "../shared/verb.js"
import { packageVersion } from "../shared/cli-package.js"

interface VersionData {
    readonly version: string
    readonly node: string
}

/** `starci version`: the CLI package version and the Node it runs on. */
export const versionVerb = defineVerb<VersionData, Record<string, never>>({
    path: ["version"],
    summary: "print the CLI version and the Node.js version it runs on",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/version",
    flags: {},
    run: () => {
        const data: VersionData = { version: packageVersion(), node: process.versions.node }
        return Promise.resolve({ data, message: `starci ${data.version} (node ${data.node})` })
    },
})
