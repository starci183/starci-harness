/**
 * @starci/stylelint-canon: the CSS half of the StarCi lint canon (HFS R61 `FE_STYLE_TOKEN_ONLY`).
 *
 *   // stylelint.config.mjs (the managed one-liner `starci app sync` renders)
 *   import { loadAppTokens, starciStylelintConfig } from "@starci/stylelint-canon"
 *   export default starciStylelintConfig({ appTokens: loadAppTokens(import.meta.url) })
 *
 * The factory returns a complete stylelint config with every rule of the canon at error. There is no option to
 * turn a rule off, downgrade it, ignore a file or honour an inline `stylelint-disable`; `assertEveryRuleOn`
 * refuses a config that does.
 */
import { componentOwnsLook } from "./component-owns-look.ts"
import { themeLayerShape } from "./theme-layer-shape.ts"
import { breakpointScale } from "./breakpoint-scale.ts"
import { fragmentScope } from "./fragment-scope.ts"
import { noHandBuiltLookalike } from "./no-hand-built-lookalike.ts"
import { noClassSelector } from "./no-class-selector.ts"
import { noCssModule } from "./no-css-module.ts"
import { sourceResolves } from "./source-resolves.ts"
import { spacingScale } from "./spacing-scale.ts"
import { globalsShape } from "./globals-shape.ts"
import { noApplyRaw } from "./no-apply-raw.ts"
import { noImportant } from "./no-important.ts"
import { radiusRole } from "./radius-role.ts"
import { noInlineLintConfig } from "./no-inline-lint-config.ts"
import { noGrammarPrivateToken } from "./no-grammar-private-token.ts"
import { noTokenRedefinition } from "./no-token-redefinition.ts"
import { paletteOwner } from "./palette-owner.ts"
import { rawBrandValue } from "./raw-brand-value.ts"
import { tokenOnly } from "./token-only.ts"
import { isGrammarToken } from "./lib/vocabulary.ts"
import type { Config } from "stylelint"

export { why } from "./lib/why.ts"
export { loadAppTokens } from "./lib/app-tokens.ts"
export { findRawBrandValue, HEX_COLOR, COLOR_FUNCTION, NAMED_COLORS, PIXEL_LENGTH } from "./lib/brand-value.ts"
export { isGrammarToken, FAMILY_PREFIXES } from "./lib/vocabulary.ts"
export { BRAND_FILE, REGION_SUFFIX, fileKind } from "./lib/scope.ts"
export { SPACING_SCALE_REM, isSpacingProperty } from "./spacing-scale.ts"

/** Every rule of the canon by short name; each is published as `starci/<name>`. */
export const rules = {
  "token-only": tokenOnly,
  "raw-brand-value": rawBrandValue,
  "no-apply-raw": noApplyRaw,
  "no-important": noImportant,
  "radius-role": radiusRole,
  "globals-shape": globalsShape,
  "no-token-redefinition": noTokenRedefinition,
  "no-grammar-private-token": noGrammarPrivateToken,
  "theme-layer-shape": themeLayerShape,
  "palette-owner": paletteOwner,
  "no-inline-lint-config": noInlineLintConfig,
  "no-css-module": noCssModule,
  "no-class-selector": noClassSelector,
  "fragment-scope": fragmentScope,
  "no-hand-built-lookalike": noHandBuiltLookalike,
  "breakpoint-scale": breakpointScale,
  "spacing-scale": spacingScale,
  "source-resolves": sourceResolves,
  "component-owns-look": componentOwnsLook,
}

/** The stylelint plugin objects, in rule order. */
export const plugins = Object.values(rules).map((entry) => entry.plugin)

/** The rule names as stylelint knows them. */
export const ruleNames = Object.values(rules).map((entry) => entry.ruleName)

/** The rules that take the repository's own token names. */
const TAKES_APP_TOKENS = new Set(["starci/token-only", "starci/no-apply-raw"])

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

/** True when a rule entry is `true` or `[true, secondary]` with no severity other than error. */
function isOn(entry: unknown): boolean {
  const list: readonly unknown[] | null = Array.isArray(entry) ? entry : null
  const primary = list ? list[0] : entry
  if (primary !== true) return false
  const secondary = list ? list[1] : undefined
  const severity = isRecord(secondary) ? secondary["severity"] : undefined
  return severity === undefined || severity === "error"
}

/** The config `starciStylelintConfig` returns: a stylelint config whose `rules` is always present. */
export type StarciStylelintConfig = Config & { rules: NonNullable<Config["rules"]> }

/** The options of `starciStylelintConfig`. Any key but `appTokens` is refused at run time. */
export interface StarciStylelintOptions {
  [option: string]: unknown
  appTokens?: string[]
}

/**
 * Throws unless the config runs every rule of the canon at error, honours no inline disable and ignores no file.
 * `starciStylelintConfig` calls it on what it returns; a repository that extends the result calls it on the merge.
 */
export function assertEveryRuleOn(config: Config): void {
  const problems: string[] = []
  const scopes: [string, Record<string, unknown>][] = [["config", config.rules ?? {}], ...(config.overrides ?? []).map((entry, index): [string, Record<string, unknown>] => [`overrides[${index}]`, entry.rules ?? {}])]
  for (const [scope, set] of scopes) {
    for (const name of ruleNames) {
      if (scope === "config" && !(name in set)) problems.push(`${name} is missing`)
      else if (name in set && !isOn(set[name])) problems.push(`${name} is off or downgraded in ${scope}`)
    }
  }
  if (config.defaultSeverity !== "error") problems.push("defaultSeverity is not error")
  if (config.ignoreDisables !== true) problems.push("ignoreDisables is not true, so an inline disable would switch a rule off")
  if (config.ignoreFiles !== undefined) problems.push("ignoreFiles hides files from every rule")
  if (problems.length) throw new Error(`@starci/stylelint-canon: no rule is off. ${problems.join("; ")}.`)
}

/**
 * The stylelint config of a StarCi repository.
 *
 * @param options `appTokens`: custom properties the repository's `globals.css` declares
 *   as aliases of grammar tokens and other CSS may then reference. A name inside the grammar vocabulary is refused:
 *   the grammar's tokens are already allowed and are set only in `brand.css`. Any other option is refused.
 */
export function starciStylelintConfig(options: StarciStylelintOptions = {}): StarciStylelintConfig {
  const unknown = Object.keys(options).filter((key) => key !== "appTokens")
  if (unknown.length) {
    throw new Error(`@starci/stylelint-canon: unknown option ${unknown.join(", ")}. The canon has no switch to turn a rule off; only appTokens is accepted.`)
  }
  const appTokens = options.appTokens ?? []
  for (const name of appTokens) {
    if (typeof name !== "string" || !name.startsWith("--")) throw new Error(`@starci/stylelint-canon: appTokens entry ${JSON.stringify(name)} is not a custom property name.`)
    if (isGrammarToken(name)) throw new Error(`@starci/stylelint-canon: appTokens entry ${name} is a grammar token; it is already allowed and is set only in brand.css.`)
  }
  const config: StarciStylelintConfig = {
    plugins,
    defaultSeverity: "error",
    ignoreDisables: true,
    rules: Object.fromEntries(
      ruleNames.map((name): [string, true | [true, { appTokens: string[] }]] => [name, TAKES_APP_TOKENS.has(name) ? [true, { appTokens: [...appTokens] }] : true]),
    ),
  }
  assertEveryRuleOn(config)
  return config
}

export default plugins

// The result cache of `starci app check --gate lint` (contexts/project/check-cache.md) reads the disk inputs the rules declare.
export { crossFileInputs } from "./lib/cross-file-inputs.ts"
export type { CrossFileInput } from "./lib/cross-file-inputs.ts"
