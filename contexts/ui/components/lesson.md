# Lesson parts: CodeBlock, GradedChoice, Sidenotes, TableOfContents

How code is drawn: [mark.code](../../grammar/core/look.md#marks-and-media); how an answer is: [core](../../grammar/core/look.md#choice), [offset-pop](../../grammar/offset-pop/look.md#choice). Diagrams are [diagram](diagram.md); the prose roles are [text](text.md) (`reading.title`, `reading.body`).

## Job
Teach on one page: show the code a lesson is about, ask a question the learner answers until right, explain the terms of the prose beside it, and let the reader move through a long part.

## Choose

Which component: [pick/read/lesson.code](../pick/read/lesson.code.yaml) `lesson.choose.code`, `lesson.choose.question`, `lesson.choose.terms`, `lesson.choose.outline`.

Choice `lesson.choose.outline-form`: which form the outline takes. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| responsive | the outline stands beside the text in the rail of `Grid kind="main-rail"` (an article, a legal document, a lesson part) | `TableOfContents` with the default `kind`; never a second outline or a breakpoint class | `DNA-COMMON-TOC-COLLAPSED-BAR`, `DNA-COMMON-TOC-WIDE-RAIL` |
| bar | the outline is a bar at every width (a phone-only screen, a narrow pane with no rail) | `TableOfContents kind="bar"` | judgement |

## Use
- **`CodeBlock`**: `scheme` follows the page, or sets the block dark or light whatever the page's theme; `tokens` are Shiki's per line from the server's `highlightCode`; `maxLines` scrolls the code inside; the fold is `isCollapsed` with `onCollapsedChange`, or `defaultCollapsed`, and without either there is none.
- **`GradedChoice`**: `picks` with `onPicksChange` when the learner's answers are saved, else `defaultPicks`. Every answer carries its reason.
- **`Sidenotes`**: `foldLabel(n)` ("Terms (3)") names the fold a narrow frame shows in place of the margin.
- **`TableOfContents`**: `items` or `groups`, an `offset` (the height of a sticky bar above) and a `footer`.
- **Each part of a lesson or an article** stands in a `Section` with an `id` and its name as `ariaLabel`, and no `title`: the Markdown draws the visible heading, and the contents list finds the part.

## Code palette
Code has its own colours, the `--grammar-code-*` tokens (`packages/grammar/src/common/tones-code.css`). They never borrow a status tone or the brand: a red brand never turns keywords red, and red is only the removed side of a diff. An app may set its own values and never points them at its brand. Stories
`Content/Code palette (0.55.1)`.

## Rules
OVERFLOW-4, STATE-7, STATE-8, FOCUS-1, A11Y-2. Stories `Content/Lesson page parts (0.55.1)`.
