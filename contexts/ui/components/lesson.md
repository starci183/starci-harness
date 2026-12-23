# Lesson parts: CodeBlock, GradedChoice, Sidenotes, TableOfContents

No contract role yet: these are the parts of a lesson page, each a Grammar component an app places; their look is the
Grammar's (`src/common/components-lesson.css`), their words the app's. Diagrams are [diagram](diagram.md) (`MermaidDiagram` of the graph ext, on the graph canvas); the prose roles are
[text](text.md) (`reading.title`, `reading.body`).

## Job
Teach on one page: show the code a lesson is about, ask a question the learner answers until right, explain the terms of the prose beside it,
and let the reader move through a long part.

## Choose

Choice `lesson.choose.code`: how code stands on the page. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| article | the code is a fence inside a markdown body | `Markdown` (its `CodeBlock`), see [text](text.md) | judgement |
| excerpt | the code stands on its own: an excerpt of a file the lesson points at | `CodeBlock` with `path`, `start` (the file's own number of the first line), `highlightLines` by those numbers and a `note` saying what to notice | judgement |
| titled | the code is a part of the page the app names in words (an example's input, the expected output, what a program printed) | `CodeBlock` with `title` (the words' own face) and `lineNumbers={false}`; `path` is only ever a file's name, drawn in the code face | judgement |
| folded | the excerpt is reference the reader may skip (the lesson already said what it shows) | `CodeBlock` with `defaultCollapsed`: one row with the file, `lines 64–71 · 2 marked lines` and the badge | judgement |

Choice `lesson.choose.question`: how a lesson asks. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| graded | one right answer among a few, each answer with its reason | `GradedChoice` (`options` with `isCorrect` and `explanation`); a wrong pick locks with its reason and the learner picks again | judgement |
| form | the answer is typed, or several answers are right | not this part: a form ([field](field.md)) | judgement |

Choice `lesson.choose.terms`: how a term of the prose is explained. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| margin | the page has several terms a learner may not know, and a wide frame can hold a margin column | `Sidenotes` around the prose with `notes`, each term a `SidenoteTerm id` | judgement |
| inline | one or two terms, or a frame with no room for a margin (a card, a chat answer) | `GlossaryTerm` ([text](text.md)) | judgement |

Choice `lesson.choose.outline`: whether a long part carries an outline. A part of four or more titled sections taller than the screen takes a
`TableOfContents` in the column beside it (`items` are the sections' ids and names; `offset` is the height of a sticky bar above); a shorter part
takes none. Measure: judgement.

Choice `lesson.choose.outline-form`: which form the outline takes. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| responsive | the outline stands beside the text in the rail of `Grid kind="main-rail"` (an article, a legal document, a lesson part) | `TableOfContents` with the default `kind`: the rail beside the column, and once the layout collapses on a phone the sticky contents bar leading the column for the document's whole length; never a second outline or a breakpoint class | `DNA-COMMON-TOC-COLLAPSED-BAR`, `DNA-COMMON-TOC-WIDE-RAIL` |
| bar | the outline is a bar at every width (a phone-only screen, a narrow pane with no rail) | `TableOfContents kind="bar"` | judgement |

## Variants
- `CodeBlock`: `scheme` (`page` follows the page; `dark` or `light` sets the block in that theme whatever the page's, from the same tokens:
  the code palette's dark or light set);
  `lineNumbers` (default on); `copyable` (default on); `tokens` (Shiki's tokens per line from the server's `highlightCode`, plain without them);
  `maxLines` (the code scrolls inside past N lines). The header is drawn only when it holds something: a `title`, a `path`, the language, a diff's
  count or the fold. With none of them the block is its code, and Copy stands at the code's end; the line range is said only of numbered lines. The fold is controlled (`isCollapsed`, `onCollapsedChange`) or uncontrolled
  (`defaultCollapsed`); without either the block has no fold.
- `GradedChoice`: `keys` (default A, B, C ...); `picks` with `onPicksChange` (controlled, e.g. a learner's saved answers) or `defaultPicks`.
- `Sidenotes`: the margin column from a 52rem frame; under it the fold `foldLabel(n)` ("Terms (3)") under the prose.

## Code palette
Code has its own colours, the `--grammar-code-*` tokens of `common/tones-code.css`, light and dark. They never borrow a status tone or the
brand (`--accent`): a red brand never turns keywords red, and red is only `deleted`, the removed side of a diff. Every surface that shows
code reads them: `CodeBlock` (its `scheme="dark" | "light"` sets the block's `data-theme`, so the dark or light set applies inside
it), the `renderCode` slot wrapper, inline code in `Markdown kind="article"`, and the markdown ext's Shiki variables
(`--shiki-token-*`), diffs and compare included.

| token | role | light | dark |
|---|---|---|---|
| `fg` / `bg` / `border` | text, ground, hairline edge | #24292F / #FAFAF8 / #E3E3DE | #E6E6E6 / #1E1F24 / #33353D |
| `keyword` | purple | #7A44D6 | #C792EA |
| `function` (and links) | blue | #0862C9 | #82AAFF |
| `string` | green | #08743A | #C3E88D |
| `number`, `constant` | orange | #A04F00 | #F78C6C |
| `type` | teal | #0B6B78 | #89DDFF |
| `comment` (italic), `gutter` | muted | #5F6873 | #959AA4 |
| `punctuation` | slate | #57606A | #A0A6B0 |
| `inserted` / `inserted-bg` | a diff's added row | #116329 / #E9F6ED | #9DDB9F / #1F2F25 |
| `deleted` / `deleted-bg` | a diff's removed row (the only red) | #B42318 / #FCEDEC | #FF9492 / #352225 |
| `highlight-line` / `highlight-edge` | a marked line: neutral blue tint, 2px edge | #EFF3FA / #6B8FD6 | #272C38 / #5C7CC2 |

Every ink reaches WCAG AA 4.5:1 on the ground and on each line tint in both themes (looked at in the stories, light and dark). An app may set its own
values; it never points them at its brand. Stories `Content/Code palette (0.55.1)` (TS, bash and diff, light and dark).

## Size
`GradedChoice` answers read at `reading.body` on a plate at least 68 high, the key a 32 round mark. `CodeBlock` code is 13 mono on the body line
(22), its header 48. The margin column is 16rem.

## States
- `CodeBlock`: loading (`isLoading`) keeps the frame and header, the code laid out unseen under a shimmer; folded; open.
- `GradedChoice` answer: open, wrong (the verdict and the reason, locked), correct (the
  verdict and the reason), each told by a mark as well as its tone ([core](../../grammars/core/look.md#choice), [offset-pop](../../grammars/offset-pop/look.md#choice)), spent (every answer still open once the right one is found: muted words, locked). Inside a loading
  region it waits inert.
- `Sidenotes`: a note is active while its term is hovered or focused (the accent edge on the note, the foreground underline on the term).
- `TableOfContents`: the section in view is active (foreground on the rail, `aria-current="location"`); inside a loading region it waits inert. In the rail of a collapsed main-rail layout it is the contents bar: closed (the section in view named, its place and count above it) or open (the list folded under the bar); a pick closes it.

## Owner split
- **Grammar owns:** the plates, the verdicts and their tones; the code block's frame, gutter, band and fold, and the code palette; the margin column, the notes' places
  level with their terms and the fold; the outline's rail, scroll spy and jump (smooth unless reduced motion).
- **Knowledge decides:** the rows above.
- **App author decides:** the code and its file, the question, the answers and their reasons, the terms and notes, the sections, every word
  (`labels`, `foldLabel`, `title`).

## Accessibility
Each answer is a real button (Tab, the arrow keys, Home and End move; Enter or Space picks; a locked one is `aria-disabled`; the verdict is
announced politely). A `SidenoteTerm` is a button described by its note; a press brings the note into view (on a narrow frame it opens the
fold). The margin column is a named `complementary` landmark, the outline a named `navigation`. The code scrolls inline as a named region, a Tab
stop; its gutter numbers are never selected or copied, and Copy writes the code as written.

## Rules
OVERFLOW-4, STATE-7, STATE-8, FOCUS-1, A11Y-2. Stories `Content/Lesson page parts (0.55.1)`.
