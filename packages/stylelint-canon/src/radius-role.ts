/**
 * `starci/radius-role` (HFS `fe-style-token-only` `FE_STYLE_TOKEN_ONLY`): an app tunes its corners through ONE knob, HeroUI's `--radius` in brand.css.
 *
 * The Grammar draws every corner at one of six roles (round, pill, surface, item, overlay, chip) derived from `--radius`
 * (`@starci/grammar` `src/common/ramps.css` "CORNERS"). An app that writes a corner in px or rem, sets another radius property
 * (`--field-radius`, a `--radius-*` step, a Grammar radius token or theme hook) or reads a corner token the roles replaced draws a
 * second corner system beside the Grammar's. In every stylesheet, brand.css included:
 *
 *   - a `border-*-radius` value holds no length literal other than 0 (a px, rem, em or % corner);
 *   - no custom property with `radius` in its name is declared, except `--radius` itself;
 *   - no deleted corner token is read.
 */
import valueParser from "postcss-value-parser"
import { makeRule } from "./lib/make-rule.ts"
import { fileKind, fileOf } from "./lib/scope.ts"
import { isPrivateToken } from "./lib/vocabulary.ts"

/** The corner tokens the six roles replaced (`@starci/grammar` 0.64.69). */
export const DELETED_RADIUS_TOKENS: readonly string[] = [
  "--grammar-radius-2xs", "--grammar-radius-xs", "--grammar-radius-sm", "--grammar-radius-md", "--grammar-radius-lg", "--grammar-radius-xl",
  "--grammar-radius-card", "--grammar-button-radius", "--grammar-nav-item-radius", "--grammar-tile-row-radius", "--grammar-tile-head-radius",
  "--starci-core-control-radius", "--starci-core-pill-radius", "--starci-core-surface-radius", "--starci-core-card-radius",
]
const DELETED: ReadonlySet<string> = new Set(DELETED_RADIUS_TOKENS)
const RADIUS_PROPERTY = /^border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/
const LENGTH = /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)$/i
const ZERO = /^-?0*\.?0+(?:px|rem|em|%)?$/i

/** True for a property that sets a corner: its length is this rule's. */
export const isCornerProperty = (prop: string): boolean => RADIUS_PROPERTY.test(prop.toLowerCase())

export const radiusRole = makeRule(
  "radius-role",
  {
    literal: (prop: string, text: string) =>
      `\`${prop}: ${text}\` writes a corner in place. A corner is one of the Grammar's six roles; an app tunes them only through \`--radius\` in brand.css.`,
    knob: (name: string) =>
      `\`${name}\` sets a corner beside the one knob. An app sets only \`--radius\`; every corner (fields through \`--field-radius\` included) derives from it.`,
    deleted: (name: string) => `\`${name}\` is a corner token the Grammar's six roles replaced. Set \`--radius\` and let the role draw the corner.`,
  },
  ({ root, report }) => {
    const kind = fileKind(fileOf(root))
    root.walkDecls((decl) => {
      const prop = decl.prop.toLowerCase()
      // brand.css and globals.css are judged whole by their shape rules, a private token by `no-grammar-private-token`
      if (kind !== "brand" && kind !== "globals" && !isPrivateToken(prop) && prop.startsWith("--") && prop.includes("radius") && prop !== "--radius") report(decl, "knob", [decl.prop], { word: decl.prop })
      valueParser(decl.value).walk((node) => {
        if (node.type === "function" && node.value.toLowerCase() === "var") {
          const name = node.nodes[0]?.value ?? ""
          if (DELETED.has(name)) report(decl, "deleted", [name], { word: name })
          return
        }
        if (node.type === "word" && RADIUS_PROPERTY.test(prop) && LENGTH.test(node.value) && !ZERO.test(node.value)) {
          report(decl, "literal", [decl.prop, node.value], { word: node.value })
        }
        return undefined
      })
    })
  },
  { look: true },
)
