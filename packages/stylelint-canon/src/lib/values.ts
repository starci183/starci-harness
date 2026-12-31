/**
 * Reading CSS values for the token rules: what counts as a token reference, what is written in place of one for type, and what is a colour.
 */
import valueParser from "postcss-value-parser"
import type { Node as ValueNode } from "postcss-value-parser"
import { COLOR_FUNCTION, HEX_COLOR, NAMED_COLORS, PIXEL_LENGTH } from "./brand-value.ts"
import { isKnownToken } from "./vocabulary.ts"

/** Keywords that carry no value of their own: they neither hold a colour nor a length. */
const NEUTRAL = new Set([
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  "currentcolor",
  "transparent",
  "none",
  "auto",
  "normal",
  "0",
])

/** Functions that only combine token values. */
const MATH = new Set(["calc", "min", "max", "clamp"])

/** CSS named colours: a word here is a colour that skipped the token scale. */
const NAMED = new Set(NAMED_COLORS.split("|"))

/** The properties that take a token (or a neutral keyword) for a face: size, family, weight and spacing of type. */
const TYPOGRAPHY = /^(?:font|font-size|font-family|font-weight|line-height|letter-spacing|word-spacing)$/

/** True for a typography property. */
export const isTypography = (prop: string): boolean => TYPOGRAPHY.test(prop.toLowerCase())

/** Owned by `raw-brand-value`, so a token rule never reports it twice. */
const isRawBrand = (node: ValueNode): boolean => {
  if (node.type === "function") return COLOR_FUNCTION.test(`${node.value}(`)
  return node.type === "word" && (HEX_COLOR.test(node.value) || PIXEL_LENGTH.test(node.value))
}

/** Every `var()` in a value, recursively, as `{ name, node }`. */
function varReferences(value: string): { name: string; node: ValueNode }[] {
  const found: { name: string; node: ValueNode }[] = []
  const walk = (nodes: readonly ValueNode[]): void => {
    for (const node of nodes) {
      if (node.type !== "function") continue
      if (node.value.toLowerCase() === "var") {
        const first = node.nodes.find((child) => child.type === "word")
        if (first?.value.startsWith("--")) found.push({ name: first.value, node })
      }
      walk(node.nodes)
    }
  }
  walk(valueParser(value).nodes)
  return found
}

/** The first `var()` naming a custom property outside the vocabulary, or null. */
export function unknownVar(value: string, appTokens: readonly string[]): { name: string; node: ValueNode } | null {
  return varReferences(value).find((entry) => !isKnownToken(entry.name, appTokens)) ?? null
}

/**
 * The first part of a value that is not a token, for a property held strictly: a bare length, number, named
 * colour or foreign function. A `var()` fallback is judged the same way. Raw hex, colour functions and pixel
 * lengths are left to `raw-brand-value`. Returns the offending text, or null.
 */
export function strictProblem(value: string): string | null {
  const check = (nodes: readonly ValueNode[], inMath: boolean): string | null => {
    for (const node of nodes) {
      if (node.type === "space" || node.type === "div" || node.type === "comment") continue
      if (isRawBrand(node)) continue
      if (node.type === "word") {
        const word = node.value.toLowerCase()
        if (NEUTRAL.has(word)) continue
        if (inMath && (/^[+*/-]$/.test(word) || /^-?(?:\d+\.?\d*|\.\d+)$/.test(word))) continue
        return node.value
      }
      if (node.type === "function") {
        const name = node.value.toLowerCase()
        if (name === "var") {
          const rest = node.nodes.findIndex((child) => child.type === "div" && child.value === ",")
          if (rest >= 0) {
            const problem = check(node.nodes.slice(rest + 1), inMath)
            if (problem) return problem
          }
          continue
        }
        if (MATH.has(name)) {
          const problem = check(node.nodes, true)
          if (problem) return problem
          continue
        }
        return valueParser.stringify(node)
      }
      return valueParser.stringify(node)
    }
    return null
  }
  return check(valueParser(value).nodes, false)
}

/** True when a value is made only of `var()` references (and math over them): the shape of an alias token. */
export function isAliasValue(value: string): boolean {
  const nodes = valueParser(value).nodes.filter((node) => node.type !== "space" && node.type !== "comment")
  if (nodes.length === 0) return false
  const ok = (list: readonly ValueNode[], inMath: boolean): boolean =>
    list.every((node) => {
      if (node.type === "space" || node.type === "comment" || node.type === "div") return true
      if (node.type === "word") return inMath && (/^[+*/-]$/.test(node.value) || /^-?(?:\d+\.?\d*|\.\d+)$/.test(node.value))
      if (node.type !== "function") return false
      const name = node.value.toLowerCase()
      if (name === "var") return true
      return MATH.has(name) && ok(node.nodes, true)
    })
  return ok(nodes, false)
}

/** The functions whose result is a colour. */
const COLOUR_FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "color-mix", "light-dark"])

/**
 * True when a value is one colour: a hex, a colour function (`oklch()`, `color-mix()`...), a named colour, `transparent` or `currentcolor`, or a single
 * `var()` of a token with no fallback. A length, a number, a keyword or several values together are not colours. `isTokenName` says which `var()` names count
 * as colour tokens (the theme layer's own and the palette's).
 */
export function isColourValue(value: string, isTokenName: (name: string) => boolean): boolean {
  const nodes = valueParser(value.trim()).nodes.filter((node) => node.type !== "space" && node.type !== "comment")
  const [node] = nodes
  if (nodes.length !== 1 || node === undefined) return false
  if (node.type === "word") {
    const word = node.value.toLowerCase()
    return /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(node.value) || word === "transparent" || word === "currentcolor" || NAMED.has(word)
  }
  if (node.type !== "function") return false
  const name = node.value.toLowerCase()
  if (name === "var") {
    const inner = node.nodes.filter((child) => child.type !== "space")
    return inner.length === 1 && inner[0]?.type === "word" && isTokenName(inner[0].value)
  }
  return COLOUR_FUNCTIONS.has(name) && !PIXEL_LENGTH.test(value)
}
