// The vault parts added to the Common contract (0.64.43): the shell and panes of a page that works like a notes vault (a knowledge base of
// linked notes). A renderer lives in the folder of its tier under src/core; the graph view is a core ext (core/ext/graph), never
// exported here, and the note editor is the app's own component (Grammar holds no rich text editor, 0.64.55).
import { FileTree } from "../core/composite/FileTree/index.js"
import { NoteTabs } from "../core/composite/NoteTabs/index.js"
import { Ribbon } from "../core/composite/Ribbon/index.js"
import { SidePanel } from "../core/composite/SidePanel/index.js"
import { StatusBar } from "../core/composite/StatusBar/index.js"
import { VaultFrame } from "../core/frame/VaultFrame/index.js"

export { FileTree, type FileTreeMenuAction, type FileTreeNode, type FileTreeNodeKind, type FileTreeProps } from "../core/composite/FileTree/index.js"
export { NoteTabs, type NoteTab, type NoteTabsProps } from "../core/composite/NoteTabs/index.js"
export { Ribbon, type RibbonItem, type RibbonProps } from "../core/composite/Ribbon/index.js"
export { SidePanel, type SidePanelProps, type SidePanelTab } from "../core/composite/SidePanel/index.js"
export { StatusBar, type StatusBarItem, type StatusBarProps } from "../core/composite/StatusBar/index.js"
export { VaultFrame, type VaultFrameProps, type VaultSide } from "../core/frame/VaultFrame/index.js"
export { foldAccents, fuzzyFilter, fuzzyScore } from "../core/fuzzy.js"
export { useHotkey, type HotkeyCombo, type HotkeyOptions } from "../core/useHotkey.js"
export { matchesHotkey, parseHotkey } from "../core/hotkey.js"

/** Every vault renderer, spread into `COMMON_GRAMMAR_COMPONENTS`. */
export const COMMON_VAULT_COMPONENTS = Object.freeze({ FileTree, NoteTabs, Ribbon, SidePanel, StatusBar, VaultFrame } as const)
