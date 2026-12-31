/**
 * The proof that splitting the Grammar lint into Common, core and offset-pop changed no app's effective rule set.
 *
 * `effective-config-before-split.json` holds, for a representative file set, the rule levels ESLint calculated from the factories of
 * `@starci/eslint-grammar-core` 0.64.12 before Common was split out. The specs of the three packages run the same calculation through
 * their own factory and compare. The one deliberate difference is `MOVED`: two Fragment rules the canon owned (`starci-fe/`) are now
 * Common's (`starci-grammar/`), at error as before, so an app that composes both factories loses and gains the same two rules.
 */
import { readFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ESLint } from "eslint"
import type { Linter } from "eslint"

type Level = 0 | 1 | 2
interface Baseline {
  readonly fixtureFiles: readonly string[]
  readonly linterOptions: readonly [readonly string[], boolean, number]
  readonly ruleSets: Readonly<Record<string, readonly string[]>>
  readonly files: Readonly<Record<string, Readonly<Record<string, string | null>>>>
}

/** The rules that moved from the canon's `starci-fe/` plugin to Common's `starci-grammar/`, or were added after the split, with their error level. */
export const MOVED: Readonly<Record<string, Level>> = Object.freeze({
  "starci-grammar/fragment-only-library": 2,
  "starci-grammar/fragment-css-import": 2,
  "starci-grammar/no-grammar-internals": 2,
  "starci-grammar/no-hand-built-lookalike": 2,
})

/** Rules added to Common after the split, each at error (level 2). */
export const ADDED: Readonly<Record<string, Level>> = Object.freeze({
  "starci-grammar/no-component-reach": 2,
  "starci-grammar/fragment-reason-form": 2,
  "starci-grammar/illustration-asset-slot-required": 2,
  "starci-grammar/brand-theme-props": 2,
  "starci-grammar/fold-shape": 2,
})

/** Rules retired or renamed after the split (dropped from the before-split baseline). */
export const REMOVED: ReadonlySet<string> = new Set([
  "starci-grammar/mascot-asset-slot-required",
  // Arrangement is free: the law that held report cards to one axis is gone.
  "starci-grammar/layout-two-axis",
])

/** Former counting-cohort rules promoted from warn (1) to error (2) in A18-06. */
export const PROMOTED: Readonly<Record<string, Level>> = Object.freeze({
  "starci-grammar/link-placement": 2,
  "starci-grammar/no-raw-spacing-style": 2,
  "starci-grammar/no-raw-type-size": 2,
  "starci-grammar/one-control-size": 2,
})

export const baseline: Baseline = JSON.parse(readFileSync(new URL("effective-config-before-split.json", import.meta.url), "utf8"))

/** What one factory resolves for one file: its Grammar rule levels, or null when no block matches. */
export interface Resolved {
  readonly rules: Readonly<Record<string, Level>>
  readonly plugins: readonly string[]
  readonly noInlineConfig: boolean | undefined
  readonly reportUnused: unknown
}

/** The resolved Grammar rules of each representative file under one factory (the app config or the root-package config). */
export const resolveFiles = async (config: readonly Linter.Config[]): Promise<Record<string, Resolved | null>> => {
  const cwd = join(tmpdir(), "grammar-lint-split-app")
  mkdirSync(cwd, { recursive: true })
  const eslint = new ESLint({ cwd, overrideConfigFile: true, overrideConfig: [...config] })
  const found: Record<string, Resolved | null> = {}
  for (const file of baseline.fixtureFiles) {
    const resolved = await eslint.calculateConfigForFile(join(cwd, file))
    if (resolved === undefined) {
      found[file] = null
      continue
    }
    const rules = Object.fromEntries(Object.entries(resolved.rules ?? {}).filter(([id]) => id.startsWith("starci")).map(([id, entry]): [string, Level] => [id, (Array.isArray(entry) ? entry[0] : entry) as Level]))
    found[file] = {
      rules,
      plugins: Object.keys(resolved.plugins ?? {}).filter((name) => name.startsWith("starci")),
      noInlineConfig: resolved.linterOptions?.noInlineConfig,
      reportUnused: resolved.linterOptions?.reportUnusedDisableDirectives,
    }
  }
  return found
}

/** The rule levels the baseline recorded for a factory (`core/config`, `core/packages`, `offset-pop/config`, `offset-pop/packages`) and file, with the moved rules added. */
export const expectedAfterSplit = (key: string, file: string): Readonly<Record<string, Level>> | null => {
  const name = baseline.files[key]?.[file]
  if (name === undefined) throw new Error(`the baseline has no ${key} ${file}`)
  if (name === null) return null
  const before = Object.fromEntries((baseline.ruleSets[name] ?? []).map((entry): [string, Level] => {
    const cut = entry.lastIndexOf(":")
    return [entry.slice(0, cut), Number(entry.slice(cut + 1)) as Level]
  }).filter(([id]) => !REMOVED.has(id)))
  return { ...before, ...MOVED, ...ADDED, ...PROMOTED }
}
