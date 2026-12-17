/** A repository on disk for the specs of the app palette: files by relative path, removed with `dispose`. Not published. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** The manifest of a brand package that declares the palette prefix. */
export const brandManifest = (prefix: string): string => JSON.stringify({ name: "@app/brand", version: "0.0.0", starci: { brand: { prefix } } })

/** Writes `files` under a fresh temporary folder and returns it with the remover. */
export function paletteRepo(files: Record<string, string>): { dir: string; at: (file: string) => string; dispose: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "palette-repo-")).replaceAll("\\", "/")
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, file, ".."), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  return { dir, at: (file) => `${dir}/${file}`, dispose: () => rmSync(dir, { recursive: true, force: true }) }
}
