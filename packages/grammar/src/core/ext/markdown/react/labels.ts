import type { MarkdownLabels } from "./MarkdownView.js"

// The English words of the drawn body: plain values, which a server component can read too.

export const DEFAULT_LABELS: MarkdownLabels = {
    copy: "Copy",
    copied: "Copied",
    copyError: "Could not copy",
    tabs: "Views",
    code: "Code",
    preview: "Preview",
    tab: "Tab",
    expected: "Expected",
    received: "Received",
    table: "Table",
    diagram: "Diagram",
    diagramError: "This diagram could not be drawn",
    info: "Note",
    warn: "Warning",
    danger: "Danger",
    tip: "Tip",
}
