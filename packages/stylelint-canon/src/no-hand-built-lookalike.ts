/**
 * `starci/no-hand-built-lookalike` (HFS `fe-style-token-only` `FE_STYLE_TOKEN_ONLY` / A07): a Fragment stylesheet never re-draws a Grammar component.
 *
 * Inspects `@apply` utility lists and plain CSS declarations inside `*.fragment.css` for structural lookalike patterns
 * of seven Grammar components:
 * - `DataTable`: `border-collapse` / `border-separate` / `table-layout` / `display: table`
 * - `Quote`: thick left/inline-start accent bar (`border-l-2`/`border-l-4` or `>= 2px` left border) with inset padding
 * - `Tabs`: active tab underline (`after:absolute` bottom bar or `border-b-2` tab) or timed tab progress bar (`absolute bottom-0 h-0.5` beside a tab item)
 * - `Avatar`: round image crop (`rounded-full` + `object-cover` / `overflow-hidden` fixed square) or round initials circle (`rounded-full` centered fixed square with tinted fill and small/medium type)
 * - `IconTile`: centered fixed-size square (`>= 20px`) with corner radius and surface fill or border
 * - `Badge`: `rounded-full` pill with surface fill or border and compact pill padding
 * - `SurfaceCard`: card corner radius (`>= 8px`, non-pill) with full border or shadow and card padding (or flush-bleed overflow-hidden card container)
 *
 * Plain layout boxes, decorative dots (`< 20px` or uncentered), progress bars without padding, single-side dividers,
 * and image-only frames pass cleanly. A sheet whose Fragment says `reason="external: <product>"` is not judged: it draws another company's
 * screen, whose tiles and cards are that company's (`lib/fragment-owner.ts`).
 */
import type { Rule } from "postcss"
import { makeRule } from "./lib/make-rule.ts"
import { drawsExternalProduct } from "./lib/fragment-owner.ts"
import { fileKind, fileOf } from "./lib/scope.ts"

export type LookalikeKind = "DataTable" | "Quote" | "Tabs" | "Avatar" | "IconTile" | "Badge" | "SurfaceCard"

const underKeyframes = (rule: Rule): boolean => {
  for (let node: unknown = rule.parent; typeof node === "object" && node !== null; node = Reflect.get(node, "parent")) {
    if (Reflect.get(node, "type") === "atrule" && /keyframes$/i.test(String(Reflect.get(node, "name")))) return true
  }
  return false
}

/** Splits an `@apply` parameter string on whitespace outside `[...]`. */
function splitApplyTokens(params: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = -1
  for (let i = 0; i < params.length; i++) {
    const ch = params.charAt(i)
    if (ch === "[") {
      if (start === -1) start = i
      depth++
    } else if (ch === "]") {
      depth = Math.max(0, depth - 1)
    } else if (/\s/.test(ch) && depth === 0) {
      if (start !== -1) {
        out.push(params.slice(start, i))
        start = -1
      }
    } else if (start === -1) {
      start = i
    }
  }
  if (start !== -1) out.push(params.slice(start))
  return out
}

/** Splits a Tailwind token into its variant prefix (if any) and base utility (without trailing `!`). */
function splitVariant(token: string): { variant: string; util: string } {
  let depth = 0
  let lastColon = -1
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]
    if (ch === "[") depth++
    else if (ch === "]") depth = Math.max(0, depth - 1)
    else if (ch === ":" && depth === 0) lastColon = i
  }
  const clean = (s: string): string => s.replace(/!$/, "")
  if (lastColon === -1) return { variant: "", util: clean(token) }
  return { variant: token.slice(0, lastColon), util: clean(token.slice(lastColon + 1)) }
}

/** Parses a CSS length (`16px`, `1.25rem`, `0`) into rem (at 16px/rem), or null if not a fixed length. */
function cssLengthRem(raw: string): number | null {
  const text = raw.trim().toLowerCase()
  if (text === "0") return 0
  const rem = /^(\d+(?:\.\d+)?)rem$/.exec(text)
  if (rem) return Number(rem[1])
  const px = /^(\d+(?:\.\d+)?)px$/.exec(text)
  if (px) return Number(px[1]) / 16
  return null
}

/** Parses a Tailwind spacing/size value (`11`, `0.5`, `px`, `[2.125rem]`, `[20px]`) into rem, or null. */
function twLengthRem(value: string): number | null {
  if (value === "px") return 1 / 16
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value) * 0.25
  const arb = /^\[([^\]]+)\]$/.exec(value)
  if (arb && arb[1] !== undefined) return cssLengthRem(arb[1])
  return null
}

/** Extracts the first fixed CSS length from a shorthand like `2px solid var(--accent)`. */
function firstBorderWidthRem(value: string): number | null {
  for (const part of value.trim().split(/\s+/)) {
    const len = cssLengthRem(part)
    if (len !== null) return len
  }
  return null
}

const NON_PAINT_BG = new Set([
  "transparent",
  "none",
  "current",
  "inherit",
  "auto",
  "cover",
  "contain",
  "center",
  "top",
  "bottom",
  "left",
  "right",
  "fixed",
  "local",
  "scroll",
  "repeat",
  "no-repeat",
  "repeat-x",
  "repeat-y",
  "repeat-round",
  "repeat-space",
])

function isPaintBgUtil(util: string): boolean {
  if (!util.startsWith("bg-")) return false
  const rest = util.slice(3)
  if (NON_PAINT_BG.has(rest)) return false
  if (
    rest.startsWith("clip-") ||
    rest.startsWith("origin-") ||
    rest.startsWith("size-") ||
    rest.startsWith("blend-") ||
    rest.startsWith("linear-") ||
    rest.startsWith("radial-") ||
    rest.startsWith("conic-") ||
    rest.startsWith("gradient-") ||
    rest.startsWith("[linear-gradient") ||
    rest.startsWith("[radial-gradient") ||
    rest.startsWith("[conic-gradient") ||
    rest.startsWith("[url")
  ) {
    return false
  }
  return true
}

function isPaintBgCss(value: string): boolean {
  const v = value.trim().toLowerCase()
  if (!v || v === "none" || v === "transparent" || v === "inherit" || v === "initial" || v === "unset") return false
  if (/^(?:linear|radial|conic)-gradient\(|^url\(/.test(v)) return false
  return true
}

const CARD_RADIUS_UTILS = new Set(["rounded-lg", "rounded-xl", "rounded-2xl", "rounded-3xl"])
const ANY_RADIUS_UTILS = new Set(["rounded", "rounded-xs", "rounded-sm", "rounded-md", "rounded-lg", "rounded-xl", "rounded-2xl", "rounded-3xl", "rounded-full"])

function parseBorderRadiusCss(value: string): { isFull: boolean; isCard: boolean; isAny: boolean } {
  const v = value.trim().toLowerCase()
  if (!v || v === "0" || v === "0px" || v === "none") return { isFull: false, isCard: false, isAny: false }
  if (v === "50%" || v === "100%" || v === "9999px" || v === "999px" || v === "100vmax") {
    return { isFull: true, isCard: false, isAny: true }
  }
  const rem = cssLengthRem(v)
  if (rem !== null) {
    if (rem >= 50) return { isFull: true, isCard: false, isAny: true }
    if (rem >= 0.5) return { isFull: false, isCard: true, isAny: true }
    if (rem > 0) return { isFull: false, isCard: false, isAny: true }
    return { isFull: false, isCard: false, isAny: false }
  }
  if (/var\(--radius/.test(v)) return { isFull: false, isCard: true, isAny: true }
  return { isFull: false, isCard: false, isAny: true }
}

interface RuleTraits {
  rule: Rule
  selector: string
  isFlex: boolean
  isGrid: boolean
  isCentered: boolean
  isInlineOrFlexCenter: boolean
  isRelative: boolean
  isAbsolute: boolean
  isFlexOne: boolean
  hasCursorPointer: boolean
  fixedSquareRem: number | null
  fixedHeightRem: number | null
  isRoundedFull: boolean
  isCardRadius: boolean
  isLargeCardRadius: boolean
  isAnyRadius: boolean
  hasBg: boolean
  hasFullBorder: boolean
  hasBorderTransparent: boolean
  hasBorderNone: boolean
  hasShadow: boolean
  hasOverflowHidden: boolean
  padXRem: number | null
  padYRem: number | null
  padLeftRem: number | null
  hasGap: boolean
  hasObjectCover: boolean
  hasSmallOrMediumText: boolean
  hasForegroundOrAccentText: boolean
  hasThickLeftBorder: boolean
  hasTableDecl: boolean
  hasAfterUnderline: boolean
  hasBottomBorder2: boolean
  isBottomBar: boolean
  isPlainAfterUnderline: boolean
}

function extractTraits(rule: Rule): RuleTraits {
  const baseUtils: string[] = []
  const afterUtils: string[] = []
  const imgUtils: string[] = []
  const decls = new Map<string, string>()

  rule.each((child) => {
    if (child.type === "atrule" && child.name.toLowerCase() === "apply") {
      for (const raw of splitApplyTokens(child.params)) {
        const { variant, util } = splitVariant(raw)
        if (!util) continue
        if (variant === "") baseUtils.push(util)
        else if (variant === "after") afterUtils.push(util)
        else if (variant === "[&_img]" || variant === "[&>img]") imgUtils.push(util)
      }
    } else if (child.type === "decl") {
      decls.set(child.prop.toLowerCase(), child.value.trim().toLowerCase())
    }
  })

  const has = (u: string): boolean => baseUtils.includes(u)
  const display = decls.get("display") ?? ""

  const isFlex = has("flex") || has("inline-flex") || display === "flex" || display === "inline-flex"
  const isGrid = has("grid") || has("inline-grid") || display === "grid" || display === "inline-grid"
  const alignCenter = has("items-center") || decls.get("align-items") === "center"
  const justifyCenter = has("justify-center") || decls.get("justify-content") === "center"
  const placeCenter = has("place-items-center") || decls.get("place-items") === "center"
  const isCentered = (isFlex && alignCenter && justifyCenter) || (isGrid && placeCenter) || (isGrid && alignCenter && justifyCenter)
  const isInlineOrFlexCenter = (isFlex || isGrid) && (alignCenter || placeCenter)

  const position = decls.get("position") ?? ""
  const isRelative = has("relative") || position === "relative"
  const isAbsolute = has("absolute") || position === "absolute"
  const isFlexOne = has("flex-1") || (decls.get("flex") ?? "").startsWith("1")
  const hasCursorPointer = has("cursor-pointer") || decls.get("cursor") === "pointer"

  // Size parsing
  let sizeRem: number | null = null
  let wRem: number | null = null
  let hRem: number | null = null
  for (const u of baseUtils) {
    if (u.startsWith("size-")) {
      const parsed = twLengthRem(u.slice(5))
      if (parsed !== null) sizeRem = parsed
    } else if (u.startsWith("w-")) {
      const parsed = twLengthRem(u.slice(2))
      if (parsed !== null) wRem = parsed
    } else if (u.startsWith("h-")) {
      const parsed = twLengthRem(u.slice(2))
      if (parsed !== null) hRem = parsed
    }
  }
  const cssW = cssLengthRem(decls.get("width") ?? decls.get("inline-size") ?? "")
  const cssH = cssLengthRem(decls.get("height") ?? decls.get("block-size") ?? "")
  if (wRem === null && cssW !== null) wRem = cssW
  if (hRem === null && cssH !== null) hRem = cssH

  const fixedSquareRem =
    sizeRem !== null
      ? sizeRem
      : wRem !== null && hRem !== null && wRem > 0 && Math.abs(wRem - hRem) <= 0.125
        ? wRem
        : null
  const fixedHeightRem = sizeRem ?? hRem

  // Radius parsing
  let isRoundedFull = has("rounded-full")
  let isCardRadius = baseUtils.some((u) => CARD_RADIUS_UTILS.has(u))
  let isLargeCardRadius = has("rounded-2xl") || has("rounded-3xl")
  let isAnyRadius = baseUtils.some((u) => ANY_RADIUS_UTILS.has(u))
  for (const u of baseUtils) {
    const arb = /^rounded-\[([^\]]+)\]$/.exec(u)
    if (arb && arb[1] !== undefined) {
      isAnyRadius = true
      const rem = cssLengthRem(arb[1])
      if (rem !== null) {
        if (rem >= 50) isRoundedFull = true
        else if (rem >= 0.5) {
          isCardRadius = true
          if (rem >= 1) isLargeCardRadius = true
        }
      }
    }
  }
  const cssRadius = decls.get("border-radius")
  if (cssRadius !== undefined) {
    const parsed = parseBorderRadiusCss(cssRadius)
    if (parsed.isFull) isRoundedFull = true
    if (parsed.isCard) isCardRadius = true
    if (parsed.isAny) isAnyRadius = true
    const rem = cssLengthRem(cssRadius)
    if (rem !== null && rem >= 1 && rem < 50) isLargeCardRadius = true
  }

  // Paint, border, shadow, overflow
  const hasBg =
    baseUtils.some(isPaintBgUtil) ||
    isPaintBgCss(decls.get("background-color") ?? "") ||
    isPaintBgCss(decls.get("background") ?? "")

  const hasBorderTransparent = has("border-transparent") || (decls.get("border-color") ?? "") === "transparent"
  const hasBorderNone = has("border-0") || has("border-none") || decls.get("border") === "none" || decls.get("border") === "0"

  const hasFullBorderUtil = baseUtils.some((u) => {
    if (u === "border") return true
    if (/^border-(?:2|4|8)$/.test(u)) return true
    const arb = /^border-\[([^\]]+)\]$/.exec(u)
    if (arb && arb[1] !== undefined) {
      const rem = cssLengthRem(arb[1])
      return rem !== null && rem > 0
    }
    return false
  })
  const cssBorder = decls.get("border")
  const cssBorderW = decls.get("border-width")
  const hasFullBorderCss =
    (cssBorder !== undefined && cssBorder !== "none" && cssBorder !== "0" && !cssBorder.includes("transparent")) ||
    (cssBorderW !== undefined && (cssLengthRem(cssBorderW) ?? 0) > 0)
  const hasFullBorder = !hasBorderNone && !hasBorderTransparent && (hasFullBorderUtil || hasFullBorderCss)

  const hasShadowUtil = baseUtils.some((u) => {
    if (u === "shadow-none") return false
    if (u === "shadow" || /^shadow-(?:2xs|xs|sm|md|lg|xl|2xl)$/.test(u)) return true
    if (/^shadow-\[(?!inset_)/.test(u)) return true
    return false
  })
  const cssShadow = decls.get("box-shadow")
  const hasShadowCss = cssShadow !== undefined && cssShadow !== "none" && !cssShadow.startsWith("inset ")
  const hasShadow = hasShadowUtil || hasShadowCss

  const hasOverflowHidden =
    has("overflow-hidden") ||
    has("overflow-clip") ||
    decls.get("overflow") === "hidden" ||
    decls.get("overflow") === "clip"

  // Padding parsing
  let pAll: number | null = null
  let pX: number | null = null
  let pY: number | null = null
  let pL: number | null = null
  let pR: number | null = null
  let pT: number | null = null
  let pB: number | null = null
  for (const u of baseUtils) {
    if (u.startsWith("p-")) pAll = twLengthRem(u.slice(2)) ?? pAll
    else if (u.startsWith("px-")) pX = twLengthRem(u.slice(3)) ?? pX
    else if (u.startsWith("py-")) pY = twLengthRem(u.slice(3)) ?? pY
    else if (u.startsWith("pl-") || u.startsWith("ps-")) pL = twLengthRem(u.slice(3)) ?? pL
    else if (u.startsWith("pr-") || u.startsWith("pe-")) pR = twLengthRem(u.slice(3)) ?? pR
    else if (u.startsWith("pt-")) pT = twLengthRem(u.slice(3)) ?? pT
    else if (u.startsWith("pb-")) pB = twLengthRem(u.slice(3)) ?? pB
  }
  const cssPad = decls.get("padding")
  if (cssPad !== undefined) {
    const parts = cssPad.split(/\s+/).map(cssLengthRem).filter((n): n is number => n !== null)
    const [p0 = null, p1 = null, p2 = null, p3 = null] = parts
    if (parts.length === 1) {
      pAll = pAll ?? p0
    } else if (parts.length === 2) {
      pY = pY ?? p0
      pX = pX ?? p1
    } else if (parts.length === 3) {
      pT = pT ?? p0
      pX = pX ?? p1
      pB = pB ?? p2
    } else if (parts.length >= 4) {
      pT = pT ?? p0
      pR = pR ?? p1
      pB = pB ?? p2
      pL = pL ?? p3
    }
  }
  const cssPadInline = cssLengthRem(decls.get("padding-inline") ?? "")
  const cssPadBlock = cssLengthRem(decls.get("padding-block") ?? "")
  const cssPadLeft = cssLengthRem(decls.get("padding-left") ?? decls.get("padding-inline-start") ?? "")
  const cssPadRight = cssLengthRem(decls.get("padding-right") ?? decls.get("padding-inline-end") ?? "")
  const cssPadTop = cssLengthRem(decls.get("padding-top") ?? decls.get("padding-block-start") ?? "")
  const cssPadBottom = cssLengthRem(decls.get("padding-bottom") ?? decls.get("padding-block-end") ?? "")
  if (cssPadInline !== null) pX = pX ?? cssPadInline
  if (cssPadBlock !== null) pY = pY ?? cssPadBlock
  if (cssPadLeft !== null) pL = pL ?? cssPadLeft
  if (cssPadRight !== null) pR = pR ?? cssPadRight
  if (cssPadTop !== null) pT = pT ?? cssPadTop
  if (cssPadBottom !== null) pB = pB ?? cssPadBottom

  const padXRem = pX ?? pAll ?? (pL !== null && pR !== null ? Math.min(pL, pR) : null)
  const padYRem = pY ?? pAll ?? (pT !== null && pB !== null ? Math.min(pT, pB) : null)
  const padLeftRem = pL ?? pX ?? pAll

  const hasGap = baseUtils.some((u) => u.startsWith("gap-")) || decls.has("gap")

  // Image, text, quote, table, tab specifics
  const hasObjectCover =
    has("object-cover") ||
    imgUtils.includes("object-cover") ||
    decls.get("object-fit") === "cover"

  const fontWeight = decls.get("font-weight") ?? ""
  const fontSizeRem = cssLengthRem(decls.get("font-size") ?? "")
  const hasSmallOrMediumText =
    has("text-xs") ||
    has("font-medium") ||
    has("font-semibold") ||
    has("font-bold") ||
    baseUtils.some((u) => {
      const m = /^text-\[([^\]]+)\]$/.exec(u)
      if (!m || m[1] === undefined) return false
      const rem = cssLengthRem(m[1])
      return rem !== null && rem > 0 && rem <= 0.8125
    }) ||
    (fontSizeRem !== null && fontSizeRem > 0 && fontSizeRem <= 0.8125) ||
    /^(?:500|600|700|bold)$/.test(fontWeight)

  const hasForegroundOrAccentText =
    has("text-foreground") || baseUtils.some((u) => u.startsWith("text-accent"))

  // Quote thick left border (>= 2px)
  const hasThickLeftBorderUtil = baseUtils.some((u) => {
    if (/^border-[ls]-(?:2|4|8)$/.test(u)) return true
    const arb = /^border-[ls]-\[([^\]]+)\]$/.exec(u)
    if (arb && arb[1] !== undefined) {
      const rem = cssLengthRem(arb[1])
      return rem !== null && rem >= 2 / 16
    }
    return false
  })
  const cssBorderLeft = decls.get("border-left") ?? decls.get("border-inline-start") ?? ""
  const cssBorderLeftW = firstBorderWidthRem(cssBorderLeft) ?? cssLengthRem(decls.get("border-left-width") ?? decls.get("border-inline-start-width") ?? "")
  const hasThickLeftBorderCss =
    cssBorderLeftW !== null && cssBorderLeftW >= 2 / 16 && !cssBorderLeft.includes("none") && !cssBorderLeft.includes("transparent")
  const hasThickLeftBorder = !hasBorderTransparent && (hasThickLeftBorderUtil || hasThickLeftBorderCss)

  // Table declarations
  const hasTableDecl =
    has("border-collapse") ||
    has("border-separate") ||
    has("table-fixed") ||
    decls.get("border-collapse") === "collapse" ||
    decls.get("border-collapse") === "separate" ||
    decls.get("table-layout") === "fixed" ||
    display === "table"

  // Tab underline via after: utilities
  const hasAfterUnderline =
    afterUtils.includes("absolute") &&
    afterUtils.some((u) => u === "bottom-0" || u === "-bottom-px" || u === "bottom-px" || /^-?bottom-/.test(u)) &&
    afterUtils.some(isPaintBgUtil) &&
    afterUtils.some((u) => {
      if (u === "h-0.5" || u === "h-px" || u === "h-1") return true
      const m = /^h-\[([^\]]+)\]$/.exec(u)
      if (!m || m[1] === undefined) return false
      const rem = cssLengthRem(m[1])
      return rem !== null && rem > 0 && rem <= 0.25
    })

  // Tab bottom border (>= 2px)
  const hasBottomBorder2Util = baseUtils.some((u) => {
    if (u === "border-b-2") return true
    const arb = /^border-b-\[([^\]]+)\]$/.exec(u)
    if (arb && arb[1] !== undefined) {
      const rem = cssLengthRem(arb[1])
      return rem !== null && rem >= 2 / 16 && rem <= 4 / 16
    }
    return false
  })
  const cssBorderBottom = decls.get("border-bottom") ?? ""
  const cssBorderBottomW = firstBorderWidthRem(cssBorderBottom) ?? cssLengthRem(decls.get("border-bottom-width") ?? "")
  const hasBottomBorder2Css =
    cssBorderBottomW !== null && cssBorderBottomW >= 2 / 16 && cssBorderBottomW <= 4 / 16 && !cssBorderBottom.includes("none") && !cssBorderBottom.includes("transparent")
  const hasBottomBorder2 = !hasBorderTransparent && (hasBottomBorder2Util || hasBottomBorder2Css)

  // Absolute bottom thin indicator bar (timed tab progress bar)
  const isBottomBar =
    isAbsolute &&
    (has("bottom-0") || has("-bottom-px") || has("bottom-px") || decls.get("bottom") === "0" || decls.get("bottom") === "0px" || decls.get("bottom") === "-1px") &&
    (baseUtils.some((u) => u.startsWith("inset-x-")) || (decls.has("left") && decls.has("right"))) &&
    hasBg &&
    fixedHeightRem !== null &&
    fixedHeightRem > 0 &&
    fixedHeightRem <= 0.25

  // Plain CSS `::after` rule implementing a tab underline
  const isPlainAfterUnderline =
    /::?after\s*$/.test(rule.selector.trim()) &&
    isBottomBar

  return {
    rule,
    selector: rule.selector.trim(),
    isFlex,
    isGrid,
    isCentered,
    isInlineOrFlexCenter,
    isRelative,
    isAbsolute,
    isFlexOne,
    hasCursorPointer,
    fixedSquareRem,
    fixedHeightRem,
    isRoundedFull,
    isCardRadius,
    isLargeCardRadius,
    isAnyRadius,
    hasBg,
    hasFullBorder,
    hasBorderTransparent,
    hasBorderNone,
    hasShadow,
    hasOverflowHidden,
    padXRem,
    padYRem,
    padLeftRem,
    hasGap,
    hasObjectCover,
    hasSmallOrMediumText,
    hasForegroundOrAccentText,
    hasThickLeftBorder,
    hasTableDecl,
    hasAfterUnderline,
    hasBottomBorder2,
    isBottomBar,
    isPlainAfterUnderline,
  }
}

function classify(t: RuleTraits, sheetHasTabItem: boolean): LookalikeKind | null {
  // 1. DataTable
  if (t.hasTableDecl) return "DataTable"

  // 2. Quote (thick left/inline-start accent bar with inset padding)
  if (t.hasThickLeftBorder && t.padLeftRem !== null && t.padLeftRem >= 0.5) return "Quote"

  // 3. Tabs (active tab underline or timed tab progress bar)
  if (t.isRelative && t.isInlineOrFlexCenter && t.hasAfterUnderline) return "Tabs"
  if (t.isPlainAfterUnderline && sheetHasTabItem) return "Tabs"
  if (
    t.isInlineOrFlexCenter &&
    t.hasBottomBorder2 &&
    (t.hasCursorPointer || (t.fixedHeightRem !== null && t.fixedHeightRem >= 2 && t.fixedHeightRem <= 3.5)) &&
    (t.hasSmallOrMediumText || t.hasForegroundOrAccentText)
  ) {
    return "Tabs"
  }
  if (t.isBottomBar && sheetHasTabItem) return "Tabs"

  // 4. Avatar (round image crop OR round fixed-size initials circle)
  if (t.isRoundedFull && t.hasObjectCover) return "Avatar"
  if (t.isRoundedFull && t.hasOverflowHidden && t.fixedSquareRem !== null && t.fixedSquareRem >= 1.25) return "Avatar"
  if (
    t.isRoundedFull &&
    t.isCentered &&
    t.fixedSquareRem !== null &&
    t.fixedSquareRem >= 1.5 &&
    t.hasBg &&
    t.hasSmallOrMediumText
  ) {
    return "Avatar"
  }

  // 5. IconTile (fixed square >= 20px, centered, rounded, tinted or bordered)
  if (
    t.isCentered &&
    t.fixedSquareRem !== null &&
    t.fixedSquareRem >= 1.25 &&
    t.isAnyRadius &&
    (t.hasBg || t.hasFullBorder)
  ) {
    return "IconTile"
  }

  // 6. Badge (rounded-full pill with surface paint/border and compact pill padding)
  if (
    t.isRoundedFull &&
    t.fixedSquareRem === null &&
    (t.hasBg || t.hasFullBorder) &&
    t.padXRem !== null &&
    t.padXRem > 0 &&
    t.padXRem <= 1.1 &&
    !t.isFlexOne
  ) {
    const compactPy = t.padYRem !== null && t.padYRem > 0 && t.padYRem <= 0.45
    const compactH = t.fixedHeightRem !== null && t.fixedHeightRem >= 1 && t.fixedHeightRem <= 2.25
    // Exclude segmented control wrappers that have only a border + tiny padding + gap with no fill.
    const isBorderedGapShell = !t.hasBg && t.hasGap && t.padXRem <= 0.25
    if ((compactPy || compactH) && !isBorderedGapShell) return "Badge"
  }

  // 7. SurfaceCard (card radius >= 8px, bordered or shadowed, with card padding or flush-bleed container)
  if (t.isCardRadius && !t.isRoundedFull && (t.hasFullBorder || t.hasShadow)) {
    const hasCardPadding = t.padXRem !== null && t.padXRem >= 0.75 && t.padYRem !== null && t.padYRem >= 0.625
    const hasFlushBleedCard =
      t.hasBg &&
      t.hasOverflowHidden &&
      (t.hasShadow || t.isGrid || t.isFlex || t.isLargeCardRadius)
    if (hasCardPadding || hasFlushBleedCard) return "SurfaceCard"
  }

  return null
}

const SUGGESTION: Record<LookalikeKind, string> = {
  DataTable: "DataTable",
  Quote: "Quote",
  Tabs: "Tabs",
  Avatar: "Avatar",
  IconTile: "IconTile (or Avatar for initials)",
  Badge: "Badge",
  SurfaceCard: "SurfaceCard",
}

export const noHandBuiltLookalike = makeRule(
  "no-hand-built-lookalike",
  {
    lookalike: (selector: string, kind: LookalikeKind) =>
      `\`${selector}\` hand-builds a \`${kind}\` lookalike in a Fragment stylesheet. Compose Grammar's \`${SUGGESTION[kind]}\` instead; only a sheet whose Fragment says \`reason="external: <product>"\` draws such a part itself.`,
  },
  ({ root, report }) => {
    const file = fileOf(root)
    if (fileKind(file) !== "fragment" || drawsExternalProduct(file)) return

    const collected: RuleTraits[] = []
    root.walkRules((rule) => {
      if (underKeyframes(rule)) return
      collected.push(extractTraits(rule))
    })

    const sheetHasTabItem = collected.some(
      (t) =>
        t.isRelative &&
        t.isInlineOrFlexCenter &&
        (t.hasCursorPointer || (t.fixedHeightRem !== null && t.fixedHeightRem >= 2 && t.fixedHeightRem <= 3.5)),
    )

    for (const traits of collected) {
      const kind = classify(traits, sheetHasTabItem)
      if (kind !== null) {
        report(traits.rule, "lookalike", [traits.selector, kind], { word: traits.selector })
      }
    }
  },
)
