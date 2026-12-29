import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"

/** The fields used by both compilation and module resolution. */
export type PackageManifest = { type?: unknown; main?: unknown; exports?: unknown }

/** The `type` of the nearest package.json at or above `folder`, up to and including `packageDir`. Read once per folder: `kinds` is the scan's memo. */
export function typeNear(folder: string, packageDir: string, kinds: Map<string, string | undefined>): string | undefined {
  if (kinds.has(folder)) return kinds.get(folder)
  const own = folder === packageDir || existsSync(join(folder, "package.json")) ? readManifest(folder)?.type : undefined
  const kind = typeof own === "string" ? own : folder === packageDir || dirname(folder) === folder ? undefined : typeNear(dirname(folder), packageDir, kinds)
  kinds.set(folder, kind)
  return kind
}

/** Read the package type and export map if the folder has a manifest. */
export function readManifest(dir: string): PackageManifest | undefined {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
    return typeof manifest === "object" && manifest !== null ? manifest : undefined
  } catch {
    return undefined
  }
}
