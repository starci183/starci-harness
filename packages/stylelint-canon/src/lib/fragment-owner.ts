import { readdirSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"

const MODULE = /\.[jt]sx?$/
const COMMENT = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm
/** The opening tag of a Fragment that carries a reason, whatever alias the module gives it. */
const REASON = /<(?:[\w$]+\.)?[\w$]*Fragment\b[^>]*?\breason=(?:"([^"]*)"|'([^']*)'|\{)/g

const textOf = (file: string): string => {
  try {
    return readFileSync(file, "utf8").replace(COMMENT, "")
  } catch {
    return ""
  }
}

const modulesIn = (dir: string): string[] => {
  try {
    return readdirSync(dir).filter((name) => MODULE.test(name)).map((name) => join(dir, name))
  } catch {
    return []
  }
}

/**
 * True when a Fragment sheet draws another company's product: the modules beside it that import it say so, every Fragment of theirs with
 * `reason="external: <product>"` (`starci-grammar/fragment-reason-form`). One `own:` or computed reason among them, or no module that imports
 * the sheet from its own folder, leaves it the app's own drawing.
 */
export function drawsExternalProduct(sheet: string): boolean {
  if (sheet === "") return false
  const wanted = `./${basename(sheet)}`
  const owners = modulesIn(dirname(sheet)).map(textOf).filter((text) => text.includes(`"${wanted}"`) || text.includes(`'${wanted}'`))
  const reasons = owners.map((text) => [...text.matchAll(REASON)].map((found) => found[1] ?? found[2] ?? ""))
  return owners.length > 0 && reasons.every((held) => held.length > 0 && held.every((reason) => /^external:\s*\S/.test(reason)))
}
