import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * Whether the checkout is the harness repository itself: its hfs.json says `"kind": "runtime"` and it holds the CLI. An installed copy of the CLI
 * ships that hfs.json too, and has no `cli/`.
 */
export const isHarnessCheckout = (root: string): boolean => {
    const declaration = join(root, "hfs.json")
    return existsSync(join(root, "cli", "package.json")) && existsSync(declaration) && /"kind"\s*:\s*"runtime"/.test(readFileSync(declaration, "utf8"))
}
