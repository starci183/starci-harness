/**
 * The Stylelint rules of the grammar's own stylesheets (`stylelint.config.mjs`). The package publishes CSS an app
 * cannot restyle, so a literal in it reaches every app: 2px and 6px once shipped to npm. Three rules close the door.
 *
 *   starci-grammar/no-literal    a component rule holds no hardcoded colour, radius, type size, shadow geometry, motion
 *                                 or opacity, and no `var()` fallback that is a literal. It reads a token or a ramp. A corner
 *                                 names one of the seven roles of ramps.css "CORNERS"; a deleted corner token is never declared or read.
 *   starci-grammar/spacing-scale a padding, margin, gap or inset is on the scale 0 4 8 12 16 24 32 48 (src/common/spacing.ts), never
 *                                 fluid and never written as a length: a rule names the step by its role, so one distance has one number. The gap tokens of
 *                                 styles.css hold the numbers of spacing.ts. The judgement `@starci/stylelint-canon` `starci/spacing-scale` makes of these same sheets.
 *   starci-grammar/soft-ground   a surface, card, tile, figure, pane or other large ground never takes a `--grammar-soft-*` ramp as its
 *                                 background: those ramps are for chips, badges and tone marks; a ground reads a semantic surface token.
 *
 * A custom property declaration is a token definition: it may hold a literal (the ramps in `src/common/ramps.css`, a
 * family's `theme.css`), and only its `var()` fallbacks are judged. Colour keywords belong to `forced-colors` alone.
 */
import stylelint from "stylelint"
import type { Plugin, PostcssResult } from "stylelint"
import type { AtRule, ChildNode, Container, Declaration, Document, Root } from "postcss"
import valueParser from "postcss-value-parser"
import type { Node as ValueNode } from "postcss-value-parser"
import { COMMON_GAP_ROLES, COMMON_SPACING_SCALE } from "../../src/common/spacing.ts"

const { createPlugin, utils } = stylelint

const NAMED_COLORS = new Set(
    (
        "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue " +
        "chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey " +
        "darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray " +
        "darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen " +
        "fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender " +
        "lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey " +
        "lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
        "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen " +
        "mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange " +
        "orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple " +
        "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue " +
        "slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow " +
        "yellowgreen canvas canvastext highlight highlighttext graytext linktext visitedtext activetext buttonface buttontext " +
        "buttonborder field fieldtext mark marktext selecteditem selecteditemtext accentcolor accentcolortext"
    ).split(" "),
)
const COLOR_FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color"])
const EASING_WORDS = new Set(["ease", "ease-in", "ease-out", "ease-in-out", "linear", "step-start", "step-end"])
const EASING_FUNCTIONS = new Set(["cubic-bezier", "steps", "linear"])
/** Words a fallback may be: a layout keyword, never a measure or a colour. */
const MATH_FUNCTIONS = new Set(["min", "max", "clamp"])
const FALLBACK_KEYWORDS = new Set([
    "none", "inherit", "initial", "unset", "revert", "transparent", "currentcolor", "auto", "normal", "contents", "block", "inline", "inline-block",
    "flex", "inline-flex", "grid", "inline-grid",
])

const COLOR_PROPERTY = /^(?:color|background(?:-color|-image)?|border(?:-[a-z]+)*|outline(?:-color)?|fill|stroke|caret-color|accent-color|text-decoration(?:-color)?|column-rule(?:-color)?|box-shadow|text-shadow|mask(?:-image)?|-webkit-mask(?:-image)?)$/
const RADIUS_PROPERTY = /^border(?:-(?:start|end)-(?:start|end))?-radius$|^border-(?:top|bottom)-(?:left|right)-radius$/
/**
 * THE SEVEN CORNER ROLES (src/common/ramps.css "CORNERS"). A corner names one of them; besides them a corner may read only what a role keeps
 * as is: HeroUI ProgressBar's bar radii, the Offset Pop family's own corners, the chat bubble's run and the Common accent corner.
 */
const RADIUS_ROLES: ReadonlySet<string> = new Set(["round", "pill", "surface", "field", "item", "overlay", "chip"].map((role) => `--grammar-radius-${role}`))
const RADIUS_KEPT = /^--(?:grammar-bar-radius-(?:sm|md|lg)|offset-pop-[\w-]*radius[\w-]*|grammar-bubble-(?:radius|tail)|grammar-accent-corner)$/
/** The corner tokens the roles replaced: never declared, never read. An app tunes only `--radius`. */
export const DELETED_RADIUS_TOKENS: readonly string[] = [
    "--grammar-radius-2xs", "--grammar-radius-xs", "--grammar-radius-sm", "--grammar-radius-md", "--grammar-radius-lg", "--grammar-radius-xl",
    "--grammar-radius-card", "--grammar-button-radius", "--grammar-nav-item-radius", "--grammar-tile-row-radius", "--grammar-tile-head-radius",
    "--starci-core-control-radius", "--starci-core-pill-radius", "--starci-core-surface-radius", "--starci-core-card-radius",
]
const DELETED_RADIUS: ReadonlySet<string> = new Set(DELETED_RADIUS_TOKENS)
const SHADOW_PROPERTY = /^(?:box-shadow|text-shadow)$/
const TRANSFORM_PROPERTY = /^(?:transform|translate|scale|rotate|offset-distance)$/
const MOTION_PROPERTY = /^(?:transition|animation)(?:-[a-z]+)*$/
const TYPE_PROPERTY = /^(?:font-size|font-weight|line-height|letter-spacing|font|font-family|word-spacing)$/

const LENGTH_UNITS = new Set(["px", "rem", "em", "ch", "ex", "vw", "vh", "vmin", "vmax", "dvh", "svh", "lvh", "dvw", "pt", "pc", "cm", "mm", "in", "%", "cqw", "cqh", "cqi", "cqb"])
const TIME_UNIT = /^[+-]?(?:\d+\.?\d*|\.\d+)m?s$/i

const isNumber = (word: string): boolean => valueParser.unit(word) !== false
const isZero = (word: string): boolean => /^[+-]?0*\.?0+(?:[a-z%]+)?$/i.test(word)
const unitOf = (word: string): string => {
    const parsed = valueParser.unit(word)
    return parsed === false ? "" : parsed.unit.toLowerCase()
}

const isAtRule = (node: Container | Document): node is AtRule => node.type === "atrule"

const inForcedColors = (node: ChildNode): boolean => {
    let parent: Container | Document | undefined = node.parent
    while (parent !== undefined) {
        if (isAtRule(parent) && /^media$/i.test(parent.name) && /forced-colors/i.test(parent.params)) return true
        parent = parent.parent
    }
    return false
}

const messages = (ruleName: string) => utils.ruleMessages(ruleName, {
    literal: (property: string, what: string, hint: string) => `\`${property}\` holds ${what}. ${hint}`,
    fallback: (token: string, fallback: string) => `\`var(${token}, ${fallback})\` falls back to a literal. Define \`${token}\` once on the root (a ramp in src/common/ramps.css) and read it bare.`,
    named: (property: string, length: string) => `\`${property}: ${length}\` is a distance written in place. Name the relation: a gap token (--grammar-identity-gap 4, inline 8, item 12, row 16, section 32, region 48) or an inset (--grammar-inset-nested 8, inset 12, inset-card 16, inset-open 24, inset-wide 32).`,
    drift: (token: string, value: string, step: string) => `\`${token}: ${value}\` is not the step src/common/spacing.ts gives this role (${step}). The number is changed there, and here with it.`,
    off: (property: string, length: string) => `\`${property}: ${length}\` is not a step of the spacing scale (0 4 8 12 16 24 32 48). Name the step by its role through a --grammar-* token.`,
    fluid: (property: string, what: string) => `\`${property}\` is fluid (\`${what}\`). A spacing value steps by breakpoint; it never follows the viewport.`,
})

const literalRuleName = "starci-grammar/no-literal"
const literalMessages = messages(literalRuleName)

/** The first literal of a `var()` fallback, or null when the fallback is tokens and layout keywords only. */
const fallbackLiteral = (nodes: readonly ValueNode[]): string | null => {
    for (const node of nodes) {
        if (node.type === "string") return valueParser.stringify(node)
        if (node.type === "word") {
            const word = node.value.toLowerCase()
            if (word === "0" || FALLBACK_KEYWORDS.has(word)) continue
            if (word.startsWith("--")) continue
            return node.value
        }
        if (node.type === "function") {
            const name = node.value.toLowerCase()
            if (name === "var") continue
            if (MATH_FUNCTIONS.has(name)) {
                const inner = fallbackLiteral(node.nodes.filter((child) => child.type !== "word" || !/^[-+*/]$/.test(child.value)))
                if (inner !== null) return inner
                continue
            }
            if (COLOR_FUNCTIONS.has(name) && node.nodes[0]?.type === "word" && node.nodes[0].value.toLowerCase() === "from") continue
            if (name === "color-mix") {
                const inner = fallbackLiteral(node.nodes.filter((child) => child.type !== "word" || !/^(?:in|srgb|oklab|oklch|lab|lch|hsl|hwb|display-p3|shorter|longer|hue|increasing|decreasing|\d+%?|\.\d+%?)$/i.test(child.value)))
                if (inner !== null) return inner
                continue
            }
            return valueParser.stringify(node)
        }
    }
    return null
}

const checkFallbacks = (decl: Declaration, report: (word: string, token: string, fallback: string) => void): void => {
    valueParser(decl.value).walk((node) => {
        if (node.type !== "function" || node.value.toLowerCase() !== "var") return
        const comma = node.nodes.findIndex((child) => child.type === "div" && child.value === ",")
        if (comma < 0) return
        const token = valueParser.stringify(node.nodes.slice(0, comma))
        const fallback = node.nodes.slice(comma + 1)
        const literal = fallbackLiteral(fallback)
        if (literal !== null) report(literal, token, valueParser.stringify(fallback).trim())
    })
}

const noLiteralBase = (primary: unknown) => (root: Root, result: PostcssResult): void => {
    if (!utils.validateOptions(result, literalRuleName, { actual: primary, possible: [true] })) return
    const say = (decl: Declaration, word: string, what: string, hint: string): void => {
        utils.report({ result, ruleName: literalRuleName, message: literalMessages.literal(decl.prop, what, hint), node: decl, word })
    }
    root.walkDecls((decl) => {
        checkFallbacks(decl, (word, token, fallback) => {
            utils.report({ result, ruleName: literalRuleName, message: literalMessages.fallback(token, fallback), node: decl, word })
        })
        const prop = decl.prop.toLowerCase()
        if (DELETED_RADIUS.has(prop)) say(decl, decl.prop, `the deleted corner token \`${decl.prop}\``, "A corner is one of the seven roles of src/common/ramps.css \"CORNERS\".")
        valueParser(decl.value).walk((node) => {
            if (node.type !== "function" || node.value.toLowerCase() !== "var") return
            const token = node.nodes[0]?.value ?? ""
            if (DELETED_RADIUS.has(token)) say(decl, token, `the deleted corner token \`${token}\``, "A corner is one of the seven roles of src/common/ramps.css \"CORNERS\".")
            else if (RADIUS_PROPERTY.test(prop) && !RADIUS_ROLES.has(token) && !RADIUS_KEPT.test(token)) {
                say(decl, token, `a corner that is not a role (\`${token}\`)`, "A corner names one of the seven roles (--grammar-radius-round, -pill, -surface, -field, -item, -overlay, -chip), never a step or --radius itself.")
            }
        })
        if (prop.startsWith("--")) return
        const forced = inForcedColors(decl)
        const colored = COLOR_PROPERTY.test(prop)
        const parsed = valueParser(decl.value)
        parsed.walk((node) => {
            if (node.type === "function") {
                const name = node.value.toLowerCase()
                if (name === "var") return false
                if (colored && COLOR_FUNCTIONS.has(name) && !(node.nodes[0]?.type === "word" && node.nodes[0].value.toLowerCase() === "from")) {
                    say(decl, node.value, `a colour literal (\`${name}()\`)`, "A colour is a HeroUI token (`--accent`, `--surface`, `--muted`) or a mix of tokens.")
                }
                if (MOTION_PROPERTY.test(prop) && EASING_FUNCTIONS.has(name)) say(decl, node.value, `an easing literal (\`${name}()\`)`, "Motion reads --starci-core-motion-easing.")
                return undefined
            }
            if (node.type !== "word") return undefined
            const word = node.value
            const lower = word.toLowerCase()
            if (colored) {
                if (/^#[0-9a-f]{3,8}$/i.test(word)) say(decl, word, `a colour literal (\`${word}\`)`, "A colour is a HeroUI token (`--accent`, `--surface`, `--muted`) or a mix of tokens.")
                else if (!forced && NAMED_COLORS.has(lower)) say(decl, word, `the colour keyword \`${word}\` outside forced-colors`, "Name a token, or `currentColor`; system colours belong inside `@media (forced-colors: active)`.")
            }
            if (RADIUS_PROPERTY.test(prop) && isNumber(word) && !isZero(word) && unitOf(word) !== "") say(decl, word, `a radius literal (\`${word}\`)`, "A corner is a role of src/common/ramps.css (--grammar-radius-*), derived from --radius.")
            if (SHADOW_PROPERTY.test(prop) && isNumber(word) && !isZero(word) && LENGTH_UNITS.has(unitOf(word)) && unitOf(word) !== "%") say(decl, word, `a shadow geometry literal (\`${word}\`)`, "Shadow geometry is a token: --grammar-ring-width, --grammar-stroke-*, --offset-pop-shadow-*.")
            if (TRANSFORM_PROPERTY.test(prop) && isNumber(word) && !isZero(word) && LENGTH_UNITS.has(unitOf(word)) && unitOf(word) !== "%") say(decl, word, `a distance literal (\`${word}\`)`, "A travel distance is a token of the family (--offset-pop-shadow-x).")
            if (prop === "opacity" && isNumber(word) && word !== "0" && word !== "1") say(decl, word, `an opacity literal (\`${word}\`)`, "Opacity is --disabled-opacity or a --grammar-opacity-* step.")
            if (MOTION_PROPERTY.test(prop)) {
                if (TIME_UNIT.test(word) && !isZero(word)) say(decl, word, `a duration literal (\`${word}\`)`, "Motion reads --starci-core-motion-duration or a --grammar-loop-* step.")
                else if (EASING_WORDS.has(lower)) say(decl, word, `an easing keyword (\`${word}\`)`, "Motion reads --starci-core-motion-easing, or --grammar-loop-easing for a loop.")
            }
            if (TYPE_PROPERTY.test(prop)) {
                if (prop === "font-family") {
                    if (lower !== "inherit") say(decl, word, `a font stack (\`${word}\`)`, "Type reads --font-sans or --font-mono.")
                } else if (isNumber(word) && !isZero(word)) say(decl, word, `a type literal (\`${word}\`)`, "Type reads --grammar-text-*, --grammar-leading-*, --grammar-weight-* or --grammar-tracking-* of src/common/ramps.css.")
                else if (prop === "font-weight" && /^(?:bold|bolder|lighter)$/.test(lower)) say(decl, word, `the weight keyword \`${word}\``, "Type reads --grammar-weight-*.")
            }
            return undefined
        })
    })
}
const noLiteral = createPlugin(literalRuleName, Object.assign(noLiteralBase, { ruleName: literalRuleName, messages: literalMessages }))

const spacingRuleName = "starci-grammar/spacing-scale"
const spacingMessages = messages(spacingRuleName)
/** The steps a length may take. */
const SCALE_REM: readonly number[] = Object.values(COMMON_SPACING_SCALE).map((value) => (value === "0" ? 0 : Number.parseFloat(value)))
const STROKES_PX: readonly number[] = [1, 2]
const SPACING_PROPERTY = /^(?:padding|margin|scroll-padding|scroll-margin)(?:-[a-z-]+)?$|^(?:gap|row-gap|column-gap)$/
/** The gap tokens and the length `spacing.ts` gives each. */
const GAP_TOKENS: ReadonlyMap<string, string> = new Map(Object.entries(COMMON_GAP_ROLES).map(([role, step]) => [`--grammar-${role}-gap`, COMMON_SPACING_SCALE[step]]))
const SPACING_TOKEN = /^--[\w-]*(?:gap|inset|padding|gutter)[\w-]*$/
const VIEWPORT = new Set(["vw", "vh", "vi", "vb", "vmin", "vmax", "svw", "svh", "lvw", "lvh", "dvw", "dvh"])

const onScale = (amount: number, unit: string): boolean => {
    const size = Math.abs(amount)
    if (unit === "px") return STROKES_PX.includes(size) || SCALE_REM.some((step) => Math.abs(step * 16 - size) < 0.001)
    return SCALE_REM.some((step) => Math.abs(step - size) < 0.0005)
}

const spacingScaleBase = (primary: unknown) => (root: Root, result: PostcssResult): void => {
    if (!utils.validateOptions(result, spacingRuleName, { actual: primary, possible: [true] })) return
    root.walkDecls((decl) => {
        const prop = decl.prop.toLowerCase()
        const step = GAP_TOKENS.get(prop)
        if (step !== undefined && decl.value.trim() !== step) {
            utils.report({ result, ruleName: spacingRuleName, message: spacingMessages.drift(decl.prop, decl.value, step), node: decl, word: decl.value })
            return
        }
        // a custom property carries a step; a property that places content names one
        const places = SPACING_PROPERTY.test(prop)
        if (!places && !SPACING_TOKEN.test(prop)) return
        valueParser(decl.value).walk((node) => {
            if (node.type === "function" && node.value.toLowerCase() === "clamp") {
                utils.report({ result, ruleName: spacingRuleName, message: spacingMessages.fluid(decl.prop, "clamp()"), node: decl, word: "clamp" })
                return
            }
            if (node.type !== "word") return
            const parsed = valueParser.unit(node.value)
            if (parsed === false) return
            const unit = parsed.unit.toLowerCase()
            const amount = Number.parseFloat(parsed.number)
            if (VIEWPORT.has(unit)) utils.report({ result, ruleName: spacingRuleName, message: spacingMessages.fluid(decl.prop, node.value), node: decl, word: node.value })
            else if ((unit === "px" || unit === "rem") && !onScale(amount, unit)) utils.report({ result, ruleName: spacingRuleName, message: spacingMessages.off(decl.prop, node.value), node: decl, word: node.value })
            else if (places && amount !== 0 && (unit === "rem" || (unit === "px" && !STROKES_PX.includes(Math.abs(amount))))) utils.report({ result, ruleName: spacingRuleName, message: spacingMessages.named(decl.prop, node.value), node: decl, word: node.value })
        })
    })
}
const spacingScale = createPlugin(spacingRuleName, Object.assign(spacingScaleBase, { ruleName: spacingRuleName, messages: spacingMessages }))

/*
 * THE SOFT RAMPS ARE FOR MARKS: `--grammar-soft-<hue>-<step>` is the chip, badge and tone-mark ramp, a hued tint. A surface, a card, a tile, a
 * figure, a pane or any large ground is painted from the app's semantic surface tokens (`--surface`, `--surface-secondary`, `--surface-tertiary`,
 * `--default`), whose neutrals carry the brand palette's hue (none for a chroma-0 palette); a soft ramp there tints a whole region off the palette.
 */
const softGroundRuleName = "starci-grammar/soft-ground"
const softGroundMessages = utils.ruleMessages(softGroundRuleName, {
    ground: (selector: string, token: string) =>
        `"${selector}" paints a large ground with the chip ramp ${token}: a surface, card, tile, figure or pane takes a semantic surface token (--surface-secondary, --surface-tertiary, --default); the soft ramps are for chips, badges and tone marks only`,
})
const BACKGROUND_PROPERTY = /^background(?:-color|-image)?$/
const SOFT_RAMP = /--grammar-soft-[a-z]+-\d+/
/** The parts that are grounds, not marks: surfaces, cards, tiles, figures, panes, panels, sheets, the description pairs and strips. */
const GROUND_PART = /(?:surface|card|tile|figure|pane|panel|sheet|description-pair|strip|section|page|frame|drawer|dialog|popover)(?![\w-]*(?:chip|badge|dot|mark|icon|glyph))/

const softGroundBase = (primary: unknown) => (root: Root, result: PostcssResult): void => {
    if (!utils.validateOptions(result, softGroundRuleName, { actual: primary, possible: [true] })) return
    root.walkDecls((decl) => {
        if (!BACKGROUND_PROPERTY.test(decl.prop.toLowerCase())) return
        const token = SOFT_RAMP.exec(decl.value)?.[0]
        if (token === undefined) return
        const parent = decl.parent
        const selector = parent !== undefined && parent.type === "rule" ? (parent as unknown as { readonly selector: string }).selector : ""
        if (!GROUND_PART.test(selector)) return
        utils.report({ result, ruleName: softGroundRuleName, message: softGroundMessages.ground(selector.replace(/\s+/g, " ").slice(0, 120), token), node: decl, word: token })
    })
}
const softGround = createPlugin(softGroundRuleName, Object.assign(softGroundBase, { ruleName: softGroundRuleName, messages: softGroundMessages }))

export const plugins: readonly Plugin[] = [noLiteral, spacingScale, softGround]
export default plugins
