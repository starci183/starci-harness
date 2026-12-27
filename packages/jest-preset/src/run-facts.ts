/**
 * What a green world spec stands on besides files: the images behind the moving tags of the stack definition, and the sandbox account and address a live spec
 * talks to. Both reach a record as digests only.
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

/** What the facts are read from; a test hands in its own. */
export interface RunFacts {
  readonly env?: Readonly<Record<string, string | undefined>>
  /** The id of the image a reference names on this machine, undefined when docker cannot say. */
  readonly imageId?: (reference: string) => string | undefined
  /** Node's version. */
  readonly node?: string
}

/** The image id docker holds for a reference; the reference is one argument, never a shell's. */
export const dockerImageId = (reference: string): string | undefined => {
  try {
    return execFileSync("docker", ["image", "inspect", "--format", "{{.Id}}", reference], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15_000, windowsHide: true }).trim() || undefined
  } catch {
    return undefined
  }
}

/** The references a tag alone names, sorted: one pinned by digest is its own name. */
export const movingOf = (references: Iterable<string>): string[] => [...new Set(references)].filter((reference) => reference !== "" && !reference.startsWith("-") && !reference.includes("@sha256:")).sort()

const IMAGE_LINE = /^\s*(?:-\s*)?image:\s*(?:"([^"]+)"|'([^']+)'|([^\s#"']+))/gmu
const VARIABLE = /\$\{[A-Za-z_]\w*(?::?-([^}]*))?\}/gu

/**
 * The image references of the given stack files that a tag alone names (`${VAR:-default}` read as its default): a reference pinned by digest is its own name and the
 * stack part of the key already holds it, a tag may move under an unchanged file.
 */
export function movingImages(stackFiles: readonly string[]): string[] {
  const found = new Set<string>()
  for (const file of stackFiles) {
    if (!/\.ya?ml$/iu.test(file) || !(path.basename(file) === "application-stacks.yaml" || /[\\/]infra[\\/]compose[\\/]/u.test(file))) continue
    for (const match of fs.readFileSync(file, "utf8").matchAll(IMAGE_LINE)) {
      const reference = (match[1] ?? match[2] ?? match[3] ?? "").replace(VARIABLE, (_all, fallback: string | undefined) => fallback ?? "${}").trim()
      if (!reference.includes("${")) found.add(reference)
    }
  }
  return movingOf(found)
}

const KEY_LIST = /\bkeys\s*:\s*\[([^\]]*)\]/gu
const LITERAL = /^(["'`])([A-Za-z_]\w*)\1$/u

/** The environment keys a spec names for its sandboxes, when every one is written in it as a literal list; undefined when they cannot be read. */
export function sandboxKeys(text: string): string[] | undefined {
  const keys = new Set<string>()
  for (const [, list = ""] of text.matchAll(KEY_LIST)) {
    for (const item of list.split(",").map((part) => part.trim()).filter((part) => part !== "")) {
      const name = LITERAL.exec(item)?.[2]
      if (name === undefined) return undefined
      keys.add(name)
    }
  }
  return keys.size === 0 ? undefined : [...keys].sort()
}
