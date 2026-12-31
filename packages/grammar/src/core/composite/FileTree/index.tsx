"use client"

import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import { useAct, type ActOutcome } from "../../actOutcome.js"
import { DropdownMenu, type DropdownMenuEntry } from "../../branch/DropdownMenu/index.js"
import { Icon } from "../../leaf/Icon/index.js"
import { HeroChevronDown, HeroCircleStack, HeroDocumentText, HeroFolder } from "../../leaf/Icon/heroicons.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { useIsLoading, useRegionOwnsBusy } from "../../regionScope.js"
import { RowMore } from "../../RowMore.js"
import type { NoChildren } from "../../tier.js"
import type { FileTreeMenuAction, FileTreeNode } from "./data.js"

export type { FileTreeMenuAction, FileTreeNode, FileTreeNodeKind } from "./data.js"

export type FileTreeProps = NoChildren & {
    readonly nodes: readonly FileTreeNode[]
    /** The tree's accessible name ("Tệp"). */
    readonly label: string
    /** The node shown now (the open note): it wears the selected fill. */
    readonly selectedId?: string | undefined
    /** The open folders, controlled; with `onExpandedChange`. */
    readonly expandedIds?: readonly string[]
    /** The open folders at first, when the tree keeps them itself. */
    readonly defaultExpandedIds?: readonly string[]
    readonly onExpandedChange?: (ids: readonly string[]) => void
    /** A note or a record was opened (a press, Enter). A folder press opens or closes the folder. */
    readonly onOpen?: (id: string) => void
    /** A node was dropped on a folder (a drag, or the menu's move entries). */
    readonly onMove?: (id: string, targetFolderId: string) => void
    /** The commands of a node's menu (right click, a long press, the row's more button, Shift F10). */
    readonly menuFor?: (node: FileTreeNode) => readonly FileTreeMenuAction[]
    readonly onMenuAction?: (nodeId: string, actionId: string) => void
    /** The node whose name is being edited in place: its row draws a field with the name selected. */
    readonly renamingId?: string | undefined
    /**
     * The new name: Enter or leaving the field. An unchanged or empty name cancels. It answers how the rename ended: after "refused", or a rejected
     * promise, the field stays with the name that was typed, to be mended or left with Escape; after "done" the app takes `renamingId` away.
     */
    readonly onRename?: (id: string, name: string) => Promise<ActOutcome>
    /** Escape in the rename field (or an unchanged name). */
    readonly onRenameCancel?: (id: string) => void
    /** The name of the menu's move entry ("Chuyển tới"): with `onMove`, the menu lists the folders a node can move to, the keyboard way to move. */
    readonly moveLabel?: string
    /** The more button's name ("Thêm thao tác"). */
    readonly menuLabel?: string
    /** The rename field's name ("Tên mới"). */
    readonly renameLabel?: string
    /** What stands in place of the rows when there is no node. */
    readonly empty?: ReactNode
    /** The nodes are not read yet: skeleton rows in the tree's shape. */
    readonly isLoading?: boolean
}

type Row = { readonly node: FileTreeNode; readonly depth: number; readonly parentId: string | null }

const MOVE_PREFIX = "starci-file-tree-move:"
const DRAG_TYPE = "application/x-starci-file-tree"
const LONG_PRESS_MS = 500
const OPEN_ON_HOVER_MS = 700

const KIND_GLYPH = { folder: HeroFolder, note: HeroDocumentText, record: HeroCircleStack } as const

/** Every node with its depth and parent, in the tree's order. */
const walkAll = (nodes: readonly FileTreeNode[], depth = 0, parentId: string | null = null, rows: Row[] = []): Row[] => {
    for (const node of nodes) {
        rows.push({ node, depth, parentId })
        if (node.children !== undefined) walkAll(node.children, depth + 1, node.id, rows)
    }
    return rows
}

/** The rows drawn: a node is drawn when every folder above it is open. */
const visibleRows = (nodes: readonly FileTreeNode[], open: ReadonlySet<string>, depth = 0, parentId: string | null = null, rows: Row[] = []): Row[] => {
    for (const node of nodes) {
        rows.push({ node, depth, parentId })
        if (node.kind === "folder" && open.has(node.id) && node.children !== undefined) visibleRows(node.children, open, depth + 1, node.id, rows)
    }
    return rows
}

/** The ids of a node and every node under it: a folder never moves into itself. */
const subtreeIds = (node: FileTreeNode, ids = new Set<string>()): Set<string> => {
    ids.add(node.id)
    for (const child of node.children ?? []) subtreeIds(child, ids)
    return ids
}

const isDropFolder = (node: FileTreeNode): boolean => node.kind === "folder" && node.isDropTarget !== false

const RenameField = ({ node, label, onRename, onCancel }: { readonly node: FileTreeNode; readonly label: string; readonly onRename: (id: string, name: string) => Promise<ActOutcome>; readonly onCancel: (id: string) => void }) => {
    const field = useRef<HTMLInputElement>(null)
    const done = useRef(false)
    const refusedName = useRef<string | undefined>(undefined)
    const { isRunning, run } = useAct()
    useEffect(() => {
        const input = field.current
        if (input === null) return
        input.focus()
        // The name without its extension is selected, as a file manager does.
        const dot = input.value.lastIndexOf(".")
        input.setSelectionRange(0, dot > 0 ? dot : input.value.length)
    }, [])
    const finish = (commit: boolean): void => {
        if (done.current) return
        done.current = true
        const name = field.current?.value.trim() ?? ""
        if (!commit || name === "" || name === node.name) {
            onCancel(node.id)
            return
        }
        run(onRename(node.id, name), {
            onRefused: () => {
                done.current = false
                refusedName.current = name
            },
        })
    }
    return (
        <input
            ref={field}
            className="starci-core-file-tree-rename"
            aria-label={label}
            defaultValue={node.name}
            readOnly={isRunning}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
                event.stopPropagation()
                if (event.key === "Enter") {
                    event.preventDefault()
                    finish(true)
                } else if (event.key === "Escape") {
                    event.preventDefault()
                    finish(false)
                }
            }}
            // Leaving the field with the name that was just refused does not ask for it again.
            onBlur={(event) => { if (event.currentTarget.value.trim() !== refusedName.current) finish(true) }}
        />
    )
}

/**
 * Use when folders, notes and records are browsed and moved in a vault; not when they are rows to filter that open on another page: `Section kind="list"`.
 *
 * COMPOSITE - `FileTree` (0.64.43): the explorer of a vault: folders that open and close, notes and records, each a row with its glyph, its
 * name (cut with an ellipsis, the danger tone for a failed node), a muted hint, the more button (on hover, focus or the selected row) and,
 * for a folder, the caret at the END of the row, pointing down, up when open. A press opens a note or a record (`onOpen`) and opens or closes
 * a folder. A node drags onto a folder (`onMove`; never into itself); the menu (right click, a long press on a touch screen, the more button,
 * Shift F10 or the menu key) holds the app's commands for the node and, with `moveLabel`, the folders it can move to, the keyboard way to
 * move. A name is edited in place (`renamingId`): Enter or leaving the field keeps it, Escape cancels.
 *
 * A tree for assistive technology: one row in the tab order, the arrows move (Right opens a folder or enters it, Left closes it or goes to
 * its folder), Home and End jump, Enter opens. The expanded folders are controlled (`expandedIds`) or kept by the tree (`defaultExpandedIds`).
 */
export const FileTree = (props: FileTreeProps) => {
    const { nodes, label, selectedId, expandedIds, defaultExpandedIds, onExpandedChange, onOpen, onMove, menuFor, onMenuAction, renamingId, onRename, onRenameCancel, moveLabel, menuLabel = "More", renameLabel = "Name", empty } = props
    const isLoading = useIsLoading(props.isLoading)
    const ownsBusy = useRegionOwnsBusy()
    const [ownExpanded, setOwnExpanded] = useState<readonly string[]>(defaultExpandedIds ?? [])
    const expanded = expandedIds ?? ownExpanded
    const open = useMemo(() => new Set(expanded), [expanded])
    const setExpanded = (ids: readonly string[]): void => {
        if (expandedIds === undefined) setOwnExpanded(ids)
        onExpandedChange?.(ids)
    }
    const toggle = (id: string, to?: boolean): void => {
        const isOpen = open.has(id)
        const next = to ?? !isOpen
        if (next === isOpen) return
        setExpanded(next ? [...expanded, id] : expanded.filter((each) => each !== id))
    }
    const all = useMemo(() => walkAll(nodes), [nodes])
    const byId = useMemo(() => new Map(all.map((row) => [row.node.id, row] as const)), [all])
    const rows = useMemo(() => visibleRows(nodes, open), [nodes, open])
    const [focusId, setFocusId] = useState<string | null>(null)
    const [menuId, setMenuId] = useState<string | null>(null)
    const [dragId, setDragId] = useState<string | null>(null)
    const [dropId, setDropId] = useState<string | null>(null)
    const tree = useRef<HTMLDivElement>(null)
    const longPress = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
    const hoverOpen = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null)
    const tabStop = rows.some((row) => row.node.id === focusId) ? focusId : rows.some((row) => row.node.id === selectedId) ? (selectedId ?? null) : (rows[0]?.node.id ?? null)

    const focusRow = (id: string): void => {
        setFocusId(id)
        tree.current?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(id)}"]`)?.focus()
    }
    // When a rename ends, the focus goes back to its row, so the keyboard carries on where it was.
    const renamed = useRef(renamingId)
    useEffect(() => {
        const ended = renamed.current
        renamed.current = renamingId
        if (ended === undefined || ended === renamingId) return
        const row = tree.current?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(ended)}"]`)
        if (row !== null && row !== undefined && (document.activeElement === null || document.activeElement === document.body || tree.current?.contains(document.activeElement) === true)) {
            setFocusId(ended)
            row.focus()
        }
    }, [renamingId])
    const press = (node: FileTreeNode): void => {
        setFocusId(node.id)
        if (node.kind === "folder") toggle(node.id)
        else onOpen?.(node.id)
    }
    const canDrag = (node: FileTreeNode): boolean => onMove !== undefined && node.isDraggable !== false && renamingId !== node.id
    /** The folder a drop on `node` lands in: the folder itself, or the folder a note stands in. */
    const dropFolderOf = (node: FileTreeNode): FileTreeNode | null => {
        if (isDropFolder(node)) return node
        const parentId = byId.get(node.id)?.parentId ?? null
        const parent = parentId === null ? undefined : byId.get(parentId)?.node
        return parent !== undefined && isDropFolder(parent) ? parent : null
    }
    const canDrop = (moving: string, target: FileTreeNode): boolean => {
        const source = byId.get(moving)
        if (source === undefined) return false
        return !subtreeIds(source.node).has(target.id) && source.parentId !== target.id
    }
    const menuEntries = (node: FileTreeNode): DropdownMenuEntry[] => {
        const actions = (menuFor?.(node) ?? []).map((action): DropdownMenuEntry => ({ id: action.id, label: action.label, ...(action.tone === undefined ? {} : { tone: action.tone }) }))
        if (moveLabel === undefined || !canDrag(node)) return actions
        const targets = all.map((row) => row.node).filter((each) => isDropFolder(each) && canDrop(node.id, each))
        if (targets.length === 0) return actions
        return [...actions, { id: `${MOVE_PREFIX}menu`, label: moveLabel, submenu: targets.map((target) => ({ id: `${MOVE_PREFIX}${target.id}`, label: target.name })) }]
    }
    const hasMenu = (node: FileTreeNode): boolean => menuEntries(node).length > 0
    const onMenu = (node: FileTreeNode, id: string): void => {
        setMenuId(null)
        if (id.startsWith(MOVE_PREFIX)) {
            const target = id.slice(MOVE_PREFIX.length)
            if (target !== "menu") onMove?.(node.id, target)
            return
        }
        onMenuAction?.(node.id, id)
    }

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, row: Row, index: number): void => {
        const { node } = row
        const go = (to: Row | undefined): void => {
            if (to === undefined) return
            event.preventDefault()
            focusRow(to.node.id)
        }
        switch (event.key) {
            case "ArrowDown":
                go(rows[index + 1])
                break
            case "ArrowUp":
                go(rows[index - 1])
                break
            case "Home":
                go(rows[0])
                break
            case "End":
                go(rows[rows.length - 1])
                break
            case "ArrowRight":
                if (node.kind !== "folder") return
                event.preventDefault()
                if (!open.has(node.id)) toggle(node.id, true)
                else if (rows[index + 1]?.parentId === node.id) focusRow(rows[index + 1]?.node.id ?? node.id)
                break
            case "ArrowLeft":
                event.preventDefault()
                if (node.kind === "folder" && open.has(node.id)) toggle(node.id, false)
                else if (row.parentId !== null) focusRow(row.parentId)
                break
            case "Enter":
            case " ":
                event.preventDefault()
                press(node)
                break
            case "ContextMenu":
                event.preventDefault()
                if (hasMenu(node)) setMenuId(node.id)
                break
            case "F10":
                if (!event.shiftKey) return
                event.preventDefault()
                if (hasMenu(node)) setMenuId(node.id)
                break
            default:
        }
    }
    const cancelLongPress = (): void => {
        if (longPress.current !== null) clearTimeout(longPress.current.timer)
        longPress.current = null
    }
    const onPointerDown = (event: PointerEvent<HTMLDivElement>, node: FileTreeNode): void => {
        if (event.pointerType !== "touch" || !hasMenu(node)) return
        cancelLongPress()
        longPress.current = { x: event.clientX, y: event.clientY, timer: setTimeout(() => setMenuId(node.id), LONG_PRESS_MS) }
    }
    const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
        const at = longPress.current
        if (at !== null && Math.hypot(event.clientX - at.x, event.clientY - at.y) > 8) cancelLongPress()
    }
    const clearHoverOpen = (): void => {
        if (hoverOpen.current !== null) clearTimeout(hoverOpen.current.timer)
        hoverOpen.current = null
    }
    const onDragOver = (event: DragEvent<HTMLDivElement>, node: FileTreeNode): void => {
        if (dragId === null) return
        const folder = dropFolderOf(node)
        if (folder === null || !canDrop(dragId, folder)) {
            setDropId(null)
            return
        }
        event.preventDefault()
        event.dataTransfer.dropEffect = "move"
        setDropId(folder.id)
        // A closed folder held under the pointer opens, so a node reaches a folder deeper down.
        if (node.kind === "folder" && !open.has(node.id) && hoverOpen.current?.id !== node.id) {
            clearHoverOpen()
            hoverOpen.current = { id: node.id, timer: setTimeout(() => toggle(node.id, true), OPEN_ON_HOVER_MS) }
        }
    }
    const endDrag = (): void => {
        clearHoverOpen()
        setDragId(null)
        setDropId(null)
    }

    if (isLoading) {
        return (
            <div className="starci-core-file-tree" data-tier="composite" data-component="FileTree" data-loading="true" aria-label={label} {...(ownsBusy ? {} : { "aria-busy": true })}>
                {[0, 1, 1, 0, 1, 0].map((depth, index) => (
                    <div key={index} className="starci-core-file-tree-row" data-grammar-skeleton="true" style={{ "--starci-file-tree-depth": depth } as Record<string, number>}>
                        <Skeleton shape="text" />
                    </div>
                ))}
            </div>
        )
    }
    if (nodes.length === 0) return <div className="starci-core-file-tree" data-tier="composite" data-component="FileTree" data-empty="true">{empty}</div>

    return (
        <div ref={tree} className="starci-core-file-tree" role="tree" aria-label={label} data-tier="composite" data-component="FileTree" data-dragging={dragId === null ? "false" : "true"}>
            {rows.map((row, index) => {
                const { node, depth } = row
                const isFolder = node.kind === "folder"
                const isOpen = isFolder && open.has(node.id)
                const isRenaming = renamingId === node.id && onRename !== undefined
                const entries = menuEntries(node)
                return (
                    <div
                        key={node.id}
                        role="treeitem"
                        className="starci-core-file-tree-row starci-core-nav-item"
                        data-grammar-row-more-host="true"
                        data-node-id={node.id}
                        data-kind={node.kind}
                        data-selected={node.id === selectedId ? "true" : "false"}
                        data-menu-open={menuId === node.id ? "true" : "false"}
                        data-drop={dropId === node.id ? "true" : "false"}
                        data-dragged={dragId === node.id ? "true" : "false"}
                        {...(node.tone === undefined ? {} : { "data-tone": node.tone })}
                        style={{ "--starci-file-tree-depth": depth } as Record<string, number>}
                        aria-level={depth + 1}
                        aria-selected={node.id === selectedId}
                        {...(isFolder ? { "aria-expanded": isOpen } : {})}
                        tabIndex={node.id === tabStop ? 0 : -1}
                        draggable={canDrag(node)}
                        onFocus={(event) => {
                            if (event.target === event.currentTarget) setFocusId(node.id)
                        }}
                        onClick={() => {
                            if (!isRenaming) press(node)
                        }}
                        onKeyDown={(event) => {
                            if (event.target === event.currentTarget) onKeyDown(event, row, index)
                        }}
                        onContextMenu={(event) => {
                            if (!hasMenu(node)) return
                            event.preventDefault()
                            setFocusId(node.id)
                            setMenuId(node.id)
                        }}
                        onPointerDown={(event) => onPointerDown(event, node)}
                        onPointerMove={onPointerMove}
                        onPointerUp={cancelLongPress}
                        onPointerCancel={cancelLongPress}
                        onDragStart={(event) => {
                            event.dataTransfer.setData(DRAG_TYPE, node.id)
                            event.dataTransfer.setData("text/plain", node.name)
                            event.dataTransfer.effectAllowed = "move"
                            setDragId(node.id)
                        }}
                        onDragOver={(event) => onDragOver(event, node)}
                        onDragLeave={(event) => {
                            const to = event.relatedTarget as Node | null
                            if (event.currentTarget.contains(to)) return
                            clearHoverOpen()
                            // Off the rows (the tree's empty foot, outside the tree, out of the window): no folder takes the drop, so none stays marked.
                            const onRow = to instanceof Element && to.closest("[role=treeitem]") !== null && tree.current?.contains(to) === true
                            if (!onRow) setDropId(null)
                        }}
                        onDrop={(event) => {
                            event.preventDefault()
                            const moving = dragId ?? event.dataTransfer.getData(DRAG_TYPE)
                            const folder = dropFolderOf(node)
                            endDrag()
                            if (moving !== "" && folder !== null && canDrop(moving, folder)) onMove?.(moving, folder.id)
                        }}
                        onDragEnd={endDrag}
                    >
                        <span className="starci-core-file-tree-glyph" aria-hidden="true">
                            {node.icon ?? <Icon source={KIND_GLYPH[node.kind]} usage="control" />}
                        </span>
                        {isRenaming ? (
                            <RenameField node={node} label={renameLabel} onRename={onRename} onCancel={(id) => onRenameCancel?.(id)} />
                        ) : (
                            <span className="starci-core-file-tree-name">{node.name}</span>
                        )}
                        {node.hint === undefined || isRenaming ? null : <span className="starci-core-file-tree-hint">{node.hint}</span>}
                        {entries.length === 0 ? null : (
                            <span className="starci-core-file-tree-more" onClick={(event) => event.stopPropagation()}>
                                <DropdownMenu
                                    trigger={<RowMore label={`${menuLabel}: ${node.name}`} />}
                                    entries={entries}
                                    placement="bottom end"
                                    isOpen={menuId === node.id}
                                    onOpenChange={(isMenuOpen) => setMenuId(isMenuOpen ? node.id : null)}
                                    onAction={(id) => onMenu(node, id)}
                                />
                            </span>
                        )}
                        {isFolder ? (
                            <span className="starci-core-file-tree-caret" data-open={isOpen ? "true" : "false"} aria-hidden="true">
                                <Icon source={HeroChevronDown} usage="text" />
                            </span>
                        ) : null}
                    </div>
                )
            })}
        </div>
    )
}

