import type { ReactNode } from "react"

/** What a node of the tree is: a folder that holds others, a note, or a record of the app's data shown beside the notes. */
export type FileTreeNodeKind = "folder" | "note" | "record"

/** One node of the tree. */
export type FileTreeNode = {
    readonly id: string
    readonly name: string
    readonly kind: FileTreeNodeKind
    /** A folder's nodes, in the order drawn. */
    readonly children?: readonly FileTreeNode[]
    /** `danger`: the node failed (a note whose read failed): its name in the danger tone. */
    readonly tone?: "danger"
    /** A muted word after the name (a count, "lỗi đọc"). */
    readonly hint?: string
    /** A glyph in place of the kind's own (folder, note, record). */
    readonly icon?: ReactNode
    /** The node can be dragged to another folder. Default: true when the tree takes `onMove`. */
    readonly isDraggable?: boolean
    /** A folder that takes a dropped node. Default: true for a folder. */
    readonly isDropTarget?: boolean
}

/** One command of a node's menu, given by the app per node. */
export type FileTreeMenuAction = {
    readonly id: string
    readonly label: string
    /** `danger` a destructive command (delete). */
    readonly tone?: "danger"
}
