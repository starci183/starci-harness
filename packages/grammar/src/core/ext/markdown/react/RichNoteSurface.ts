import { createElement as h, type ReactNode } from "react"

export interface RichNoteSurfaceProps {
    /** The editor's content host (for Tiptap, `<EditorContent />`); the element it mounts carries `RICH_NOTE_CLASS.content`. */
    readonly children: ReactNode
    /** The editor's floating menus (`SelectionToolbar`, `CaretMenu`), outside the scroller. */
    readonly overlays?: ReactNode
    readonly isReadOnly?: boolean
}

/**
 * Use when the app's own editor writes a note (its content host is `children`); not to show one: `Markdown`.
 *
 * The page of a note being edited: it fills its pane, scrolls inside itself and draws the editor's content with the type and spacing of
 * the same note rendered. It holds no editor: the app brings one and names its nodes with `RICH_NOTE_CLASS`.
 */
export const RichNoteSurface = ({ children, overlays, isReadOnly = false }: RichNoteSurfaceProps): ReactNode =>
    h(
        "div",
        { className: "starci-rich-note", "data-component": "RichNoteSurface", "data-tier": "frame" },
        h(
            "div",
            { className: "starci-rich-note-scroller", "data-rich-note-scroller": "true", "data-readonly": isReadOnly ? "true" : "false" },
            h("div", { className: "starci-rich-note-body" }, children),
        ),
        overlays,
    )
