import { existsSync, mkdtempSync, realpathSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { harnessHomeOf } from "../config/secret-env.js"

/** A missing-secret fixture must never discover a real harness above the temporary directory. */
export const isolatedHostFixture = (prefix: string): string => {
    const candidates = [tmpdir()]
    if (process.platform === "win32" && process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, "Temp"))
    for (const path of candidates) {
        if (!existsSync(path)) continue
        const root = realpathSync(path)
        if (harnessHomeOf(root) === undefined) return mkdtempSync(join(root, prefix))
    }
    throw new Error("A temporary directory outside the harness is required to test missing credentials")
}
