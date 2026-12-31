/**
 * The first "raw brand value" of a CSS value: a colour written as a value (hex, a colour function, a named colour) or a length written in pixels.
 *
 * The patterns have one copy, `@starci/eslint-grammar` (`shared/brand-value`), which `no-raw-brand-value` judges TypeScript with.
 */
import { COLOR_FUNCTION, HEX_COLOR, NAMED_COLORS, PIXEL_LENGTH } from "@starci/eslint-grammar/lib/brand-value.mjs"

export { COLOR_FUNCTION, HEX_COLOR, NAMED_COLORS, PIXEL_LENGTH }

/** A `url(...)` reference: a fragment such as `url(#add)` is an address, not a colour. */
const URL_REFERENCE = /url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\)/gi

/** The properties whose value may hold a colour. */
const COLOR_PROPERTY = /^(?:color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?|outline(?:-color)?|fill|stroke|caret-color|accent-color|text-decoration(?:-color)?|text-emphasis-color|scrollbar-color|stop-color|flood-color|lighting-color|box-shadow|text-shadow|column-rule(?:-color)?)$/i
const NAMED_COLOR = new RegExp(String.raw`(?<![\w-])(?:${NAMED_COLORS})(?![\w-])`, "i")
const NAMED_COLOR_ALONE = new RegExp(String.raw`^(?:${NAMED_COLORS})$`, "i")

/**
 * The named colour (`red`, `navy`) a declaration writes, or null. A colour property reads any word of its value; a custom property
 * only a value that is a named colour by itself, so a font name or an animation name is never taken for one. Quoted strings are skipped.
 */
function namedColorIn(value: string, prop: string): string | null {
  const bare = value.replace(/(["'])(?:\\.|(?!\1).)*\1/g, "").trim()
  if (prop.startsWith("--")) return NAMED_COLOR_ALONE.test(bare) ? bare : null
  return COLOR_PROPERTY.test(prop) ? (NAMED_COLOR.exec(bare)?.[0] ?? null) : null
}

/**
 * The first raw brand value in a CSS value, or null: `{ kind: "color" | "length", value }`.
 * A colour wins over a length, as in the TypeScript rule.
 */
export function findRawBrandValue(text: unknown, prop?: string): { kind: "color" | "length"; value: string } | null {
  if (typeof text !== "string") return null
  const cleaned = text.replace(URL_REFERENCE, "url()")
  const color = HEX_COLOR.exec(cleaned) || COLOR_FUNCTION.exec(cleaned)
  if (color) return { kind: "color", value: color[0].replace(/\($/, "(...)") }
  const named = prop === undefined ? null : namedColorIn(cleaned, prop)
  if (named !== null) return { kind: "color", value: named }
  const length = PIXEL_LENGTH.exec(cleaned)
  if (length) return { kind: "length", value: length[0] }
  return null
}
