// The compact-width and global chrome of an app shell added to the Common contract (0.46.0): the bottom bar of places and the command palette;
// and the header of a public marketing site (0.64.65), with its mega menus and its phone sheet.
// A renderer lives in the folder of its tier under src/core.
import { BottomNav } from "../core/frame/BottomNav/index.js"
import { CommandPalette } from "../core/frame/CommandPalette/index.js"
import { DocsFrame } from "../core/frame/DocsFrame/index.js"
import { SiteHeader } from "../core/frame/SiteHeader/index.js"

export { BottomNav, type BottomNavProps } from "../core/frame/BottomNav/index.js"
export { BOTTOM_NAV_MAX_PLACES, type BottomNavItem, type BottomNavMore } from "../core/frame/BottomNav/data.js"
export { CommandPalette, useCommandPaletteShortcut, type CommandPaletteListProps, type CommandPaletteProps, type CommandPaletteSearchProps } from "../core/frame/CommandPalette/index.js"
export { commandPaletteMatches } from "../core/frame/CommandPalette/matches.js"
export { DocsFrame, type DocsFrameProps } from "../core/frame/DocsFrame/index.js"
export type { CommandPaletteEntry, CommandPaletteGroup, CommandPaletteItem } from "../core/frame/CommandPalette/data.js"
export { SiteHeader, type SiteHeaderAction, type SiteHeaderBreakpoint, type SiteHeaderEntry, type SiteHeaderLinkEntry, type SiteHeaderMenu, type SiteHeaderMenuColumn, type SiteHeaderMenuEntry, type SiteHeaderMenuFeature, type SiteHeaderMenuItem, type SiteHeaderProps } from "../core/frame/SiteHeader/index.js"
export type { NavigationBadgeTone } from "../core/navigationBadgeTone.js"

/** Every shell-chrome renderer, spread into `COMMON_GRAMMAR_COMPONENTS`. */
export const COMMON_SHELL_COMPONENTS = Object.freeze({ BottomNav, CommandPalette, DocsFrame, SiteHeader } as const)
