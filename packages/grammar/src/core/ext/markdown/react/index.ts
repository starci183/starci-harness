/** The drawn body of a markdown tree, its handle and its words. */
export { Markdown, type HighlightTone, type MarkdownHandle, type MarkdownHighlight, type MarkdownLabels, type MarkdownProps } from "./MarkdownView.js"
export { DEFAULT_LABELS } from "./labels.js"
/** Shiki in the browser, lazily, for the lesson `CodeBlock` (and any code an app draws outside a markdown text). */
export { useCodeTokens } from "./useCodeTokens.js"
/** The page of a note being edited (the app brings the editor). */
export { RichNoteSurface, type RichNoteSurfaceProps } from "./RichNoteSurface.js"
