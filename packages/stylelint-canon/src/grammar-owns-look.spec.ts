/** Positive and negative cases of `starci-grammar/component-owns-look`, the Grammar's own lint rule. They stand here because the Grammar package holds no spec (contexts/ui/judge/grammar-no-tests.yaml). */
import assert from "node:assert/strict"
import { resolve } from "node:path"
import test from "node:test"
import stylelint from "stylelint"
import componentOwnsLook from "../../grammar/scripts/lint/component-owns-look.mts"

const COMMON = "packages/grammar/src/common/styles.css"
const NAV = "packages/grammar/src/common/components-navigation.css"
const OVERLAYS = "packages/grammar/src/common/components-overlays.css"
const FORMS = "packages/grammar/src/common/components-forms.css"
const CARD_KB = "packages/grammar/src/common/components-card-keyboard.css"
const AVATAR_GRP = "packages/grammar/src/common/components-avatar-group.css"
const REPLY_STRIP = "packages/grammar/src/common/components-reply-strip.css"
const DROPZONE = "packages/grammar/src/common/components-dropzone.css"
const RAMPS = "packages/grammar/src/common/ramps.css"
const CHAT_EXT = "packages/grammar/src/core/ext/chat/styles.css"
const GRAPH_EXT = "packages/grammar/src/core/ext/graph/vault/knowledge-graph.css"
const GRAPH_STEPS = "packages/grammar/src/core/ext/graph/steps/styles.css"
const OFFSET_POP = "packages/grammar/src/offset-pop/styles.css"
const OFFSET_POP_NAV = "packages/grammar/src/offset-pop/components-navigation.css"

const rule = async (code: string, file = COMMON) => {
  const { results } = await stylelint.lint({ code, codeFilename: resolve(file), config: { plugins: [componentOwnsLook], rules: { "starci-grammar/component-owns-look": true } } })
  return results.flatMap((entry) => entry.warnings)
}

const INVALID_CASES: readonly { readonly id: string; readonly file: string; readonly code: string; readonly match: RegExp }[] = [
  {
    id: "NEG-01 Scenario 9: Stepper -> IconTile (class)",
    file: OFFSET_POP_NAV,
    code: `/* @grammar-owner: Stepper */\n.grammar-common-root[data-grammar-family="offset-pop"] .starci-core-stepper .starci-core-icon-tile { background: transparent; color: inherit; }`,
    match: /IconTile/,
  },
  {
    id: "NEG-02 Scenario 9: Stepper -> IconTile (data-component)",
    file: OFFSET_POP_NAV,
    code: `/* @grammar-owner: Stepper */\n.grammar-common-root[data-grammar-family="offset-pop"] [data-component="Stepper"] [data-grammar-step-marker] > .starci-core-icon-tile { background: transparent; color: inherit; }`,
    match: /IconTile/,
  },
  {
    id: "NEG-03 Timeline -> IconTile",
    file: NAV,
    code: `/* @grammar-owner: Timeline */\n.starci-core-timeline-marker > .starci-core-icon-tile[data-size="item"] { background: var(--surface); border-radius: 9999px; box-shadow: 0 0 0 2px var(--border); }`,
    match: /IconTile/,
  },
  {
    id: "NEG-04 EmptyNotice -> IconTile",
    file: COMMON,
    code: `/* @grammar-owner: EmptyNotice */\n.starci-core-empty-notice > .starci-core-icon-tile { border-radius: var(--grammar-radius-round); background: var(--info-soft); }`,
    match: /IconTile/,
  },
  {
    id: "NEG-05 Toast -> Button",
    file: OVERLAYS,
    code: `/* @grammar-owner: Toast */\n.starci-core-toast .starci-core-button { background: var(--surface); color: var(--foreground); }`,
    match: /Button/,
  },
  {
    id: "NEG-06 Alert -> Button",
    file: OVERLAYS,
    code: `/* @grammar-owner: Alert */\n.starci-core-alert .starci-core-button { border-color: var(--border); box-shadow: none; font-weight: 600; }`,
    match: /Button/,
  },
  {
    id: "NEG-07 CardKeyboard -> Button",
    file: CARD_KB,
    code: `/* @grammar-owner: CardKeyboard */\n.starci-core-card-keyboard .starci-core-button { border: 1px solid var(--border); border-radius: 0.5rem; background: var(--surface); box-shadow: var(--shadow-sm); }`,
    match: /Button/,
  },
  {
    id: "NEG-08 SiteHeader -> IconButton",
    file: NAV,
    code: `/* @grammar-owner: SiteHeader */\n.starci-core-site-header .starci-core-icon-button { border: 1px solid var(--border); background: transparent; color: var(--foreground); }`,
    match: /IconButton/,
  },
  {
    id: "NEG-09 AiChat -> Textarea",
    file: CHAT_EXT,
    code: `/* @grammar-owner: AiChat */\n.starci-ai-chat .starci-core-textarea { border: none; border-radius: 0; background: transparent; box-shadow: none; outline: none; }`,
    match: /Textarea/,
  },
  {
    id: "NEG-10 AvatarGroup -> Avatar",
    file: AVATAR_GRP,
    code: `/* @grammar-owner: AvatarGroup */\n.starci-core-avatar-group .starci-core-avatar { outline: 2px solid var(--danger); border-radius: var(--grammar-radius-round); }`,
    match: /Avatar/,
  },
  {
    id: "NEG-11 Board -> ListRow",
    file: COMMON,
    code: `/* @grammar-owner: Board */\n.starci-core-board .starci-core-list-row { background: var(--surface); border: 1px solid var(--border); border-radius: var(--grammar-radius-card); }`,
    match: /ListRow/,
  },
  {
    id: "NEG-12 Outgoing MessageBubble -> Text",
    file: COMMON,
    code: `/* @grammar-owner: MessageBubble */\n.starci-core-message-bubble[data-side="outgoing"] .starci-core-text { color: var(--accent-foreground); opacity: 0.85; }`,
    match: /Text/,
  },
  {
    id: "NEG-13 Outgoing MessageBubble -> Badge",
    file: COMMON,
    code: `/* @grammar-owner: MessageBubble */\n.starci-core-message-bubble[data-side="outgoing"] .starci-core-badge { background: transparent; border-color: currentColor; color: var(--accent-foreground); }`,
    match: /Badge/,
  },
  {
    id: "NEG-14 Outgoing MessageBubble -> ReplyStrip (even in ReplyStrip file)",
    file: REPLY_STRIP,
    code: `/* @grammar-owner: ReplyStrip */\n.starci-core-message-bubble[data-side="outgoing"] .starci-core-reply-strip { background: transparent; color: inherit; opacity: 0.9; }`,
    match: /MessageBubble|ReplyStrip/,
  },
  {
    id: "NEG-15 PaneSection -> Tabs",
    file: COMMON,
    code: `/* @grammar-owner: PaneSection */\n.starci-core-pane-section .starci-core-tabs { border-block-end: none; background: var(--surface); }`,
    match: /Tabs/,
  },
  {
    id: "NEG-16 Cross-file unmarked override",
    file: COMMON,
    code: `@layer starci-grammar-common {\n  .starci-core-badge { background: var(--info-soft); color: var(--info-soft-foreground); }\n}`,
    match: /Badge/,
  },
  {
    id: "NEG-17 Wrong-section direct override (Footer -> Link)",
    file: NAV,
    code: `/* @grammar-owner: Footer */\n.starci-core-link { color: var(--muted); text-decoration-line: underline; }`,
    match: /Link/,
  },
  {
    id: "NEG-18 :is()-wrapped foreign ancestor",
    file: OVERLAYS,
    code: `/* @grammar-owner: Alert, Toast */\n:is(.starci-core-alert, .starci-core-toast) .starci-core-button { color: var(--foreground); }`,
    match: /Button/,
  },
  {
    id: "NEG-19 StepCard -> Badge (graph steps ext)",
    file: GRAPH_STEPS,
    code: `/* @grammar-owner: StepCard */\n.starci-step-node .starci-core-badge { background: var(--surface); border-color: var(--border); }`,
    match: /Badge/,
  },
]

const VALID_CASES: readonly { readonly id: string; readonly file: string; readonly code: string }[] = [
  {
    id: "POS-01 Own-section IconTile",
    file: COMMON,
    code: `/* @grammar-owner: IconTile */\n.starci-core-icon-tile { border-radius: var(--grammar-radius-round); background: var(--default-soft); color: var(--default-soft-foreground); }`,
  },
  {
    id: "POS-02 Context self-selector: IconTile[data-grammar-in-marker]",
    file: COMMON,
    code: `/* @grammar-owner: IconTile */\n.starci-core-icon-tile[data-grammar-in-marker] { background: transparent; color: inherit; }`,
  },
  {
    id: "POS-03 Context self-selector: Badge[data-grammar-on-accent]",
    file: COMMON,
    code: `/* @grammar-owner: Badge */\n.starci-core-badge[data-grammar-on-accent] { background: transparent; border-color: currentColor; color: inherit; }`,
  },
  {
    id: "POS-04 Context self-selector: Image[data-grammar-in-framed-ground]",
    file: NAV,
    code: `/* @grammar-owner: Image */\n.starci-core-image[data-grammar-in-framed-ground] { background: transparent; border-radius: 0; }`,
  },
  {
    id: "POS-05 Context self-selector: Textarea[data-grammar-in-composer]",
    file: FORMS,
    code: `/* @grammar-owner: Textarea */\n.starci-core-textarea[data-grammar-in-composer] { border: none; background: transparent; box-shadow: none; }`,
  },
  {
    id: "POS-06 Context self-selector: Button[data-grammar-in-toast]",
    file: COMMON,
    code: `/* @grammar-owner: Button */\n.starci-core-button[data-grammar-in-toast] { background: var(--surface); color: var(--foreground); }`,
  },
  {
    id: "POS-07 Context self-selector: Avatar[data-grammar-in-group]",
    file: COMMON,
    code: `/* @grammar-owner: Avatar */\n.starci-core-avatar[data-grammar-in-group] { box-shadow: 0 0 0 2px var(--surface); }`,
  },
  {
    id: "POS-08 Host placement: flex",
    file: GRAPH_EXT,
    code: `/* @grammar-owner: KnowledgeGraph */\n.starci-knowledge-graph .starci-core-icon-tile { flex: none; }`,
  },
  {
    id: "POS-09 Host placement: margin + align-self",
    file: COMMON,
    code: `/* @grammar-owner: DropdownMenu */\n.starci-core-menu-item > .starci-core-badge { margin-inline-start: auto; align-self: center; }`,
  },
  {
    id: "POS-10 Host placement: min-width + grid-area",
    file: NAV,
    code: `/* @grammar-owner: TopBar */\n.starci-core-top-bar .starci-core-button { min-width: 0; grid-area: actions; justify-self: end; }`,
  },
  {
    id: "POS-11 Host placement: position + inset + order",
    file: COMMON,
    code: `/* @grammar-owner: IconButton */\n.starci-core-icon-button > .starci-core-badge { position: absolute; inset-block-start: -0.25rem; inset-inline-end: -0.25rem; order: 2; }`,
  },
  {
    id: "POS-12 Family-sheet own-hook: offset-pop Button",
    file: OFFSET_POP,
    code: `/* @grammar-owner: Button */\n.grammar-common-root[data-grammar-family="offset-pop"] .starci-core-button { border: 2px solid var(--foreground); box-shadow: 2px 2px 0 var(--foreground); }`,
  },
  {
    id: "POS-13 Family-sheet own context hook: offset-pop IconTile[data-grammar-in-marker]",
    file: OFFSET_POP_NAV,
    code: `/* @grammar-owner: IconTile */\n.grammar-common-root[data-grammar-family="offset-pop"] .starci-core-icon-tile[data-grammar-in-marker] { background: transparent; color: inherit; }`,
  },
  {
    id: "POS-14 Dedicated single-owner file (Dropzone)",
    file: DROPZONE,
    code: `@layer starci-grammar-common {\n  .starci-core-dropzone { border: 1px dashed var(--border); border-radius: var(--grammar-radius-card); background: var(--surface); }\n}`,
  },
  {
    id: "POS-15 Own child parts inside own root (DescriptionList)",
    file: NAV,
    code: `/* @grammar-owner: DescriptionList */\n.starci-core-description-list .starci-core-description-term { color: var(--muted); font-weight: 500; }`,
  },
  {
    id: "POS-16 Multi-owner shared base rule",
    file: OVERLAYS,
    code: `/* @grammar-owner: Alert, Toast, Meter, AlertDialog */\n:is(.starci-core-alert, .starci-core-toast, .starci-core-meter, .starci-core-alert-dialog) { color: var(--foreground); }`,
  },
  {
    id: "POS-17 Nested @layer / @media own-section rule",
    file: COMMON,
    code: `/* @grammar-owner: Badge */\n@layer starci-grammar-lock {\n  @media (prefers-reduced-motion: reduce) {\n    .starci-core-badge[data-kind="count"] { font-variant-numeric: tabular-nums !important; }\n  }\n}`,
  },
  {
    id: "POS-18 Root-only token sheet skipped (ramps.css)",
    file: RAMPS,
    code: `@layer starci-grammar-theme {\n  .grammar-common-root { --grammar-radius-round: 9999px; --grammar-bar-track: var(--starci-core-track); }\n}`,
  },
  {
    id: "POS-19 Own child parts inside StepCard (graph steps ext)",
    file: GRAPH_STEPS,
    code: `/* @grammar-owner: StepCard */\n.starci-step-node .starci-step-header { color: var(--foreground); font-weight: 500; }`,
  },
]

test("component-owns-look rejects all 18 cross-component and outside-owner look overrides", async () => {
  for (const entry of INVALID_CASES) {
    const warnings = await rule(entry.code, entry.file)
    assert.ok(warnings.length >= 1, `${entry.id}: expected at least 1 warning, got 0`)
    assert.match(warnings[0]?.text ?? "", entry.match, entry.id)
  }
})

test("component-owns-look accepts all 18 own-section, context self-selector, family-hook, and host-placement cases", async () => {
  for (const entry of VALID_CASES) {
    const warnings = await rule(entry.code, entry.file)
    assert.deepEqual(warnings, [], `${entry.id}: expected 0 warnings`)
  }
})

test("an ancestor list that holds every subject is not a reach", async () => {
  const fields = `/* @grammar-owner: Input, Textarea */\n:is([data-component="Input"], [data-component="Textarea"])[data-invalid] :is(.starci-core-input-control, .starci-core-textarea-control) { outline: 0; }`
  const overlays = `/* @grammar-owner: Dialog */\n:is(.starci-core-dialog, .starci-core-drawer) > .starci-core-overlay-header ~ .starci-core-overlay-body { color: var(--muted); }`
  assert.deepEqual(await rule(fields), [])
  assert.deepEqual(await rule(overlays), [])
  assert.equal((await rule(`/* @grammar-owner: Button */\n:is(.starci-core-alert, .starci-core-toast) .starci-core-button { color: red; }`)).length, 1)
})

test("a listed reach is quiet, one more is reported, one fewer asks for the lower number", async () => {
  const one = `/* @grammar-owner: Button */\n.starci-core-alert .starci-core-button { color: red; }`
  const run = async (code: string, count: number) => {
    const { results } = await stylelint.lint({ code, codeFilename: resolve(COMMON), config: { plugins: [componentOwnsLook], rules: { "starci-grammar/component-owns-look": [true, { known: { "common/styles.css": { "Alert>Button": count } } }] } } })
    return results.flatMap((entry) => entry.warnings.map((warning) => warning.text))
  }
  assert.deepEqual(await run(one, 1), [])
  assert.equal((await run(`${one}\n.starci-core-alert > .starci-core-button { color: blue; }`, 1)).length, 2)
  assert.match((await run(one, 2))[0] ?? "", /write 1/)
})

