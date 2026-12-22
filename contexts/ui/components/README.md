# Components

One page per component role: **when and how** to use it. What the role *is* in every grammar (anatomy,
variants, the three Button looks, the size set, states, what a grammar keeps or may change) is the grammar
contract's entry for that role ([../../grammars/contract.md](../../grammars/contract.md)); what HeroUI ships
underneath is [../../vendor/heroui.md](../../vendor/heroui.md). These pages link both and restate neither.

Every page has the same sections, so a hardening always has one place to land:

| Section | Holds |
| --- | --- |
| Job | the one thing the role is for |
| Choose | every decision the author makes about the role, each one decision table (format below) |
| Variants | which declared fact or context picks the variant, and why; never a decision the Choose tables own |
| Size | its steps on [../scale.md](../scale.md) |
| States | which carriers it holds |
| Owner split | grammar owns / knowledge decides / app author decides |
| Rules | rule ids and lint ids, never their text |

## The Choose format

A Choose section is layer 2 of [../../grammars/README.md](../../grammars/README.md#three-layers): what the LLM
decides, read from a table and cited. Each decision is one table, opened by one line:

```text
Choice `<role>.choose.<decision>`: <the question the table answers>
```

| Column | Holds |
| --- | --- |
| Row | a short lowercase key, stable like the anchor; a row is cited, never renumbered |
| When | the condition, stated as facts the spec or the placement already settled (never a look) |
| Choose | the component, variant, step or composition that condition takes |
| Measure | `DNA-...` when a DNA gate already measures the row's outcome; `candidate: <what to count or measure>` when it could be measured; `judgement` when only a reader can tell |

Rules of the format:

- **Exactly one row applies.** The rows of one table exclude each other; when two could apply, the earlier row
  wins and the table says so. A condition no row covers is a gap the owner closes with a row, not improvised.
- **Cite the row.** A spec, a draw record or a code review names each choice it made as `<anchor>:<row>`, for
  example `tabs.choose.level:region` or `button.choose.variant:border`. The anchor is stable: a renamed decision
  keeps its anchor, a removed one is never reused.
- **One owner per decision.** A decision has one table in the whole tree; a page that depends on another
  page's decision links its anchor and does not copy its rows. Composition rules (`CTA-*`, `COLLECTION-*`) state
  the law; the table that applies it lives on the component page.
- **Measured rows move down.** A `candidate` row whose measure lands in a DNA gate turns into `DNA-...`; the row
  stays as the choice and the law moves to [contract.yaml](../../grammars/contract.yaml) `mustKeep`.

The anchors are found by their opening line; no list of them is kept by hand. Two decisions live outside this
folder because they are not about one role: `scale.choose.step` ([../scale.md](../scale.md#the-ramp)) and
`space.choose.gap` ([../presentation.md](../presentation.md#space)).

## Choosing a role

This table only routes a need to the page whose own Choose tables decide; it is not cited.

| The need | Page |
| --- | --- |
| run a command or follow a destination | [button](button.md) |
| preview an actual color value from a palette or material sample | [color-swatch](color-swatch.md) |
| several actions together: a decision with its way out, peer commands on one object | [action-group](action-group.md) |
| frame a route page; name it: trail, heading, status, commands, page tabs | [page-header](page-header.md) |
| hold one entry task beside contextual identity | [entry-frame](entry-frame.md) |
| name the date of a calendar region without selecting it | [calendar-day](calendar-day.md) |
| switch which panel or area shows | [tabs](tabs.md) |
| choose one value inside a form or toolbar | [select](select.md) |
| answer a phone screen of Offset Pop: pick from a sheet, order blocks, check | [offset-pop-keys](offset-pop-keys.md) |
| filter or tag by peer categories; label an outcome; mark a status with a dot | [chip](chip.md) |
| type a value, or copy one the product holds | [text-field](text-field.md) |
| space the label, control, help and fields of any form control | [field](field.md) |
| present one object | [card](card.md) |
| a task that interrupts, or a secondary task beside the page | [dialog-drawer](dialog-drawer.md) |
| the places of the app: the sidebar and the tone of its counts | [sidebar](sidebar.md) |
| the compact width's bar of daily places and its sheet of the rest | [bottom-nav](bottom-nav.md) |
| one search of the whole app, grouped results, Ctrl K | [command-palette](command-palette.md) |
| a vault of linked notes: explorer tree, note tabs, live-preview editor, side panel, status bar, quick switcher, graph of the notes | [vault](vault.md) |
| commands that do not deserve a visible button | [menu](menu.md) |
| several of one kind of thing; a list that searches, filters or pages (a section); the stages of one process | [list-table](list-table.md) |
| report an outcome or a notice | [toast-alert](toast-alert.md) |
| enter something, show what was earned, end a lesson in Offset Pop | [offset-pop-objects](offset-pop-objects.md) |
| show items as stages, as entries on two axes, or as a few amounts to compare | [data-views](data-views.md) |
| fill a form the schema describes, filled by the person and an agent together; approve one request on a card with its facts and a quick edit; the first tab of an agent; what an agent remembers and two notes that disagree | [schema-form](schema-form.md) |
| draw a chart or a sparkline (a measure over a category or a date) | [charts](charts.md) |
| take files or folders to upload, and show each upload until it is done | [upload](upload.md) |
| a chat with an assistant: streaming answers, tool calls and a proposed result to approve | [ai-chat](ai-chat.md) |
| show words taken from a source (a stored note, a chat line, a template) in a pane, a card or a drawer | [quote](quote.md) |
| say words, or title a group of blocks | [text](text.md) |
| say who speaks and how in an Offset Pop chat, and answer with the thumb | [speech](speech.md) |
| show one message of a conversation | [message bubble](message-bubble.md) |
| a region with nothing in it yet, not ready until a setup step, or failed | [empty-state](empty-state.md) |
| a compact identity beside a name | [identity-mark](identity-mark.md) |
| show a picture that carries content: a photo, a screenshot, an upload | [image](image.md) |
| play a recording: MP4, WebM, an HLS or DASH stream | [video](video.md) |
| draw decorative or generated character (mascot) art: a hero, a marketing band, the picture of a page-level state | [illustration](illustration.md) |
| divide a full-bleed area into flush panes with dividers, side by side and stacked (a list, a main column, an info rail), place a pane's content at its one inset, resize adjacent panes, or frame a docs page with navigation and sticky aside (`DocsFrame`) | [pane-grid](pane-grid.md) |
| write one region by hand (the app's own plain div and CSS, or a library) because no grammar component or composition fits (a last resort, with its reason) | [fragment](fragment.md) |
| move a public marketing page: a section rising into view, a loop of names, a figure counting up, a picture that follows the text | [motion](motion.md) |
| draw a diagram: an article's Mermaid source, or nodes and edges the app holds | [diagram](diagram.md) |
| a lesson page: a code excerpt, a question answered until right, terms in the margin, the outline of a long part | [lesson](lesson.md) |
| ONLY when the reader must see a structure of steps, relations or clusters (a run's flow, a data ERD, a knowledge map): the core's graph ext | [graph](graph.md) |
| ONLY for a long authored document written as markdown: the core's markdown ext | [markdown](markdown.md) |
| show a live Grammar screen scaled uniformly to fit a slot (`ProductFrame`), or choreograph timed demo overlays over one (`@starci/grammar/ext/demo` `DemoStage`) | [product-frame](product-frame.md) |
| say where the reader is in a flow of stops, on an Offset Pop screen | [journey](journey.md) |
| guide the reader through a multi-step questionnaire or assessment one prompt at a time to a settled result | [wizard](wizard.md) |
| present numbered legal clauses, captioned non-cropping figures, or dated changelog entries | [editorial](editorial.md) |
| arrange heterogeneous feature tiles (`BentoGrid`/`BentoCell` wrapping `SurfaceCard`), pair media with copy (`MediaRow`), or show a stepped capability ladder (`TierScale`); contrast options or pricing tiers by composing `SurfaceCard` + `CheckList`/`DescriptionList` | [data-views](data-views.md) |
