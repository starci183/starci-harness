# Text

The steps, their sizes and their roles are [presentation](../presentation.md#type)'s, and each family's face is [core](../../grammar/core/look.md#type), [offset-pop](../../grammar/offset-pop/look.md#type). Contract of a link: [Link](../../grammar/contract.md#link).

## Job
Say words: a run of text at one of the type scale's steps, with `isStrong` for emphasis inside it. It is the leaf every sentence is made of, and it is never a layout and never a heading.

## Choose

Which component: [pick/read/text.role](../pick/read/text.role.yaml) `text.choose.role`.

Choice `text.choose.content`: what may stand inside a `Text`. Words, `Badge`, `Icon`, a link or a strong span. A block (a `Stack`, a card, a table, a list row, a plain `div` or `ul`) is a layout, and a layout is closed before the next one opens (R357).

## Size
Hierarchy comes from weight and tone, not size: `md` for all UI text, `xs` only for small names (meta, badges, counts, timestamps), `isStrong` for the primary text of a row or a table. The reading roles are for prose a learner reads, and a lesson's answers (`GradedChoice`) read at
`reading.body` too; console text never takes them.

## Tone
A state tone on a `Text` is a state SAID IN WORDS ("Đang bật", "Chờ bạn duyệt", "Lỗi"), with no dot and no badge. It never colours a sentence that states nothing. A live process with its dot is a `Badge isDot` ([pick/state/chip.repeat](../pick/state/chip.repeat.yaml) `chip.choose.repeat:live-status`).

## Link and Sublabel
A `Link` only ever goes to another page: a command is a Button (CTA-2). It has no size and no look to pass but its `variant` (lint `starci-grammar/link-look`):

| The link | `variant` |
| --- | --- |
| stands in a sentence | none |
| ends a section's head | `head` |
| stands alone and is not prose: a back or cancel link ("Quay lại đăng nhập"), a legal footer ("Điều khoản"), a navigation entry | `plain` |

Whether a link is prose or stands alone is judgement, so no lint reads it.

`Sublabel` is the group label that sits above a card inside a section ("Được tự làm" above its card): one short line, not a heading. An app never builds it from a `Text` size and a weight ([card](card.md) LABEL-SUBLABEL-HIERARCHY).

## Course content is a markdown string (`Markdown`)
When the body of a lesson or article arrives as markdown, render it with `Markdown` ([pick/read/markdown.renderer](../pick/read/markdown.renderer.yaml) `markdown.choose.renderer`); an app never hand-parses it into blocks and never injects HTML. The article's own title stands above it: an h1 in the string is demoted.
Every word the component speaks (Copy, Copied, the names of diagrams and tables, a task's state) comes from `labels`, translated by the app. `lines` in it names a fence with no language for a screen reader.

- **A `mermaid` fence** stays code unless the app passes the graph ext's diagram: `renderDiagram={(diagram) => <MermaidDiagram {...diagram} height="md" />}`.
- **Highlighted code** is the app's `renderCode={({ language, value }) => ReactNode}`: it replaces only the code body, and returns `null` while the highlighter loads. Grammar depends on no highlighter: the app highlights with `react-shiki` ([pins](../../stack/pins.yaml)), lazily when the block nears the viewport, in
  the app's theme, and returns the markup inside `<div data-grammar-fenced-code-highlight="true">`. Stories `HighlightedCodeSlot`, `CodeSlotFallback`.

## Code and terms (CODE-BLOCK-LANGUAGE)
`CodeBlock`: `path` names the file in place of the language; `lineNumbers`, `highlightLines` (`[4, [7, 9]]`) and `note` (one caption line under the code) are for a lesson's excerpt ([lesson](lesson.md)). A one-line command with no `title`, `path` or Copy draws no header for its language, so nothing needs to be hidden. A term
the reader may not know is a `GlossaryTerm` (`<GlossaryTerm definition="...">idempotency key</GlossaryTerm>`). Story `Content/Lesson parts (0.55.1)`.

## Rules
FONT-7..9. Lint: `starci-grammar/same-line-size`, `starci-grammar/table-cell-type`; R357 (`starci-grammar/text-inline-only`), R358 (`starci-grammar/no-text-heading`): a heading is the group's own title, so the outline, the level and the spacing come from the component that owns them.
