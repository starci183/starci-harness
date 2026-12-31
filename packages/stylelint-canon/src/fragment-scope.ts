/**
 * `starci/fragment-scope` (HFS `fe-style-token-only` `FE_STYLE_TOKEN_ONLY`): a Fragment stylesheet styles its own region and nothing else.
 *
 * A Fragment region (`<Fragment reason>` of `@starci/grammar`) is the app's own place, so its CSS is the app's own: the look rules
 * (`raw-brand-value`, `no-class-selector`, `spacing-scale`, `radius-role`, `breakpoint-scale`, `no-apply-raw`) do not run on it. The
 * integrity rules still do, and this rule keeps the CSS inside the region by name.
 *
 * A Fragment stylesheet is `<kebab-name>.fragment.css`, beside the block's TSX; the one shared by several regions is `src/app/site.fragment.css`
 * beside `globals.css` (its name is `site`, so its prefix is `site-`). Its prefix is its kebab name:
 * - every top-level selector starts with a class whose name is the prefix or continues it with `-` or `_` (`site-hero.fragment.css`: `.site-hero`,
 *   `.site-hero-art`, `.site-hero__art`);
 * - every `@keyframes` name, every `@property` name and every custom property declared starts the same way (`--site-hero-glow`);
 * - no selector reaches outside the region: `:root`, `html`, `body`, a bare element first, or a Grammar stamp (`[data-grammar-*]`, `[data-starci-*]`,
 *   `[data-slot]`) or a Grammar-owned class (`.starci-*`, `.grammar-*`, `.offset-pop-*`) anywhere in the selector, descendants included, so a region
 *   cannot restyle a Grammar component. Nothing global is allowed here;
 * - no `@layer` at-rule in any app stylesheet (`*.fragment.css`, `globals.css`, etc.) may name a Grammar-owned cascade layer (`starci-*` or `grammar-*`).
 */
import type { Rule } from "postcss"
import { GRAMMAR_CLASS_NAMESPACES, GRAMMAR_STAMP_ATTRIBUTES } from "@starci/eslint-grammar/families"
import { makeRule } from "./lib/make-rule.ts"
import { fileKind, fileOf, regionNameOf } from "./lib/scope.ts"
import { isPrivateToken } from "./lib/vocabulary.ts"

/** A kebab word: lowercase letters and digits joined by single hyphens. */
const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
/** The Grammar's stamps (the registry of `@starci/eslint-grammar/families`) and the document-wide selectors a region never targets. */
const STAMP = new RegExp(String.raw`\[\s*(?:${GRAMMAR_STAMP_ATTRIBUTES.join("|")})\b`, "i")
const DOCUMENT = /(?::root\b|(?<![\w\\.#-])(?:html|body)(?![\w-]))/i
/** A class the Grammar owns (`starci-core-*`, `starci-step-*`, `grammar-*`, `offset-pop-*`): a region never selects one, so it cannot restyle a Grammar component. No exception is listed here. */
const GRAMMAR_CLASS = new RegExp(String.raw`(?<!\\)\.(?:${GRAMMAR_CLASS_NAMESPACES.join("|")})(?:-[\w-]*)?(?![\w-])`)
/** A cascade layer owned by the Grammar (`starci-*` or `grammar-*`): app CSS never declares or writes into one. */
const GRAMMAR_LAYER = /^(?:starci|grammar)(?:-|$)/i
const LEADING_CLASS = /^\.(-?[A-Za-z_](?:[\w-]|\\.)*)/

/** The names the prefix accepts: the kebab name itself or a continuation of it (`site-hero`, `site-hero-art`, `site-hero__art`). */
const within = (name: string, prefix: string): boolean => name === prefix || name.startsWith(`${prefix}-`) || name.startsWith(`${prefix}_`)

/** Grammar-owned layer names (`starci-*`, `grammar-*`) named by an `@layer` at-rule. */
function grammarLayersOf(params: string): string[] {
  const cleaned = params.replace(/\/\*[\s\S]*?\*\//g, "")
  const hits: string[] = []
  for (const raw of cleaned.split(",")) {
    const name = raw.trim()
    if (!name) continue
    if (name.split(".").some((segment) => GRAMMAR_LAYER.test(segment.trim()))) hits.push(name)
  }
  return hits
}

export const fragmentScope = makeRule(
  "fragment-scope",
  {
    name: (file: string) => `\`${file}\` is not a valid Fragment stylesheet name. It is \`<kebab-name>.fragment.css\` (lowercase words joined by hyphens): the name is the prefix of everything inside.`,
    selector: (selector: string, prefix: string) => `\`${selector}\` does not start with a class named \`.${prefix}\`. A Fragment stylesheet styles its own region only: every top-level selector starts with a class carrying the file's name.`,
    outside: (selector: string) => `\`${selector}\` reaches outside the region (\`:root\`, \`html\`, \`body\` or a Grammar stamp). A Fragment stylesheet holds nothing global and never targets the Grammar.`,
    keyframes: (name: string, prefix: string) => `\`@keyframes ${name}\` does not carry the prefix \`${prefix}\`. Animation names are global: start with the file's name.`,
    property: (name: string, prefix: string) => `\`${name}\` is a custom property without the prefix \`${prefix}\`. Custom properties are inherited by the Grammar below: start with the file's name.`,
    layer: (name: string) => `\`@layer ${name}\` targets a Grammar-owned cascade layer (\`starci-*\` / \`grammar-*\`). App CSS never writes into or declares Grammar layers.`,
  },
  ({ root, report }) => {
    root.walkAtRules(/^layer$/i, (atRule) => {
      for (const name of grammarLayersOf(atRule.params)) {
        report(atRule, "layer", [name], { word: name })
      }
    })
    const file = fileOf(root)
    if (fileKind(file) !== "fragment") return
    const prefix = regionNameOf(file) ?? ""
    if (!KEBAB.test(prefix)) return report(root.first ?? root, "name", [file.replaceAll("\\", "/").split("/").pop() ?? file])
    const underKeyframes = (rule: Rule): boolean => {
      for (let node: unknown = rule.parent; typeof node === "object" && node !== null; node = Reflect.get(node, "parent")) {
        if (Reflect.get(node, "type") === "atrule" && /keyframes$/i.test(String(Reflect.get(node, "name")))) return true
      }
      return false
    }
    root.walkRules((rule) => {
      if (underKeyframes(rule)) return
      const nested = rule.parent?.type === "rule"
      for (const raw of rule.selectors) {
        const selector = raw.trim()
        const bare = selector.replace(/"[^"]*"|'[^']*'/g, "")
        if (STAMP.test(bare) || GRAMMAR_CLASS.test(bare.replace(/\[[^\]]*\]/g, "")) || DOCUMENT.test(bare.replace(/\[[^\]]*\]/g, "").replace(/\.-?[A-Za-z_][\w-]*|#[\w-]+/g, ""))) {
          report(rule, "outside", [selector], { word: selector })
          continue
        }
        if (nested) continue
        const lead = LEADING_CLASS.exec(selector)?.[1]
        if (lead === undefined || !within(lead, prefix)) report(rule, "selector", [selector, prefix], { word: selector })
      }
    })
    root.walkAtRules(/keyframes$/i, (rule) => {
      const name = rule.params.trim()
      if (!within(name, prefix)) report(rule, "keyframes", [name, prefix], { word: name })
    })
    root.walkAtRules("property", (rule) => {
      const name = rule.params.trim()
      if (name.startsWith("--") && !within(name.slice(2), prefix)) report(rule, "property", [name, prefix], { word: name })
    })
    root.walkDecls((decl) => {
      if (decl.prop.startsWith("--") && !isPrivateToken(decl.prop) && !within(decl.prop.slice(2), prefix)) report(decl, "property", [decl.prop, prefix], { word: decl.prop })
    })
  },
)
