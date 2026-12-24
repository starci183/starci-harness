import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Refusal } from "../../shared/errors.js"

export const locateOps = (): string => {
    const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
    const candidates = [process.env.STARCI_OPS_DIR, join(packageRoot, "ops"), join(packageRoot, "..", "ops")].filter((path): path is string => path !== undefined)
    const found = candidates.find((path) => existsSync(join(path, "host.yaml")) && existsSync(join(path, "README.md")))
    if (found === undefined) throw new Refusal("OPS_NOT_FOUND", `no ops/ folder with host.yaml and README.md (looked in ${candidates.join(", ")})`)
    return found
}
