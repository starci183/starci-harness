# Markdown: the core's markdown ext

`@starci/grammar/core/ext/markdown` is part of Grammar core, used ONLY for long authored documents that hold directives, highlighted passages, Shiki colours or
figures drawn ahead. Any other markdown is core `Markdown`, plain words are `Text`.

Which component: [pick/read/markdown.renderer](../pick/read/markdown.renderer.yaml) `markdown.choose.renderer`.

The ext imports the core; the core entry never imports the ext, so an app that draws no document installs none of its libraries
(`unified`, `remark-*`, `mdast-util-directive`, `shiki`, `beautiful-mermaid` are optional peers of `@starci/grammar`), and an app never
imports them itself. A mermaid figure the import-time renderer cannot draw is drawn in the browser by the Grammar's own Mermaid.

Raw HTML is never drawn. Every word it shows comes from `labels`, which default to plain English.

## Minimal use

Plain CommonMark/GFM `source` strings use core `<Markdown source={...} />` from `@starci/grammar/common`. For long authored documents with directives (`:::callout`, `:::tabs`, `:::compare`, `:::terminal`), server Shiki highlighting, or source-offset highlights, parse or prepare a `MarkdownTree` and pass `tree` to `@starci/grammar/core/ext/markdown/react`:

```tsx
// globals.css: @import "@starci/grammar/core.css"; then @import "@starci/grammar/core/ext/markdown.css";
import { parse } from "@starci/grammar/core/ext/markdown"
import { Markdown } from "@starci/grammar/core/ext/markdown/react"

const tree = parse("## Hello\n\nSome `code` and a list:\n\n- one\n- two")
return <Markdown tree={tree} labels={{ copy: t("copy"), copied: t("copied") }} />
```

On a server, highlight first and pass the tree:

```tsx
import { prepare } from "@starci/grammar/core/ext/markdown/server"
const { tree, issues } = await prepare(text, "prose")
return <Markdown tree={tree} />
```

An importer checks a text and prerenders its figures once:

```ts
import { isValid, validate } from "@starci/grammar/core/ext/markdown"
import { prerender } from "@starci/grammar/core/ext/markdown/prerender"

if (!isValid(validate(text, "stem"))) refuse()
const { diagrams } = await prerender(text) // store beside the text, pass as <Markdown diagrams>
```

## Entries

| entry | holds |
|---|---|
| `@starci/grammar/core/ext/markdown` | `parse(source, { legacyCaption? })`, `validate(markdown, profile, options?)`, `isValid`, `PROFILES`, `compareSegments`, `diagramKey`, the tree types |
| `@starci/grammar/core/ext/markdown/server` | `prepare(source, profile, options?)`, `highlight(tree)`, `highlightCode(code, lang)` (Shiki, css-variables theme) |
| `@starci/grammar/core/ext/markdown/prerender` | `prerender(source \| tree, { fallback? })`: beautiful-mermaid, then the Grammar's Mermaid (neo look) where a DOM exists; recoloured onto Grammar tokens and sanitized |
| `@starci/grammar/core/ext/markdown/react` | `<Markdown>`, `DEFAULT_LABELS`, the `MarkdownHandle` and `MarkdownHighlight` types |
| `@starci/grammar/core/ext/markdown.css` | the stylesheet of the parts Grammar has no component for |

## `<Markdown>` props

| prop | |
|---|---|
| `profile` | `prose` (default), `stem`, `option` or `report`: an allow-list; what it does not allow is not drawn |
| `tree` (required) | the tree from `parse` or `prepare`; `parse(text, { legacyCaption: RegExp })` makes a paragraph under a captionless mermaid fence that matches it the caption |
| `diagrams` | prerendered figures by key; a missing one is drawn in the browser |
| `labels` | copy, copied, copyError, tabs, code, preview, tab, expected, received, table, diagram, diagramError, info, warn, danger, tip |
| `highlights` | `{ id, start, end, note?, tone? }[]` |
| `onHighlightPress(id)` | given, every mark is a button (click, Enter, Space) |
| `ref` | `{ scrollToHighlight(id): boolean }` |
| `isLoading`, `measure`, `ariaLabel`, `renderPreview(code, lang)` | |

## A note being edited

`RichNoteSurface` (`.../markdown/react`) is the page of a note in the app's own editor: it fills its pane, scrolls inside itself and draws the
editor's content with the rendered note's type and rhythm. `children` is the editor's content host, `overlays` its floating menus, `isReadOnly`
marks the scroller. The editor names what it draws with `RICH_NOTE_CLASS` (`.../markdown`): the content element, chips, tag, callout head,
properties, picker query and the floating box. Pickers are `CaretMenu` and the format bar is `SelectionToolbar`, both hosted (no `anchor`).

## Highlights

`start` and `end` are character offsets into `source` (end exclusive), the offsets `parse` records on every text. `tone` is `neutral`, `accent`, `info`, `success`, `warning` (the default) or `danger`. The split is
exact inside a run of text, an inline code it meets is marked whole, a line break stays inside the mark, and a range across blocks is
marked in each block. `note` is drawn as a caption line under the block where the range ends. Code blocks are not marked.

## What a text may hold

- Fences: ```` ```ts file= highlight= start= ````, ```` ```diff title= lang= ````, ```` ```terminal ````, ```` ```mermaid caption= ```` (caption required).
- `:::compare` with two fences flagged `expected` and `received`.
- Callouts `:::muted|info|warn|danger|tip` with `[title]` or `{title}`.
- In core `Markdown`, a quote that opens with `[!warning] Title` is the static callout (`Alert kind="callout"`) in the kind's tone (tip, hint, success the success tone; warning, caution, question the warning tone; danger, error the danger tone; quote, example neutral; any other a note), with the kind as its title when none is written; the raw marker is never shown to a reader. A note being edited shows the marker only while it holds the focus.
- Legacy containers: `::::::accordion` of `:::::panel{title}`, and `::::tab` of `:::code` / `:::preview`.

`validate` returns `{ code, severity, message, line?, column? }[]`, sorted by line; any `error` means refuse.
