"use client"

import { createContext, useContext } from "react"

/**
 * Host context for a `Badge kind="count"` whose surface needs host-specific treatment without look props:
 * - `"overlay"`: overlaps an icon (`IconButton`, `TopBar`, `Ribbon`, `BottomNav`, collapsed `Sidebar`) — gets opaque surface backing and ring shadow so the glyph never shows through.
 * - `"board"`: sits on a tinted `Board` column header (`--surface` plate and `--muted` ink).
 * - `"avatar-overflow"`: fills the circular "+N" cell of an `AvatarGroup` (neutral muted pair, full cell geometry).
 */
export type CountBadgeHost = "overlay" | "board" | "avatar-overflow"

/** Internal to Grammar tiers; not exported from public package entries. */
export const OverlayCountContext = createContext<CountBadgeHost | null>(null)

/** Reads the enclosing count-badge host context, or `null` for an inline count badge. */
export const useOverlayCountHost = (): CountBadgeHost | null => useContext(OverlayCountContext)
