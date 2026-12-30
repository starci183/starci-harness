/** StarCi scale and theme-token choices; ownership follows contexts/code/fe/ownership/placement.yaml. */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Rule } from "eslint"
import { classTextVisitors } from "../shared/class-text.ts"
import { hfsOf } from "../shared/hfs.ts"
import type { HfsView } from "../shared/hfs.ts"
import { isProductSource } from "../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
import type { Node, ReaderContext } from "../lib/types.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"

/**
 * A fractional step, in any family that measures.
 *
 * The rungs are whole and unevenly spaced, so half of one is not "between two rungs" - it is off
 * the ladder, and it will match nothing else on any screen.
 */
const FRACTIONAL =
  /\b(?:gap|gap-x|gap-y|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|space-x|space-y|inset|top|bottom|left|right|size|w|h)-\d+\.\d+\b/

/** A fractional step is off the ladder, not between two rungs. */
export const noFractionalStep: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A measurement takes a whole rung; a fractional step is off the scale." },
    schema: [],
    messages: {
      fractional:
        "`{{cls}}` is half a rung. The scale is whole steps, unevenly spaced, so this is not between two rungs - it is off the ladder, and it will match nothing else on any screen. Use the nearest rung; there is no case where the right answer is half of one.",
    },
  },
  create(context) {
    return classTextVisitors(context, (node, text) => {
      if (!text) return
      const hit = text.match(FRACTIONAL)
      if (hit) context.report({ node, messageId: "fractional", data: { cls: hit[0] } })
    })
  },
})

/**
 * Names Tailwind resolves ITSELF, which therefore promise nothing about this theme.
 *
 * `min-h-screen` is the viewport, not a variable; so are `full`, `fit`, `auto` and the viewport
 * units. Reported as unresolved tokens they would send an author to define `--min-height-screen`,
 * which is a variable nothing reads - the rule would have invented work and broken a working class.
 * Measured on both repositories the first time this ran: two findings, both wrong, both this list.
 */
const TAILWIND_OWN_NAMES = new Set([
  "screen", "full", "fit", "auto", "none", "min", "max", "prose",
  "dvh", "svh", "lvh", "dvw", "svw", "lvw", "px",
])
const TOKEN_CLASS_FAMILIES: readonly { readonly pattern: RegExp; readonly variable: (name: string) => string }[] = [
  { pattern: /^max-w-app-([a-z0-9]+)$/, variable: (name) => `--container-app-${name}` },
  { pattern: /^max-h-([a-z][a-z0-9-]*)$/, variable: (name) => `--max-height-${name}` },
  { pattern: /^min-h-([a-z][a-z0-9-]*)$/, variable: (name) => `--min-height-${name}` },
]

/**
 * The stylesheets an app declares its theme in: the route slot's `globals.css` (`fe.route`, named by its `allows`) and the brand slot's
 * `brand.css` (`fe.modules.brand`), both with `<app>` filled from the linted file's slot. Null when the file belongs to no app
 * (a shared package has no theme of its own).
 */
/** Every theme read once per lint run. */
const themeCache = new Map<string, string | null>()

/** The path template of a slot the manifest must declare. */
const slotPath = (hfs: HfsView, id: string): string => {
  const slot = hfs.slot(id)
  if (slot === null) throw new Error(`The slot manifest declares no slot ${id}`)
  return slot.path
}

/** Side-relative candidates, including missing files. The reader and its cache ask exactly the same slot view. */
export const themeFiles = (file: string, hfs: HfsView): readonly string[] => {
  const app = hfs.classify(file).bindings?.app
  if (app === undefined) return []
  return [
    join(slotPath(hfs, "fe.route").replace("<app>", app), "globals.css"),
    slotPath(hfs, "fe.modules.brand").replace("<app>", app),
  ]
}

const themeText = (context: ReaderContext): string | null => {
  const hfs = hfsOf(context)
  const candidates = themeFiles(context.filename, hfs).map((relative) => join(hfs.repoRoot, relative))
  if (candidates.length === 0) return null
  const key = candidates.join("|")
  if (!themeCache.has(key)) {
    const found = candidates.filter((candidate) => existsSync(candidate)).map((candidate) => readFileSync(candidate, "utf8"))
    themeCache.set(key, found.length > 0 ? found.join("\n") : null)
  }
  return themeCache.get(key) ?? null
}

/** A class naming a token the theme never defines is a class that draws nothing. */
export const noUnresolvedTokenClass: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A class naming a theme token resolves only when the theme defines it." },
    schema: [],
    messages: {
      unresolved:
        "`{{value}}` reads as a token this theme defines, and `{{variable}}` is defined nowhere in it. Tailwind emits the class, the element gets nothing, and both the union and the compiler stay happy - which is why this is the one dead class no type can catch. Define `{{variable}}` in the stylesheet, or name a token that exists.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    // Only a token lookup reads the theme. Even an absent theme is remembered for this file.
    let theme: string | null | undefined
    // The visitor hands (node, text) in that order; reversing them here is how a rule reports the
    // node as its message and the message as its node, and neither complains.
    const check = (node: Node, value: string | null): void => {
      for (const raw of String(value).split(/\s+/)) {
        const bare = raw.replace(/^[a-z-]+:/, "").replace(/^!/, "")
        for (const family of TOKEN_CLASS_FAMILIES) {
          const match = family.pattern.exec(bare)
          if (match === null) continue
          const name = match[1] ?? ""
          if (TAILWIND_OWN_NAMES.has(name)) continue
          const variable = family.variable(name)
          if (theme === undefined) theme = themeText(context)
          if (theme === null || theme.includes(variable)) continue
          context.report({ node, messageId: "unresolved", data: { value: bare, variable } })
        }
      }
    }
    return classTextVisitors(context, check)
  },
})

/** StarCi scale rules, bound to their knowledge owner. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "no-fractional-step": noFractionalStep,
  "no-unresolved-token-class": noUnresolvedTokenClass,
})

defineFamilyRules(rules, "contexts/hfs/rule/fe-ui/fe-style-token-only.yaml")

/** Every family scale rule is mandatory. */
export const recommended: Record<string, "error"> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))
