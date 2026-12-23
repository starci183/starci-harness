# Text

The type scale is [../presentation.md](../presentation.md); the contract holds no role for `Text`, a leaf of that scale.

## Job
Say words: a run of text at one of the type scale's steps, with `isStrong` for emphasis inside it. It is the leaf every
sentence is made of, and it is never a layout and never a heading.

## Choose

Choice `text.choose.role`: what a run of words is. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| title of a group | the words name a group of blocks (a list, a table, a set of cards) | the group's own title: `Section` `title`, a card `label`, or `Heading` for a page outline level; never a strong `Text` | R358 |
| emphasis | one word or phrase in a sentence matters more than the rest | `Text isStrong` inside the sentence | judgement |
| lesson prose | long-form words a learner reads: a lesson's headline or its question, its story, its steps (never console chrome) | `Text role="reading.title"` for the headline, `role="reading.body"` for the prose | judgement |
| eyebrow | a short category or context label standing directly above a page or section heading | `eyebrow?: string` prop on `Hero`, `PageHeader`, or `Section` (no standalone eyebrow component) | type: `string` prop on heading host; lint `no-hand-built-lookalike` |
| visually-hidden | text required for screen readers that stays out of visual paint | `VisuallyHidden` (`children`); never raw `starci-core-visually-hidden` or `sr-only` | lint `no-grammar-internals` |
| copy on a dark or brand band | words standing on a `Section sectionRole="callout"` or `"brand"` band | plain `Text` and `Heading`: the band hands them its ink (`BandInkScope`); never a tone, a colour or an inverse prop, and a card on the band keeps its own ink | DNA-COMMON-SECTION-BAND-INK-CALLOUT, DNA-COMMON-SECTION-BAND-INK-BRAND |
| copy | everything else | `Text` at the step the scale gives the place | judgement |

Choice `text.choose.content`: what may stand inside a `Text`. Words, `Badge`, `Icon`, a link or a strong span. A block (a `Stack`,
a card, a table, a list row, a plain `div` or `ul`) is a layout, and a layout is closed before the next one opens (R357).

A mark that leads a line (`startContent`) stands on the middle of its first line and the words wrap beside it; a `Kbd`, taller than the line, keeps the same middle: the words come to the key (story `Catalog/Kbd` `HintOnTheMiddle`).

## Size
One role, one size ([../presentation.md](../presentation.md#type) FONT-7): `md` 14 for all UI text (body, table cells, buttons, links, inputs, captions, hints), `sm` is
kept as a name and equals `md` (there is no 13), `xs` 12 muted only for small names (meta, badges, counts, timestamps), and
`isStrong` is weight 500 (a row's or a table's primary text is `<Text isStrong>`); hierarchy comes from weight and tone, not
size. `size="figure"` is the display size 20 of a big figure value. Measure: `check:type`
(`packages/grammar/scripts/check-type-roles.mts`). Words that stand on one line share one size step, and `sm` next to `md` is the same step (FONT-8, lint `starci-grammar/same-line-size`), and a table cell
or a list row takes the row type, never a size above 14 (FONT-9, lint `starci-grammar/table-cell-type`). A `Link` inside the
words inherits their size.

The reading group (lesson pages): `reading.title` 28 / 38 at 500 with a little tracking, its lines balanced, and
`reading.body` 17 / 29 at 400; at most 30rem (a phone) they step down to 23 / 32 and 16 / 27. Tokens `--grammar-type-reading-*` in
`src/common/ramps.css`, classes `starci-type-reading-title` and `starci-type-reading-body`. They are for prose a learner reads, so a
lesson's answers (`GradedChoice`) read at `reading.body` too; console text stays on the ten roles. Story `Content/Lesson page parts (0.55.1)`
`ReadingRoles`.

## States
Loading draws the words as a skeleton bar of the same step.

## Tone
`tone` is `default` (the foreground), `muted`, or a state tone, `success`, `warning` or `danger`: a state SAID IN WORDS ("Đang bật", "Chờ bạn duyệt", "Lỗi") in the tone's soft foreground (hue-800, the soft tone rule's text step), with no dot and no badge. A state tone wins over a muted role (a caption "Đang bật" is success). It colours a state, never a sentence that states nothing; a live process with its dot is a `Badge isDot` (`chip.choose.role:live status`). Story `Leaves/Runs tab gaps (0.64.28)` `TextStatusTones`.

## Owner split
- **Grammar owns:** the step, the weight of `isStrong`, the colour pair of a tone.
- **Knowledge decides:** whether the words are a title or a sentence.
- **App author decides:** the words.

## Link and Sublabel
`Link` is HeroUI v3's own link, exactly: `--link`, which the theme sets to the foreground (never the accent), weight 500, no underline at rest; on hover a 1.5px underline 4px below the text in the muted colour; the anchor icon at the end of an external label. A Link only ever goes to another page: a command is a Button (`button.md` "The CTA rule"). `head` adds its arrow, and a current or disabled link draws no underline. A link that stands alone is not prose: a back or cancel link ("Quay lại đăng nhập"), a legal footer ("Chính sách quyền riêng tư", "Điều khoản"), a navigation entry is `variant="plain"` (the foreground colour, no underline, no icon). The section head's `→` is `variant="head"` and unchanged. Not linted: whether a link is prose or standalone is judgement (a lone link in a `Text` may be either), so a check would break correct apps; the review and the gallery shots carry it. It has no size: it inherits the type
size and leading of the line it stands in (14 in a body, 12 inside meta or caption text). Lint `starci-grammar/link-look` refuses a `size` prop and a size,
underline or decoration class on a Link.

`Sublabel` is the group label that sits above a card inside a section ("Được tự làm" above its card): 12, weight 500, muted, one short line. It is not a
heading. An app never builds it from a `Text` size and a weight.

## Rules
FONT-7..9. Lint: `starci-grammar/same-line-size`, `starci-grammar/table-cell-type`. R357 (`starci-grammar/text-inline-only`: a block inside `Text`), R358 (`starci-grammar/no-text-heading`: a strong `Text` that
only titles the blocks after it). A heading is the group's own title, so the outline, the level and the spacing come from the
component that owns them.

## Headings inside a document (ARTICLE-HEADINGS)
Headings h2 to h4 of a note (`Markdown`, the default `kind="note"`) are 14, ranked by weight and tone (h2 bold, h3 semibold, h4 semibold muted) and by the space above them. In a published article (`kind="article"`) they are 22, 18 and the prose size (17, 16 on a phone) at the heading weight: always under the page's own title (24), never the lesson's 28 headline. The heading elements and the outline stay; h1 is the article's own title. Bold and links take the size and the line of the sentence around them, in a paragraph, a list, a table and an article alike.

## Course content is a markdown string (`Markdown`)
When the body of a lesson or article arrives as markdown, render it with `Markdown source={...}` (`kind="article"` for long-form articles); an app never hand-parses it into blocks and never injects HTML. `Markdown` parses the text to a syntax tree (CommonMark with GitHub tables, task lists, strikethrough, autolinks) and maps each node to a grammar part: h1 to h4 become `h2` to `h4` (an h1 is demoted), a paragraph is `Text`, inline code is `Code`, a link is `Link` (inline variant; an absolute http(s) link is external and ends in the arrow, an internal one has none), a table sits in `MarkdownTableFrame`, a fence is a `CodeBlock` with a neutral Copy button, a `mermaid` fence is what the `renderDiagram` slot draws (the app passes the graph ext's `MermaidDiagram`, `renderDiagram={(diagram) => <MermaidDiagram {...diagram} height="md" />}`; without it the fence stays code), an image is an `Image` (with `measure` when bounded) captioned with its alt, a task item is a read-only checkbox. Raw HTML is shown as text (a comment is dropped); a link or image whose scheme is not http(s), mailto, tel or relative is shown as its words. Every word the component speaks (Copy, Copied, `lines` that names a fence with no language for a screen reader, diagram and table names, task state) comes from `labels`, translated by the app.

### Highlighted code is the app's slot (`renderCode`)
`Markdown` takes an optional `renderCode={({ language, value }) => ReactNode}` (`language` is `string | null`, `value` the exact code). Grammar keeps the `CodeBlock` frame, the language label and the Copy action (a fence with no language has no header, its Copy stands at the end of the code); the slot replaces ONLY the code body, and Copy always writes the original `value`. No slot, or a slot that returns `null` (the highlighter still loading), draws the plain `<pre><code>` as before. A `mermaid` fence never reaches the slot. Grammar depends on no highlighter: the app highlights with the pinned `react-shiki` 0.9.2 (`contexts/stack/pins.yaml`), lazily when the block nears the viewport, themes light/dark from the app's theme (`material-theme-lighter` / `material-theme-darker`), and returns the markup inside `<div data-grammar-fenced-code-highlight="true">`. Grammar styles that wrapper (the code palette's `--grammar-code-border` and `--grammar-code-bg`, the one frame is the block's own, inline scroll with the `pre` at `max-content`), so highlighted code scrolls and never wraps (OVERFLOW-4). Stories `HighlightedCodeSlot`, `CodeSlotFallback`.

## A one-line command opens no header for its language (CODE-BLOCK-LANGUAGE)
A lesson's code: `path` names the file in the header in place of the language; `lineNumbers` numbers every line in a gutter
nobody selects or copies; `highlightLines` (`[4, [7, 9]]`) marks lines with the code palette's highlight-line tint and edge across the whole block (never the brand, see [lesson](lesson.md) "Code palette"); `note` is one muted caption
line under the code. A term the reader may not know is a `GlossaryTerm` (`<GlossaryTerm definition="...">idempotency key</GlossaryTerm>`): the
words keep their sentence's look with a dotted underline, and the one-line definition shows under it on hover, on focus and on a tap; it is the
term's description for a screen reader. Story `Content/Lesson parts (0.55.1)`.

`CodeBlock` draws its language badge in the header only when it adds information: a single-line `code` command with no `title`, no `path` and no Copy hides the language badge and has no header; where Copy or the fold draws the header, the language leads it, so the band is never empty. A multi-line block, or one with a `title` or a `path`, keeps its badge.
