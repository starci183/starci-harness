/**
 * `starci-grammar/component-owns-look`: every Grammar component owns its own look (paint, edge, corner, type and shadow).
 * A rule may set one of those on a component only inside that component's own section (`/* @grammar-owner: <Component> *\/`,
 * or the component's own stylesheet) and never through another component as an ancestor. Placement (`flex*`, `margin*`,
 * `grid-*`, `align-self`, `position`, `inset*`, ...) is free: a host places a child, it never repaints it.
 */
import stylelint from "stylelint"
import type { PostcssResult } from "stylelint"
import type { AtRule, ChildNode, Container, Node, Root, Rule } from "postcss"

const { createPlugin, utils } = stylelint

/** Decision 7: the five locked look property groups owned by each component. */
const OWNED_LOOK_PROPERTIES: Readonly<Record<"paint" | "edge" | "corner" | "type" | "shadow", readonly string[]>> = Object.freeze({
  paint: [
    "color",
    "background",
    "background-color",
    "background-image",
    "fill",
    "stroke",
    "opacity",
    "accent-color",
    "caret-color",
  ],
  edge: [
    "border",
    "border-width",
    "border-style",
    "border-color",
    "border-top",
    "border-right",
    "border-bottom",
    "border-left",
    "border-top-width",
    "border-right-width",
    "border-bottom-width",
    "border-left-width",
    "border-top-style",
    "border-right-style",
    "border-bottom-style",
    "border-left-style",
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color",
    "border-block",
    "border-block-start",
    "border-block-end",
    "border-block-width",
    "border-block-style",
    "border-block-color",
    "border-block-start-width",
    "border-block-start-style",
    "border-block-start-color",
    "border-block-end-width",
    "border-block-end-style",
    "border-block-end-color",
    "border-inline",
    "border-inline-start",
    "border-inline-end",
    "border-inline-width",
    "border-inline-style",
    "border-inline-color",
    "border-inline-start-width",
    "border-inline-start-style",
    "border-inline-start-color",
    "border-inline-end-width",
    "border-inline-end-style",
    "border-inline-end-color",
    "outline",
    "outline-width",
    "outline-style",
    "outline-color",
    "outline-offset",
  ],
  corner: [
    "border-radius",
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-left-radius",
    "border-bottom-right-radius",
    "border-start-start-radius",
    "border-start-end-radius",
    "border-end-start-radius",
    "border-end-end-radius",
  ],
  type: [
    "font",
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "font-variant-numeric",
    "line-height",
    "letter-spacing",
    "text-transform",
    "text-decoration",
    "text-decoration-line",
    "text-decoration-color",
    "text-underline-offset",
    "white-space",
  ],
  shadow: ["box-shadow", "text-shadow", "filter"],
})

const OWNED_LOOK_PROP_SET: ReadonlySet<string> = new Set(Object.values(OWNED_LOOK_PROPERTIES).flat())

/** Root-only token/ramp sheets exempt from component-ownership checks. */
const TOKEN_ONLY_SHEETS = /(?:^|\/)(?:ramps|brand|theme|layers|tones-[^/]+)\.css$/i

/** Single-owner Grammar stylesheets where the filename itself declares the section owner. */
const SINGLE_OWNER_FILES: Readonly<Record<string, string>> = Object.freeze({
  "components-avatar-group.css": "AvatarGroup",
  "components-button-grid.css": "ButtonGrid",
  "components-card-keyboard.css": "CardKeyboard",
  "components-choice-card.css": "ChoiceCard",
  "components-dropzone.css": "FileDropzone",
  "components-funnel-chart.css": "FunnelChart",
  "components-geo-map.css": "GeoMap",
  "components-interval-chart.css": "IntervalChart",
  "components-legend.css": "Legend",
  "components-message-actions.css": "MessageActions",
  "components-reply-strip.css": "ReplyStrip",
  "components-schedule-span.css": "ScheduleGrid",
  "components-schema-form.css": "SchemaForm",
  "components-segment-bar.css": "SegmentBar",
  "components-site-header.css": "SiteHeader",
})

/**
 * Longest-prefix-first mapping from Grammar CSS class stems to canonical component names.
 * Root `.grammar-common-root` is ignored (family/theme scope, never a component).
 */
const CLASS_PREFIX_OWNERS: readonly (readonly [string, string])[] = [
  // Multi-word / prefix-disambiguated stems first
  ["starci-core-alert-dialog", "AlertDialog"],
  ["starci-core-avatar-group", "AvatarGroup"],
  ["starci-core-avatar-button", "AvatarButton"],
  ["starci-core-back-to", "BackToTop"],
  ["starci-core-board-card", "BoardCard"],
  ["starci-core-bottom-nav", "BottomNav"],
  ["starci-core-brand-mark", "PageHeader"],
  ["starci-core-button-grid", "ButtonGrid"],
  ["starci-core-card-keyboard", "CardKeyboard"],
  ["starci-core-chat-frame", "ChatFrame"],
  ["starci-core-choice-card", "ChoiceCard"],
  ["starci-core-choice-row", "RadioGroup"],
  ["starci-core-code-line", "FencedCodeBlock"],
  ["starci-core-combo-box", "ComboBox"],
  ["starci-core-command-palette", "CommandPalette"],
  ["starci-core-conflict", "ConflictCard"],
  ["starci-core-copy-field", "CopyField"],
  ["starci-core-description", "DescriptionList"],
  ["starci-core-disclosure-list", "DisclosureList"],
  ["starci-core-empty-notice", "EmptyNotice"],
  ["starci-core-entity-summary", "EntitySummaryCard"],
  ["starci-core-fenced-code", "FencedCodeBlock"],
  ["starci-core-form-page", "FormPage"],
  ["starci-core-funnel", "FunnelChart"],
  ["starci-core-geo-map", "GeoMap"],
  ["starci-core-graded", "GradedChoice"],
  ["starci-core-horizontal-scroll", "HorizontalScrollRegion"],
  ["starci-core-icon-button", "IconButton"],
  ["starci-core-icon-tile", "IconTile"],
  ["starci-core-inline-status", "InlineStatus"],
  ["starci-core-interval", "IntervalChart"],
  ["starci-core-leading-number", "LeadingNumber"],
  ["starci-core-list-box", "ListBox"],
  ["starci-core-list-row", "ListRow"],
  ["starci-core-markdown-article", "MarkdownArticle"],
  ["starci-core-markdown-table", "MarkdownArticle"],
  ["starci-core-media-frame", "MediaFrame"],
  ["starci-core-mention-option", "Textarea"],
  ["starci-core-menu-item", "DropdownMenu"],
  ["starci-core-message-actions", "MessageActions"],
  ["starci-core-message-bubble", "MessageBubble"],
  ["starci-core-message-card", "MessageCard"],
  ["starci-core-message-status", "MessageStatus"],
  ["starci-core-meta-facts", "MetaFacts"],
  ["starci-core-nav-item", "Sidebar"],
  ["starci-core-nav-landmark", "NavLandmark"],
  ["starci-core-overlay", "Dialog"],
  ["starci-core-page-container", "PageContainer"],
  ["starci-core-page-header", "PageHeader"],
  ["starci-core-page-intro", "PageIntro"],
  ["starci-core-page-toolbar", "PageToolbar"],
  ["starci-core-pane-drawer", "Pane"],
  ["starci-core-pane-footer", "PaneSection"],
  ["starci-core-pane-grid", "PaneGrid"],
  ["starci-core-pane-header", "PaneHeader"],
  ["starci-core-pane-scroll", "PaneGrid"],
  ["starci-core-pane-section", "PaneSection"],
  ["starci-core-pane-stack", "PaneSection"],
  ["starci-core-pane-trigger", "PaneDrawerOpener"],
  ["starci-core-pinned-action", "PinnedActionBar"],
  ["starci-core-pressable-field", "PressableField"],
  ["starci-core-primary-rail", "PrimaryRailLayout"],
  ["starci-core-proportion", "ProportionBar"],
  ["starci-core-reaction", "MessageBubble"],
  ["starci-core-reply-strip", "ReplyStrip"],
  ["starci-core-row-more", "ListRow"],
  ["starci-core-schedule", "ScheduleGrid"],
  ["starci-core-schema", "SchemaForm"],
  ["starci-core-search-field", "SearchField"],
  ["starci-core-section-list", "Section"],
  ["starci-core-segment", "SegmentBar"],
  ["starci-core-side-panel", "SidePanel"],
  ["starci-core-site-header", "SiteHeader"],
  ["starci-core-static-list", "StaticList"],
  ["starci-core-static-row", "StaticList"],
  ["starci-core-status-dot", "StatusDot"],
  ["starci-core-sticky-story", "StickyStory"],
  ["starci-core-surface-card", "SurfaceCard"],
  ["starci-core-surface-fact", "SurfaceCard"],
  ["starci-core-surface-label", "SurfaceCard"],
  ["starci-core-surface", "SurfaceCard"],
  ["starci-core-text-action", "TextAction"],
  ["starci-core-top-bar", "TopBar"],
  ["starci-core-vertical-scroll", "VerticalScrollRegion"],
  ["starci-core-workspace-shell", "WorkspaceShell"],
  // Single-word stems
  ["starci-core-add-chip", "IconButton"],
  ["starci-core-alert", "Alert"],
  ["starci-core-avatar", "Avatar"],
  ["starci-core-badge", "Badge"],
  ["starci-core-board", "Board"],
  ["starci-core-button", "Button"],
  ["starci-core-calendar", "Calendar"],
  ["starci-core-checkbox", "Checkbox"],
  ["starci-core-cluster", "Cluster"],
  ["starci-core-dialog", "Dialog"],
  ["starci-core-divider", "Divider"],
  ["starci-core-drawer", "Drawer"],
  ["starci-core-dropzone", "FileDropzone"],
  ["starci-core-footer", "Footer"],
  ["starci-core-grid", "Grid"],
  ["starci-core-heading", "Heading"],
  ["starci-core-icon", "Icon"],
  ["starci-core-image", "Image"],
  ["starci-core-input", "Input"],
  ["starci-core-legend", "Legend"],
  ["starci-core-link", "Link"],
  ["starci-core-mascot", "Mascot"],
  ["starci-core-meter", "Meter"],
  ["starci-core-page", "Page"],
  ["starci-core-pagination", "Pagination"],
  ["starci-core-pane", "Pane"],
  ["starci-core-popover", "Popover"],
  ["starci-core-progress", "Progress"],
  ["starci-core-quote", "Quote"],
  ["starci-core-radio", "RadioGroup"],
  ["starci-core-rail", "Rail"],
  ["starci-core-section", "Section"],
  ["starci-core-select", "Select"],
  ["starci-core-sidebar", "Sidebar"],
  ["starci-core-skeleton", "Skeleton"],
  ["starci-core-stack", "Stack"],
  ["starci-core-stepper", "Stepper"],
  ["starci-core-switch", "Switch"],
  ["starci-core-tab", "Tabs"],
  ["starci-core-table", "DataTable"],
  ["starci-core-tabs", "Tabs"],
  ["starci-core-terminal", "Terminal"],
  ["starci-core-text", "Text"],
  ["starci-core-textarea", "Textarea"],
  ["starci-core-tile", "SurfaceCard"],
  ["starci-core-timeline", "Timeline"],
  ["starci-core-toast", "Toast"],
  ["starci-core-tooltip", "Tooltip"],
  // Extension namespaces
  ["starci-ai-chat", "AiChat"],
  ["starci-knowledge-graph", "KnowledgeGraph"],
  ["starci-graph", "Graph"],
  ["starci-step", "StepCard"],
  ["starci-markdown", "Markdown"],
]

const isGrammarStylesheet = (file: string): boolean => {
  const normalized = file.replaceAll("\\", "/")
  if (!normalized.includes("packages/grammar/src/") && !normalized.includes("/grammar/src/")) return false
  if (TOKEN_ONLY_SHEETS.test(normalized)) return false
  return normalized.endsWith(".css")
}

const singleOwnerOfFile = (file: string): ReadonlySet<string> | null => {
  const normalized = file.replaceAll("\\", "/")
  const base = normalized.slice(normalized.lastIndexOf("/") + 1)
  const owner = SINGLE_OWNER_FILES[base]
  return owner === undefined ? null : new Set([owner])
}

/** Resolve a CSS class name (without leading `.`) to its canonical component owner, or null. */
const ownerOfClass = (className: string): string | null => {
  if (className === "grammar-common-root" || className.startsWith("grammar-common-root")) return null
  if (className.startsWith("starci-type-")) return null
  for (const [prefix, component] of CLASS_PREFIX_OWNERS) {
    if (className === prefix || className.startsWith(`${prefix}-`)) return component
  }
  return null
}

/** Split a selector string on top-level combinators (` `, `>`, `+`, `~`) outside `(...)` and `[...]`. */
const splitCompounds = (selector: string): string[] => {
  const compounds: string[] = []
  let current = ""
  let parenDepth = 0
  let bracketDepth = 0
  let quote: string | null = null

  const push = (): void => {
    const trimmed = current.trim()
    if (trimmed !== "") compounds.push(trimmed)
    current = ""
  }

  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i] ?? ""
    if (quote !== null) {
      current += ch
      if (ch === "\\" && i + 1 < selector.length) {
        current += selector[++i] ?? ""
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === "(") {
      parenDepth++
      current += ch
      continue
    }
    if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1)
      current += ch
      continue
    }
    if (ch === "[") {
      bracketDepth++
      current += ch
      continue
    }
    if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1)
      current += ch
      continue
    }
    if (parenDepth === 0 && bracketDepth === 0 && (ch === ">" || ch === "+" || ch === "~" || /\s/.test(ch))) {
      push()
      continue
    }
    current += ch
  }
  push()
  return compounds
}

/** Strip `:not(...)` and `:has(...)` functional arguments so negated/lookahead selectors don't spoof ownership. */
const stripExcludedPseudos = (compound: string): string => {
  let out = ""
  let i = 0
  while (i < compound.length) {
    if (compound.startsWith(":not(", i) || compound.startsWith(":has(", i)) {
      let depth = 0
      const startParen = compound.indexOf("(", i)
      i = startParen
      while (i < compound.length) {
        if (compound[i] === "(") depth++
        else if (compound[i] === ")") {
          depth--
          if (depth === 0) {
            i++
            break
          }
        }
        i++
      }
      continue
    }
    out += compound[i] ?? ""
    i++
  }
  return out
}

/** Extract all Grammar component owners named by classes or `[data-component="..."]` in one compound. */
const ownersInCompound = (compound: string): ReadonlySet<string> => {
  const cleaned = stripExcludedPseudos(compound)
  const owners = new Set<string>()
  for (const match of cleaned.matchAll(/\[\s*data-component\s*=\s*["']?([A-Za-z][A-Za-z0-9]*)["']?\s*\]/g)) {
    const comp = match[1]
    if (comp !== undefined) owners.add(comp)
  }
  const withoutAttrs = cleaned.replace(/\[[^\]]*\]/g, "")
  for (const match of withoutAttrs.matchAll(/\.([a-z][a-z0-9-]*)/g)) {
    const cls = match[1]
    if (cls === undefined) continue
    const owner = ownerOfClass(cls)
    if (owner !== null) owners.add(owner)
  }
  return owners
}

const OWNER_MARKER = /^@grammar-owner:\s*(.+)$/

/** Parse `/* @grammar-owner: CompA, CompB *\/` preceding the rule or any enclosing at-rule. */
const activeSectionOwners = (rule: Rule, fileOwner: ReadonlySet<string> | null): ReadonlySet<string> | null => {
  let current: Node | undefined = rule
  while (current !== undefined) {
    const parent: Container | undefined = current.parent as Container | undefined
    if (parent !== undefined && Array.isArray(parent.nodes)) {
      const idx = parent.nodes.indexOf(current as ChildNode)
      for (let i = idx - 1; i >= 0; i--) {
        const sibling = parent.nodes[i]
        if (sibling?.type === "comment") {
          const match = OWNER_MARKER.exec(sibling.text.trim())
          if (match !== null && match[1] !== undefined) {
            const names = match[1]
              .split(",")
              .map((part) => part.trim())
              .filter((part) => part !== "")
            if (names.length > 0) return new Set(names)
          }
        }
      }
    }
    current = parent
  }
  return fileOwner
}

const underKeyframes = (rule: Rule): boolean => {
  for (let node: Node | undefined = rule.parent as Node | undefined; node !== undefined; node = node.parent as Node | undefined) {
    if (node.type === "atrule" && /keyframes$/i.test((node as AtRule).name)) return true
  }
  return false
}

const componentOwnsLookRuleName = "starci-grammar/component-owns-look"
const componentOwnsLookMessages = utils.ruleMessages(componentOwnsLookRuleName, {
    crossComponentAncestor: (ancestor: string, subject: string, prop: string) =>
        `Rule reaches from \`${ancestor}\` into \`${subject}\` to set \`${prop}\`. A component owns its own look: \`${subject}\` reads a context or a fact prop, and the rule stands in its own section.`,
    staleKnown: (pair: string, listed: number, found: number) =>
        `\`known\` lists ${listed} of \`${pair}\` in this stylesheet and it has ${found}: write ${found} (none: remove the entry).`,
    outsideOwner: (subject: string, prop: string, section: string) =>
        `Rule sets \`${subject}\`'s look property \`${prop}\` inside ${section}. Move it under \`/* @grammar-owner: ${subject} */\` (or into \`${subject}\`'s own stylesheet).`,
})

/** One selector that reaches from a component into another. */
type Reach = { readonly pair: string; readonly rule: Rule; readonly selector: string; readonly ownedProp: string; readonly ancestor: string; readonly subject: string }

/**
 * `known`: the reaches a stylesheet still holds, per file (from `src/`), as `"Ancestor>Subject": count`. The count only goes down:
 * one more is reported with every selector of the pair, one fewer asks for the lower number.
 */
export type ComponentOwnsLookOptions = { readonly known?: Readonly<Record<string, Readonly<Record<string, number>>>> }

const componentOwnsLookBase = (primary: unknown, secondary?: ComponentOwnsLookOptions) => (root: Root, result: PostcssResult): void => {
    if (!utils.validateOptions(result, componentOwnsLookRuleName, { actual: primary, possible: [true] })) return
    const file = root.source?.input.file ?? ""
    if (!isGrammarStylesheet(file)) return
    const fileOwner = singleOwnerOfFile(file)

    const listed = secondary?.known?.[file.replaceAll("\\", "/").replace(/^.*\/grammar\/src\//, "")] ?? {}
    const reaches: Reach[] = []

    root.walkRules((rule) => {
      if (underKeyframes(rule)) return
      let ownedProp: string | null = null
      for (const child of rule.nodes) {
        if (child.type === "decl" && OWNED_LOOK_PROP_SET.has(child.prop.toLowerCase())) {
          ownedProp = child.prop.toLowerCase()
          break
        }
      }
      if (ownedProp === null) return

      const sectionOwners = activeSectionOwners(rule, fileOwner)
      const sectionLabel = sectionOwners === null ? "an unmarked section" : `\`${[...sectionOwners].join(", ")}\`'s section`

      for (const rawSelector of rule.selectors) {
        const selector = rawSelector.trim()
        if (selector === "") continue
        const compounds = splitCompounds(selector)
        if (compounds.length === 0) continue

        const subjectCompound = compounds[compounds.length - 1] ?? ""
        const subjects = ownersInCompound(subjectCompound)
        if (subjects.size === 0) continue

        // An ancestor that lists every subject (`:is(Input, Textarea) :is(their own parts)`) is the components reaching into themselves.
        const foreign = compounds.slice(0, -1).map(ownersInCompound)
          .filter((owners) => owners.size > 0 && ![...subjects].every((subject) => owners.has(subject)))
          .flatMap((owners) => [...owners])
        const subject = [...subjects].find((name) => foreign.some((ancestor) => ancestor !== name))
        if (subject !== undefined) {
          const ancestor = foreign.find((name) => name !== subject) as string
          reaches.push({ pair: `${ancestor}>${subject}`, rule, selector, ownedProp, ancestor, subject })
          continue
        }

        for (const subject of subjects) {
          if (sectionOwners === null || !sectionOwners.has(subject)) {
            utils.report({ result, ruleName: componentOwnsLookRuleName, message: componentOwnsLookMessages.outsideOwner(subject, ownedProp, sectionLabel), node: rule, word: selector })
            break
          }
        }
      }
    })

    for (const pair of new Set([...reaches.map((reach) => reach.pair), ...Object.keys(listed)])) {
      const found = reaches.filter((reach) => reach.pair === pair)
      const allowed = listed[pair] ?? 0
      if (found.length > allowed) {
        for (const reach of found) utils.report({ result, ruleName: componentOwnsLookRuleName, message: componentOwnsLookMessages.crossComponentAncestor(reach.ancestor, reach.subject, reach.ownedProp), node: reach.rule, word: reach.selector })
      } else if (found.length < allowed) {
        utils.report({ result, ruleName: componentOwnsLookRuleName, message: componentOwnsLookMessages.staleKnown(pair, allowed, found.length), node: root })
      }
    }
}

export const componentOwnsLook = createPlugin(componentOwnsLookRuleName, Object.assign(componentOwnsLookBase, { ruleName: componentOwnsLookRuleName, messages: componentOwnsLookMessages }))
export default componentOwnsLook
