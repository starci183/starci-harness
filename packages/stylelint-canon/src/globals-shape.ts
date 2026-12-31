/**
 * `starci/globals-shape` (HFS `fe-style-token-only` `FE_STYLE_TOKEN_ONLY`): the global stylesheet (`globals.css`) only imports and
 * declares tokens.
 *
 * Allowed at the top level: `@import`, `@source`, and a `:root`, `.dark` or `[data-theme]` block (or a Tailwind
 * `@theme` block) that holds custom-property declarations and nothing else. A token declared here is an alias of
 * tokens of the theme (`--page-x: var(--spacing)`): its value is made of `var()` references only, because
 * a written value belongs in `brand.css`. Everything else - an element or class rule, `@apply`, `@layer`,
 * `@media`, a plain declaration - is component CSS in the one file every route loads.
 */
import type { AtRule, Rule } from "postcss"
import { makeRule } from "./lib/make-rule.ts"
import { fileKind, fileOf } from "./lib/scope.ts"
import { isAliasValue } from "./lib/values.ts"
import { isPrivateToken } from "./lib/vocabulary.ts"

/** Selectors a token block may use. */
const TOKEN_SELECTOR = /^(?::root|html|\.dark|\.light|\[data-theme=["']?(?:dark|light)["']?\]|:root\[data-theme=["']?(?:dark|light)["']?\]|:root\.(?:dark|light))$/

const TOP_LEVEL_AT_RULES = new Set(["import", "source", "theme"])

const LAYERS_SPECIFIER = "@starci/grammar/layers.css"

/** Extracts the imported specifier from `@import "..."`, `@import '...'`, or `@import url(...)`. */
const importTargetOf = (params: string): string | undefined => {
  const trimmed = params.trim()
  const urlMatch = /^url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/i.exec(trimmed)
  if (urlMatch !== null) return urlMatch[1] ?? urlMatch[2] ?? urlMatch[3]
  const stringMatch = /^(?:"([^"]+)"|'([^']+)')/.exec(trimmed)
  return stringMatch === null ? undefined : stringMatch[1] ?? stringMatch[2]
}

const isTailwindImport = (target: string): boolean => target === "tailwindcss" || target.startsWith("tailwindcss/")
const isGrammarImport = (target: string): boolean => target.startsWith("@starci/grammar/") && target !== LAYERS_SPECIFIER

export const globalsShape = makeRule(
  "globals-shape",
  {
    atRule: (name: string) =>
      `\`@${name}\` in globals.css. The global sheet only has \`@import\`, \`@source\` and token blocks; put component styling in the component's grammar utilities.`,
    rule: (selector: string) =>
      `\`${selector}\` in globals.css. The global sheet only declares tokens, in a \`:root\`, \`.dark\` or \`[data-theme]\` block.`,
    declaration: (prop: string) => `\`${prop}\` is declared at the top level of globals.css. Only tokens are declared here.`,
    notToken: (prop: string) =>
      `\`${prop}\` in globals.css is not a token: only custom properties (\`--name\`) are declared here.`,
    notAlias: (prop: string, value: string) =>
      `\`${prop}: ${value}\` writes a value. A token in globals.css aliases a token of the theme with \`var(--...)\`; values are written in \`modules/brand/brand.css\`.`,
    missingLayers: () =>
      `globals.css must \`@import "@starci/grammar/layers.css";\` as its first import (before \`@import "tailwindcss";\`) so \`@layer starci-grammar-lock\` precedes Tailwind utilities.`,
    layersNotFirst: () =>
      `\`@import "@starci/grammar/layers.css";\` must be the first \`@import\` in globals.css (before \`@import "tailwindcss";\`) so \`@layer starci-grammar-lock\` precedes Tailwind utilities.`,
  },
  ({ root, report }) => {
    if (fileKind(fileOf(root)) !== "globals") return

    /** A token block: custom properties only, each an alias. */
    const checkBlock = (container: Rule | AtRule): void => {
      container.each((child) => {
        if (child.type === "comment") return
        if (child.type !== "decl") return report(child, "notToken", [child.type === "rule" ? child.selector : `@${child.name}`])
        if (!child.prop.startsWith("--")) return report(child, "notToken", [child.prop], { word: child.prop })
        if (isPrivateToken(child.prop)) return
        if (!isAliasValue(child.value)) report(child, "notAlias", [child.prop, child.value], { word: child.value })
      })
    }

    let importIndex = 0
    let layersNode: AtRule | undefined
    let layersIndex = -1
    let tailwindNode: AtRule | undefined
    let grammarNode: AtRule | undefined

    root.each((node) => {
      if (node.type === "comment") return
      if (node.type === "atrule") {
        const name = node.name.toLowerCase()
        if (!TOP_LEVEL_AT_RULES.has(name)) return report(node, "atRule", [node.name], { word: `@${node.name}` })
        if (name === "import") {
          const target = importTargetOf(node.params)
          if (target === LAYERS_SPECIFIER && layersNode === undefined) {
            layersNode = node
            layersIndex = importIndex
          } else if (target !== undefined && isTailwindImport(target) && tailwindNode === undefined) {
            tailwindNode = node
          } else if (target !== undefined && isGrammarImport(target) && grammarNode === undefined) {
            grammarNode = node
          }
          importIndex += 1
          return
        }
        if (name === "theme") checkBlock(node)
        return
      }
      if (node.type === "rule") {
        const selectors = node.selectors.map((selector) => selector.trim())
        const bad = selectors.find((selector) => !TOKEN_SELECTOR.test(selector))
        if (bad !== undefined) return report(node, "rule", [node.selector], { word: bad })
        return checkBlock(node)
      }
      if (node.type === "decl") report(node, "declaration", [node.prop], { word: node.prop })
    })

    if (layersNode !== undefined && layersIndex > 0) {
      report(layersNode, "layersNotFirst", [])
    } else if (layersNode === undefined && (tailwindNode !== undefined || grammarNode !== undefined)) {
      report(tailwindNode ?? grammarNode!, "missingLayers", [])
    }
  },
)
