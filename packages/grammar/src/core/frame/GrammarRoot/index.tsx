"use client"

import type { AriaAttributes, AriaRole, ReactNode } from "react"
import { RouterProvider } from "react-aria-components"
import { CollectionItemFamilyProvider } from "../../collectionItem.js"

export type GrammarRootProps = AriaAttributes & {
    readonly children?: ReactNode
    readonly id?: string
    readonly role?: AriaRole
    readonly lang?: string
    readonly dir?: "ltr" | "rtl" | "auto"
    readonly "data-testid"?: string
    /** Visual families install their scoped material contract on this neutral root. */
    readonly "data-grammar-family"?: string
    /**
     * Client-side navigation. Pass the router's `navigate` (with `useHref`) once here and every Grammar `Link`,
     * `Button href`, `Breadcrumbs` item and `ListBox`/`Menu` item `href` navigates inside the app without a reload.
     */
    readonly navigate?: (path: string) => void
    /** Maps a router path to the href a link renders, e.g. react-router's `useHref`. Defaults to the identity. */
    readonly useHref?: (href: string) => string
}

/**
 * Use when an app mounts the Grammar, once, round everything; not per page.
 *
 * Neutral Common boundary. Select a visual family with its `scopeProps`. It declares no theme token: an app's HeroUI tokens, on `:root`,
 * `.light` and `.dark`, reach every part, and a family's defaults are its optional `theme.css`.
 */
export const GrammarRoot = ({ navigate, useHref, ...props }: GrammarRootProps) => {
    const root = (
    <CollectionItemFamilyProvider family={props["data-grammar-family"]}>
    <div
        {...props}
        className={"grammar-common-root"}
        data-grammar="common"
        data-component="GrammarRoot"
        data-tier="frame"
    />
    </CollectionItemFamilyProvider>
    )
    return navigate === undefined ? root : <RouterProvider navigate={navigate} {...(useHref === undefined ? {} : { useHref })}>{root}</RouterProvider>
}
