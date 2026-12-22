/**
 * The part names of a rich note being edited: the classes `RichNoteSurface`'s stylesheet (rich-note.css) reads. An app's editor (Tiptap,
 * ProseMirror or any other) puts them on the nodes and decorations it draws; no React and no editor library here, so a schema that also runs
 * in Node can import them. States are data attributes on the part:
 *
 *   chip        `data-kind="record"` (a record, not a note), `data-missing="true"` (a title no note has)
 *   blockquote  `data-callout="<kind>"` with `data-tone="info|success|warning|danger|neutral"` (a callout)
 */
export const RICH_NOTE_CLASS = {
    /** The editable element itself: headings, lists, task lists, quotes, code, tables, rules, images and the placeholder are read from it. */
    content: "starci-rich-note-content",
    /** A wiki link or record chip, its glyph (an svg) and its words. */
    chip: "starci-rich-note-chip",
    chipGlyph: "starci-rich-note-chip-glyph",
    chipLabel: "starci-rich-note-chip-label",
    tag: "starci-rich-note-tag",
    /** The "[!kind]" marker of a callout's first line, and the title after it. */
    calloutMark: "starci-rich-note-callout-mark",
    calloutTitle: "starci-rich-note-callout-title",
    /** The front matter as a table of key and value pairs. */
    properties: "starci-rich-note-properties",
    propertyKey: "starci-rich-note-property-key",
    propertyValue: "starci-rich-note-property-value",
    /** The trigger and query a picker is reading. */
    query: "starci-rich-note-query",
    /** The box an editor floats a `CaretMenu` or a `SelectionToolbar` in: it only stacks it over the page. */
    float: "starci-rich-note-float",
} as const
