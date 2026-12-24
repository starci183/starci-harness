import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Refusal } from "../../shared/errors.js"

/**
 * The folder `name` of the tree this CLI stands in, known by the file `marker`: beside the CLI (the copy a published package carries), else beside cli/
 * in a checkout. `declared`, when set, is tried first.
 */
const locate = (name: string, marker: string, declared?: string): string => {
    const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
    const candidates = [declared, join(packageRoot, name), join(packageRoot, "..", name)].filter((path): path is string => path !== undefined && path !== "")
    const found = candidates.find((path) => existsSync(join(path, marker)))
    if (found === undefined) throw new Refusal("INFRA_NOT_FOUND", `no ${name}/ folder with ${marker} (looked in ${candidates.join(", ")})`)
    return found
}

/** The infra/ folder (roles.yaml, catalog/, host/, vps/): STARCI_INFRA_DIR, else the one of this CLI's tree. */
export const locateInfra = (): string => locate("infra", "roles.yaml", process.env.STARCI_INFRA_DIR)

/** A tracked example of this CLI's tree, `.config.example/<name>`: the shipped default of a setting .config/ may override. */
export const exampleFile = (name: string): string => join(locate(".config.example", name), name)
