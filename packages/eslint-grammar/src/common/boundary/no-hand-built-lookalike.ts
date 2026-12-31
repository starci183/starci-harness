import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { attributeOf, grammarName, nameOf, renderedChildren, stringProp } from "../../lib/grammar-jsx.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import type { Context, Node } from "../../lib/types.ts"
import { importOf } from "../../shared/bindings.ts"
import { baseName, isProductSource } from "../../shared/scope.ts"

/**
 * The hand-built lookalike guard (`no-hand-built-lookalike`, Wave 1 A07-01):
 * blocks TSX elements and `classNames.ts` constants that re-draw an existing Grammar component
 * (`IconTile`, `Badge`, `Avatar`, `SurfaceCard`, `Tabs`).
 *
 * Runs everywhere in product source, including inside `<Fragment reason>` regions.
 * Plain layout boxes without tint or radius pass.
 */

const BOX_TAGS = new Set(["div", "span", "figure", "i", "p", "section", "aside", "li"])
const BADGE_TAGS = new Set(["span", "small", "em", "strong", "label"])
const CARD_TAGS = new Set(["div", "section", "article", "aside", "li", "a"])
const TAB_CONTAINER_TAGS = new Set(["div", "nav", "ul", "ol", "header", "section"])
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"])
const GRAMMAR_HEADINGS = new Set(["Heading", "Title"])

const GLYPH_PACKAGES = [
  "@heroicons/",
  "@starci/heroicons",
  "lucide-react",
  "@phosphor-icons/",
  "@tabler/icons",
  "react-icons",
  "@fortawesome/",
  "react-feather",
]

const ICON_NAME_PATTERN = /(?:^Hero[A-Z]|Icon$|Glyph$|^Lucide[A-Z])/
const INITIALS_NAME_PATTERN = /(?:initial|avatar)/i
const SHORT_INITIALS_TEXT = /^[\p{L}\p{N}]{1,3}$/u

/** Strip responsive/state variant prefixes and `!` important flags; skip arbitrary child selectors (`[&_...]:...`). */
const normalizeToken = (raw: string): string | null => {
  const trimmed = raw.trim()
  if (trimmed === "" || trimmed.startsWith("[")) return null
  const withoutVariants = trimmed.replace(/^(?:[a-z0-9-]+:)+/, "")
  if (withoutVariants.startsWith("[")) return null
  const bare = withoutVariants.replace(/^!/, "").replace(/!$/, "")
  return bare === "" ? null : bare
}

/** Split one or more class strings into normalized Tailwind/utility tokens. */
const tokenize = (text: string): readonly string[] => {
  const out: string[] = []
  for (const raw of text.split(/\s+/)) {
    const bare = normalizeToken(raw)
    if (bare !== null) out.push(bare)
  }
  return out
}

const BG_NON_PAINT = /^bg-(?:transparent|none|current|inherit|clip-|origin-|repeat|no-repeat|fixed$|local$|scroll$|auto$|cover$|contain$|center$|top$|bottom$|left$|right$|gradient-|linear-|radial-|conic-|opacity-)/
const hasBg = (tokens: readonly string[]): boolean => tokens.some((t) => t.startsWith("bg-") && !BG_NON_PAINT.test(t))

const RADIUS_TOKEN = /^rounded(?:-(?:xs|sm|md|lg|xl|2xl|3xl|full|\[[^\]]+\]))?$/
const hasRadius = (tokens: readonly string[]): boolean => tokens.some((t) => RADIUS_TOKEN.test(t))
const hasRoundedFull = (tokens: readonly string[]): boolean => tokens.includes("rounded-full")

const FIXED_DIMENSION = /^(?:\d+(?:\.\d+)?|\[[^\]]+\])$/
const hasFixedSize = (tokens: readonly string[]): boolean => {
  if (tokens.some((t) => t.startsWith("size-") && FIXED_DIMENSION.test(t.slice(5)))) return true
  const hasW = tokens.some((t) => t.startsWith("w-") && FIXED_DIMENSION.test(t.slice(2)))
  const hasH = tokens.some((t) => t.startsWith("h-") && FIXED_DIMENSION.test(t.slice(2)))
  return hasW && hasH
}

const PADDING_ALL = /^p-(?!0$)(?:\d+(?:\.\d+)?|\[[^\]]+\])$/
const PADDING_X = /^px-(?!0$)(?:\d+(?:\.\d+)?|\[[^\]]+\])$/
const PADDING_Y = /^py-(?!0$)(?:\d+(?:\.\d+)?|\[[^\]]+\])$/
const PADDING_SIDE = /^p[tblrse]-(?!0$)(?:\d+(?:\.\d+)?|\[[^\]]+\])$/
const hasPadding = (tokens: readonly string[]): boolean =>
  tokens.some((t) => PADDING_ALL.test(t) || PADDING_X.test(t) || PADDING_Y.test(t) || PADDING_SIDE.test(t))
const hasHorizontalPadding = (tokens: readonly string[]): boolean =>
  tokens.some((t) => PADDING_ALL.test(t) || PADDING_X.test(t)) ||
  (tokens.some((t) => /^pl-(?!0$)/.test(t)) && tokens.some((t) => /^pr-(?!0$)/.test(t)))

const SMALL_TEXT = /^(?:text-(?:xs|2xs|\[(?:1[0-3]px|0\.[678]\d*rem)\])|starci-type-(?:badge|caption))$/
const hasSmallText = (tokens: readonly string[]): boolean => tokens.some((t) => SMALL_TEXT.test(t))

const BORDER_NON_EDGE = /^border-(?:0|none|transparent|collapse|separate|solid|dashed|dotted|double|hidden|spacing|[trblxy](?:-|$)|[se](?:-|$))/
const hasBorder = (tokens: readonly string[]): boolean =>
  tokens.some((t) => t === "border" || (t.startsWith("border-") && !BORDER_NON_EDGE.test(t)))

const SHADOW_TOKEN = /^shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl|inner|\[[^\]]+\]))?$/
const hasShadow = (tokens: readonly string[]): boolean => tokens.some((t) => SHADOW_TOKEN.test(t))

const hasCentering = (tokens: readonly string[]): boolean =>
  (tokens.includes("items-center") && tokens.includes("justify-center")) || tokens.includes("place-items-center")

const hasOverflowHidden = (tokens: readonly string[]): boolean =>
  tokens.includes("overflow-hidden") || tokens.includes("overflow-clip")

const hasObjectCover = (tokens: readonly string[]): boolean => tokens.includes("object-cover")

const hasInlineBox = (tokens: readonly string[]): boolean =>
  tokens.includes("inline-flex") || tokens.includes("inline-block") || tokens.includes("inline-grid")

const ACTIVE_UNDERLINE = /^(?:underline|border-b(?:-(?:[1248]|\[[^\]]+\]|accent|primary|foreground|current|[a-z]+-\d+))?)$/
const hasActiveUnderline = (tokens: readonly string[]): boolean => {
  if (tokens.includes("border-b-0") || tokens.includes("border-b-transparent") || tokens.includes("border-transparent")) {
    return tokens.includes("underline")
  }
  return tokens.some((t) => ACTIVE_UNDERLINE.test(t))
}

const TITLE_TYPE_CLASS = /^starci-type-title-/
const hasTitleTypeClass = (tokens: readonly string[]): boolean => tokens.some((t) => TITLE_TYPE_CLASS.test(t))

/** Collect same-file `const` string/array/template bindings so `className={TILE}` resolves locally. */
const collectLocalClassBindings = (program: TSESTree.Program): Map<string, string> => {
  const bindings = new Map<string, string>()
  const extract = (node: TSESTree.Node | null | undefined): string | null => {
    if (node === null || node === undefined) return null
    if (node.type === "Literal" && typeof node.value === "string") return node.value
    if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
      return node.quasis.map((q) => q.value.cooked ?? "").join(" ")
    }
    if (node.type === "ArrayExpression") {
      const parts = node.elements
        .map((el) => (el !== null && el.type !== "SpreadElement" ? extract(el) : null))
        .filter((s): s is string => s !== null && s !== "")
      return parts.length > 0 ? parts.join(" ") : null
    }
    if (node.type === "CallExpression") {
      if (node.callee.type === "MemberExpression" && !node.callee.computed && node.callee.property.type === "Identifier" && node.callee.property.name === "join") {
        return extract(node.callee.object)
      }
      if (node.callee.type === "Identifier" && (node.callee.name === "cn" || node.callee.name === "clsx" || node.callee.name === "twMerge")) {
        const parts = node.arguments
          .map((arg) => (arg.type !== "SpreadElement" ? extract(arg) : null))
          .filter((s): s is string => s !== null && s !== "")
        return parts.length > 0 ? parts.join(" ") : null
      }
    }
    if (node.type === "Identifier") return bindings.get(node.name) ?? null
    if (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression" || node.type === "TSNonNullExpression") {
      return extract(node.expression)
    }
    return null
  }
  for (const stmt of program.body) {
    const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
    if (decl?.type !== "VariableDeclaration") continue
    for (const d of decl.declarations) {
      if (d.id.type !== "Identifier" || d.init === null) continue
      const text = extract(d.init)
      if (text !== null) bindings.set(d.id.name, text)
    }
  }
  return bindings
}

interface ClassResolution {
  /** All static tokens resolved across the expression (union of branches for conditionals). */
  readonly tokens: readonly string[]
  /** Whether the class expression has a conditional branch (`cond ? A : B`, `cond && A`). */
  readonly isConditional: boolean
  /** Tokens from each conditional branch separately (when conditional). */
  readonly branches: readonly (readonly string[])[]
}

const resolveClassExpression = (node: TSESTree.Node | null | undefined, bindings: ReadonlyMap<string, string>): ClassResolution => {
  if (node === null || node === undefined) return { tokens: [], isConditional: false, branches: [] }
  if (node.type === "JSXExpressionContainer") return resolveClassExpression(node.expression, bindings)
  if (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression" || node.type === "TSNonNullExpression") {
    return resolveClassExpression(node.expression, bindings)
  }
  if (node.type === "Literal" && typeof node.value === "string") {
    const tokens = tokenize(node.value)
    return { tokens, isConditional: false, branches: [tokens] }
  }
  if (node.type === "Identifier") {
    const bound = bindings.get(node.name)
    const tokens = bound === undefined ? [] : tokenize(bound)
    return { tokens, isConditional: false, branches: [tokens] }
  }
  if (node.type === "TemplateLiteral") {
    const staticTokens = node.quasis.flatMap((q) => tokenize(q.value.cooked ?? ""))
    let isConditional = false
    const branches: (readonly string[])[] = []
    const exprTokens: string[] = []
    for (const expr of node.expressions) {
      const sub = resolveClassExpression(expr, bindings)
      if (sub.isConditional) {
        isConditional = true
        for (const b of sub.branches) branches.push([...staticTokens, ...b])
      }
      exprTokens.push(...sub.tokens)
    }
    const all = [...staticTokens, ...exprTokens]
    return { tokens: all, isConditional, branches: isConditional ? branches : [all] }
  }
  if (node.type === "ConditionalExpression") {
    const left = resolveClassExpression(node.consequent, bindings)
    const right = resolveClassExpression(node.alternate, bindings)
    return {
      tokens: [...left.tokens, ...right.tokens],
      isConditional: true,
      branches: [...left.branches, ...right.branches],
    }
  }
  if (node.type === "LogicalExpression") {
    const right = resolveClassExpression(node.right, bindings)
    return {
      tokens: right.tokens,
      isConditional: true,
      branches: [...right.branches, []],
    }
  }
  if (node.type === "ArrayExpression") {
    const parts = node.elements
      .filter((el): el is TSESTree.Expression => el !== null && el.type !== "SpreadElement")
      .map((el) => resolveClassExpression(el, bindings))
    return {
      tokens: parts.flatMap((p) => p.tokens),
      isConditional: parts.some((p) => p.isConditional),
      branches: parts.flatMap((p) => p.branches),
    }
  }
  if (node.type === "CallExpression") {
    if (node.callee.type === "MemberExpression" && !node.callee.computed && node.callee.property.type === "Identifier" && node.callee.property.name === "join") {
      return resolveClassExpression(node.callee.object, bindings)
    }
    if (node.callee.type === "Identifier" && (node.callee.name === "cn" || node.callee.name === "clsx" || node.callee.name === "twMerge")) {
      const parts = node.arguments
        .filter((arg): arg is TSESTree.Expression => arg.type !== "SpreadElement")
        .map((arg) => resolveClassExpression(arg, bindings))
      return {
        tokens: parts.flatMap((p) => p.tokens),
        isConditional: parts.some((p) => p.isConditional),
        branches: parts.flatMap((p) => p.branches),
      }
    }
  }
  return { tokens: [], isConditional: false, branches: [] }
}

const classOfElement = (opening: TSESTree.JSXOpeningElement, bindings: ReadonlyMap<string, string>): ClassResolution => {
  const attr = attributeOf(opening, "className") ?? attributeOf(opening, "class")
  return resolveClassExpression(attr?.value, bindings)
}

/** True when a JSX element is an icon (`<svg>`, `<Icon>`, `<Hero*>`, `<*Icon>`, or imported from a glyph library). */
const isIconElement = (context: Context, node: Node): boolean => {
  if (node.type === "JSXElement") {
    const tag = nameOf(node.openingElement.name)
    if (tag === null) return false
    if (tag === "svg" || tag === "Icon" || ICON_NAME_PATTERN.test(tag)) return true
    if (node.openingElement.name.type === "JSXIdentifier" && /^[A-Z]/.test(tag)) {
      const origin = importOf(context, node.openingElement.name)
      if (origin !== null && origin !== undefined && GLYPH_PACKAGES.some((pkg) => origin.source === pkg || origin.source.startsWith(pkg))) {
        return true
      }
    }
    return false
  }
  if (node.type === "Identifier") return /^(?:icon|glyph)$/i.test(node.name)
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    return /^(?:icon|glyph)$/i.test(node.property.name)
  }
  return false
}

/** True when a JSX element is a raw `<img>` or a non-Grammar `<Image>`. */
const isRawImageElement = (context: Context, node: Node): boolean => {
  if (node.type !== "JSXElement") return false
  const tag = nameOf(node.openingElement.name)
  if (tag === "img") return true
  if (tag === "Image" && grammarName(context, node.openingElement) === null) return true
  return false
}

/** True when a single child looks like user initials (`"AB"`, `{initials}`, `{initialsOf(...)}`). */
const isInitialsExpression = (node: Node): boolean => {
  if (node.type === "JSXText") return SHORT_INITIALS_TEXT.test(node.value.trim())
  if (node.type === "Literal" && typeof node.value === "string") return SHORT_INITIALS_TEXT.test(node.value.trim())
  if (node.type === "Identifier") return INITIALS_NAME_PATTERN.test(node.name)
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    return INITIALS_NAME_PATTERN.test(node.property.name)
  }
  if (node.type === "CallExpression") {
    const callee = node.callee
    const fnName = callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" ? callee.property.name : null
    if (fnName !== null && INITIALS_NAME_PATTERN.test(fnName)) return true
  }
  return false
}

/** True when a container holds a heading (h1-h6, Grammar Heading/Title, or title typography class) within shallow depth. */
const hasHeadingChild = (context: Context, element: TSESTree.JSXElement, bindings: ReadonlyMap<string, string>, depth = 0): boolean => {
  if (depth > 2) return false
  for (const child of renderedChildren(element.children)) {
    if (child.type !== "JSXElement") continue
    const tag = nameOf(child.openingElement.name)
    if (tag === null) continue
    if (HEADING_TAGS.has(tag)) return true
    const gName = grammarName(context, child.openingElement)
    if (gName !== null && GRAMMAR_HEADINGS.has(gName)) return true
    if (tag === "p" || tag === "div" || tag === "span") {
      if (hasTitleTypeClass(classOfElement(child.openingElement, bindings).tokens)) return true
    }
    if ((tag === "div" || tag === "header") && hasHeadingChild(context, child, bindings, depth + 1)) return true
  }
  return false
}

interface RawButtonCandidate {
  readonly element: TSESTree.JSXElement
  readonly inMap: boolean
}

/** Direct raw `<button>` children (looking through fragments, conditionals, `&&`, and `.map`). */
const rawButtonsOf = (node: TSESTree.Node | null | undefined, inMap = false): RawButtonCandidate[] => {
  if (node === null || node === undefined) return []
  switch (node.type) {
    case "JSXElement": {
      const tag = nameOf(node.openingElement.name)
      if (tag === "button") return [{ element: node, inMap }]
      if (tag === "li") return node.children.flatMap((c) => rawButtonsOf(c, inMap))
      return []
    }
    case "JSXFragment":
      return node.children.flatMap((c) => rawButtonsOf(c, inMap))
    case "JSXExpressionContainer":
      return rawButtonsOf(node.expression, inMap)
    case "ConditionalExpression":
      return [...rawButtonsOf(node.consequent, inMap), ...rawButtonsOf(node.alternate, inMap)]
    case "LogicalExpression":
      return node.operator === "&&" ? rawButtonsOf(node.right, inMap) : [...rawButtonsOf(node.left, inMap), ...rawButtonsOf(node.right, inMap)]
    case "CallExpression": {
      const callee = node.callee
      const method = callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" ? callee.property.name : null
      const callback = node.arguments[0]
      if (method !== "map" || callback === undefined || (callback.type !== "ArrowFunctionExpression" && callback.type !== "FunctionExpression")) return []
      if (callback.body.type !== "BlockStatement") return rawButtonsOf(callback.body, true)
      return callback.body.body.flatMap((stmt) => (stmt.type === "ReturnStatement" ? rawButtonsOf(stmt.argument, true) : []))
    }
    default:
      return []
  }
}

/** True when a group of raw `<button>`s switches an active underline or fill across branches or siblings. */
const hasActiveTabStyling = (buttons: readonly RawButtonCandidate[], bindings: ReadonlyMap<string, string>): boolean => {
  const resolutions = buttons.map(({ element }) => classOfElement(element.openingElement, bindings))
  // Case A: a conditional className on the button (e.g. `active ? "border-b-2 ..." : "border-transparent"` or `active ? "bg-surface" : ""`)
  for (const res of resolutions) {
    if (!res.isConditional || res.branches.length < 2) continue
    const branchHasUnderline = res.branches.map((b) => hasActiveUnderline(b))
    if (branchHasUnderline.some(Boolean) && branchHasUnderline.some((v) => !v)) return true
    const branchHasBg = res.branches.map((b) => hasBg(b))
    if (branchHasBg.some(Boolean) && branchHasBg.some((v) => !v)) return true
  }
  // Case B: static sibling buttons where one carries an active underline or fill and another does not
  if (resolutions.length >= 2) {
    const siblingUnderlines = resolutions.map((r) => hasActiveUnderline(r.tokens))
    if (siblingUnderlines.some(Boolean) && siblingUnderlines.some((v) => !v)) return true
    const siblingBgs = resolutions.map((r) => hasBg(r.tokens))
    if (siblingBgs.some(Boolean) && siblingBgs.some((v) => !v)) return true
  }
  return false
}

/** Judge a static class string declared in a `classNames.ts` file. */
const checkClassNamesConstant = (context: Context, node: Node, constName: string, text: string): void => {
  const tokens = tokenize(text)
  if (tokens.length === 0) return

  // 1. Round image crop (Avatar): `rounded-full` + `object-cover`
  if (hasRoundedFull(tokens) && hasObjectCover(tokens)) {
    context.report({ node, messageId: "avatar" })
    return
  }

  // 2. Badge: `rounded-full` + horizontal padding + small text + bg or border
  if (hasRoundedFull(tokens) && hasHorizontalPadding(tokens) && hasSmallText(tokens) && (hasBg(tokens) || hasBorder(tokens))) {
    context.report({ node, messageId: "badge" })
    return
  }

  // 3. IconTile / circular initials Avatar: tinted bg + radius + fixed size + centering
  if (hasBg(tokens) && hasRadius(tokens) && hasFixedSize(tokens) && hasCentering(tokens)) {
    if (hasRoundedFull(tokens) && INITIALS_NAME_PATTERN.test(constName)) {
      context.report({ node, messageId: "avatar" })
    } else {
      context.report({ node, messageId: "iconTile" })
    }
    return
  }

  // 4. SurfaceCard: bordered or shadowed + padding + radius + bg
  if ((hasBorder(tokens) || hasShadow(tokens)) && hasPadding(tokens) && hasRadius(tokens) && hasBg(tokens)) {
    context.report({ node, messageId: "surfaceCard" })
  }
}

/** Report the element when it re-draws a Grammar component. */
const judgeElement = (context: Context, element: TSESTree.JSXElement, bindings: ReadonlyMap<string, string>): void => {
  const opening = element.openingElement
  const tag = nameOf(opening.name)
  if (tag === null) return

  // Skip Grammar components themselves.
  if (grammarName(context, opening) !== null) return

  const { tokens } = classOfElement(opening, bindings)

  // 1. Avatar — round image crop on `<img>` or non-Grammar `<Image>`
  if (isRawImageElement(context, element)) {
    if (hasRoundedFull(tokens)) {
      context.report({ node: opening, messageId: "avatar" })
    }
    return
  }

  // Only inspect plain HTML tags beyond this point.
  if (!/^[a-z]/.test(tag)) return

  const children = renderedChildren(element.children)

  // 2. Avatar — round overflow-hidden wrapper around `<img>`
  if (BOX_TAGS.has(tag) && hasRoundedFull(tokens) && hasOverflowHidden(tokens) && children.length === 1 && children[0] !== undefined && isRawImageElement(context, children[0])) {
    context.report({ node: opening, messageId: "avatar" })
    return
  }

  // 3. IconTile — box with tinted bg + radius + fixed size + 1 icon child
  if (BOX_TAGS.has(tag) && hasBg(tokens) && hasRadius(tokens) && hasFixedSize(tokens) && children.length === 1 && children[0] !== undefined && isIconElement(context, children[0])) {
    context.report({ node: opening, messageId: "iconTile" })
    return
  }

  // 4. Avatar — circular initials box (or rounded fixed-size initials tile)
  if (BOX_TAGS.has(tag) && hasFixedSize(tokens) && hasCentering(tokens) && (hasBg(tokens) || hasBorder(tokens)) && children.length === 1 && children[0] !== undefined && !isIconElement(context, children[0])) {
    const single = children[0]
    if (hasRoundedFull(tokens) && (isInitialsExpression(single) || single.type === "JSXText")) {
      const textOk = single.type !== "JSXText" || SHORT_INITIALS_TEXT.test(single.value.trim())
      if (textOk) {
        context.report({ node: opening, messageId: "avatar" })
        return
      }
    }
    if (hasRadius(tokens) && hasBg(tokens) && isInitialsExpression(single)) {
      context.report({ node: opening, messageId: "avatar" })
      return
    }
  }

  // 5. Badge — span (or inline box) with `rounded-full` + padding + small text + bg or border
  if ((BADGE_TAGS.has(tag) || (tag === "div" && hasInlineBox(tokens))) && hasRoundedFull(tokens) && hasHorizontalPadding(tokens) && hasSmallText(tokens) && (hasBg(tokens) || hasBorder(tokens))) {
    context.report({ node: opening, messageId: "badge" })
    return
  }

  // 6. Tabs — role="tablist" with raw buttons, or row of raw buttons with role="tab"/aria-selected or active underline/fill
  if (TAB_CONTAINER_TAGS.has(tag)) {
    const buttons = element.children.flatMap((c) => rawButtonsOf(c))
    const hasMultipleOrMapped = buttons.length >= 2 || buttons.some((b) => b.inMap)
    const isTablist = stringProp(opening, "role") === "tablist"
    if (isTablist && buttons.length >= 1) {
      context.report({ node: opening, messageId: "tabs" })
      return
    }
    if (hasMultipleOrMapped) {
      const hasTabRoleOrSelected = buttons.some(
        (b) => stringProp(b.element.openingElement, "role") === "tab" || attributeOf(b.element.openingElement, "aria-selected") !== undefined,
      )
      if (hasTabRoleOrSelected || hasActiveTabStyling(buttons, bindings)) {
        context.report({ node: opening, messageId: "tabs" })
        return
      }
    }
  }

  // 7. SurfaceCard — bordered or shadowed surface + padding + heading
  if (CARD_TAGS.has(tag) && (hasBorder(tokens) || hasShadow(tokens)) && hasPadding(tokens) && (hasRadius(tokens) || hasBg(tokens)) && hasHeadingChild(context, element, bindings)) {
    context.report({ node: opening, messageId: "surfaceCard" })
  }
}

/** Whether this rule reports what `judge` looks at. */
const reports = (context: Context, judge: (listening: Context) => void): boolean => {
  let reported = false
  judge(Object.create(context, { report: { value: () => { reported = true } } }) as Context)
  return reported
}

/**
 * Whether a node stands on something this rule names: the element whose attribute (or opening tag) it is, or the constant of a `classNames.ts`. The rules that
 * judge one class or one raw tag of it ask here: the element goes as a whole, so it is one finding.
 */
export const underLookalike = (context: unknown, node: TSESTree.Node): boolean => {
  const reader = context as Context
  if (!isProductSource(reader)) return false
  const isClassNamesFile = baseName(reader.filename) === "classNames.ts"
  for (let current: TSESTree.Node | undefined = node; current; current = current.parent) {
    if (isClassNamesFile && current.type === "VariableDeclarator") {
      const { id } = current
      if (id.type !== "Identifier") return false
      const text = collectLocalClassBindings(reader.sourceCode.ast as unknown as TSESTree.Program).get(id.name)
      return text !== undefined && reports(reader, (listening) => checkClassNamesConstant(listening, current as never, id.name, text))
    }
    if (current.type === "JSXOpeningElement") {
      const element = current.parent as TSESTree.JSXElement
      return !isClassNamesFile && reports(reader, (listening) => judgeElement(listening, element, collectLocalClassBindings(reader.sourceCode.ast as unknown as TSESTree.Program)))
    }
    if (current.type === "JSXElement") return false
  }
  return false
}

/** Block hand-built lookalikes of Grammar components (`IconTile`, `Badge`, `Avatar`, `SurfaceCard`, `Tabs`) in TSX and `classNames.ts`. */
export const noHandBuiltLookalike: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Compose Grammar components (`IconTile`, `Badge`, `Avatar`, `SurfaceCard`, `Tabs`) instead of hand-building lookalikes in TSX or `classNames.ts`.",
    },
    schema: [],
    messages: {
      iconTile:
        "This box re-draws an `IconTile` (tinted background, radius, fixed size and a single icon). Compose `<IconTile icon={...} tone=\"...\" size=\"...\" />` from `@starci/grammar/common` instead.",
      badge:
        "This pill re-draws a `Badge` (`rounded-full`, padding, small text and a background or border). Compose `<Badge tone=\"...\">...</Badge>` from `@starci/grammar/common` instead.",
      avatar:
        "This round image crop or initials box re-draws an `Avatar`. Compose `<Avatar name={...} src={...} />` from `@starci/grammar/common` instead.",
      surfaceCard:
        "This bordered or shadowed padded surface with a heading re-draws a `SurfaceCard`. Compose `<SurfaceCard label=\"...\">...</SurfaceCard>` from `@starci/grammar/common` instead.",
      tabs:
        "This row of buttons with active tab state or styling re-draws `Tabs`. Compose `<Tabs label=\"...\" items={...} selectedKey={...} onSelect={...} />` from `@starci/grammar/common` instead.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const isClassNamesFile = baseName(context.filename) === "classNames.ts"
    const bindings = collectLocalClassBindings(context.sourceCode.ast)

    if (isClassNamesFile) {
      return {
        VariableDeclarator(node: TSESTree.VariableDeclarator) {
          if (node.id.type !== "Identifier" || node.init === null) return
          const text = bindings.get(node.id.name)
          if (text !== undefined) checkClassNamesConstant(context, node, node.id.name, text)
        },
      }
    }

    return {
      JSXElement(element: TSESTree.JSXElement) {
        judgeElement(context, element, bindings)
      },
    }
  },
})

/** Hand-built lookalike rule, bound to its knowledge owner. */
export const rules: Readonly<Record<string, Rule.RuleModule>> = {
  "no-hand-built-lookalike": noHandBuiltLookalike,
}
