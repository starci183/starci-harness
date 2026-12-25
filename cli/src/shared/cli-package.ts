import { readFileSync } from "node:fs"

/** The version of this CLI package (cli/package.json), "unknown" when it cannot be read. */
export const packageVersion = (): string => {
    const parsed: unknown = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"))
    if (typeof parsed === "object" && parsed !== null && "version" in parsed && typeof parsed.version === "string") return parsed.version
    return "unknown"
}

/** The npm name of this CLI package (cli/package.json `name`): the one unscoped package of the harness. */
export const cliPackageName = (): string => {
    const parsed: unknown = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"))
    if (typeof parsed === "object" && parsed !== null && "name" in parsed && typeof parsed.name === "string") return parsed.name
    return "starci-harness"
}
