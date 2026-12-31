"use client"

import { createContext, useContext, type ReactNode } from "react"

/** The message bubble around: its side, whether its face is a card or a loading one, and whether the content stands in its body. */
export type BubbleStanding = { readonly side: "incoming" | "outgoing"; readonly isCard: boolean; readonly isSkeleton: boolean; readonly inBody: boolean }

/** A named place of a parent that the content stands straight in. */
export type StandingSlot = "dropzone-actions" | "dropzone-name" | "row-action-skeleton" | "empty-mark" | "all-clear-mark" | "error-mark"

/**
 * Where a part stands: the facts a parent publishes and a child reads to stamp its own `data-grammar-*` attribute, so every look stays in the child's own section.
 * A fact set here holds for the whole subtree; an overlay starts again from nothing (`StandingReset`), as its portal leaves the DOM around its trigger.
 */
export type Standing = {
    /** Inside a card, dialog, drawer or popover: a white host, so a card here is the second one on white. */
    readonly isOnHost?: boolean
    /** Inside a dialog, drawer or popover. */
    readonly isInOverlay?: boolean
    /** Inside something that draws on the white surface (a card, a list section, a table, a Board card, a dialog): a seam ring is the surface's colour. */
    readonly isRaised?: boolean
    /** On a grey fill (a soft bubble, a second card, an inset), where a quiet control of the same grey loses its shape. */
    readonly isOnFill?: boolean
    /** Inside an inset of a bubble body, which has its own ground again: `isOnFill` does not count. */
    readonly isFillRefused?: boolean
    readonly isInPane?: boolean
    /** Straight on a pane that is painted white (the main pane, a split pane's primary region, a vault's centre): a host as a card is, so a card there is the second one on white. */
    readonly isOnWhitePane?: boolean
    /** Leading a row of a list or a list box: a logo given no size draws its smallest mark there (`Avatar`). */
    readonly isRowLead?: boolean
    readonly isInVaultPane?: boolean
    readonly bubble?: BubbleStanding | undefined
    /** A row of a list section: the section's layout. */
    readonly list?: { readonly layout: string } | undefined
    /** A place of a navigation (a tab, a sidebar item, a bottom bar place) and whether it is the current one. */
    readonly nav?: { readonly kind: "tab" | "sidebar" | "bottom-nav"; readonly isCurrent?: boolean } | undefined
    /** The step whose marker this is. */
    readonly step?: { readonly state: string; readonly mark: string } | undefined
    readonly slot?: StandingSlot | undefined
}

const NOWHERE: Standing = {}

const StandingContext = createContext<Standing>(NOWHERE)

export const useStanding = (): Standing => useContext(StandingContext)

/** The attributes an icon tile stamps for where it stands: the step it marks and the notice it heads. Both of its faces (identity and status) stamp the same ones. */
export const tileStanding = ({ step, slot }: Standing, markerHost: string | false): Readonly<Record<string, string>> => ({
    ...(markerHost !== "stepper" || step === undefined ? {} : { "data-grammar-host-step-state": step.state, "data-grammar-host-step-mark": step.mark }),
    ...(slot === "empty-mark" || slot === "all-clear-mark" || slot === "error-mark" ? { "data-grammar-slot": slot } : {}),
})

/** Adds `facts` to what stands around. A key given as `undefined` clears that fact for the subtree. */
export const Stand = ({ children, ...facts }: Standing & { readonly children: ReactNode }) => {
    const around = useContext(StandingContext)
    return <StandingContext.Provider value={{ ...around, ...facts }}>{children}</StandingContext.Provider>
}

/** A portal leaves everything around its trigger: the content starts again, standing in `facts` alone. */
export const StandingReset = ({ children, ...facts }: Standing & { readonly children: ReactNode }) => {
    return <StandingContext.Provider value={facts}>{children}</StandingContext.Provider>
}
