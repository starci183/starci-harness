"use client"

import type { ReactNode } from "react"
import { PaneDrawerOpener } from "./PaneDrawerOpener.js"
import { HeaderMetaHost } from "../../headerMetaContext.js"
import { DropdownMenu } from "../../branch/DropdownMenu/index.js"
import { Button } from "../../leaf/Button/index.js"
import type { IconSource } from "../../leaf/Icon/index.js"
import { Heading } from "../../leaf/Heading/index.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { Text } from "../../leaf/Text/index.js"
import { useIsLoading } from "../../regionScope.js"
import { GroundScope } from "../../groundContext.js"
import { PaneHostContext } from "../../paneContext.js"
import type { NoChildren } from "../../tier.js"
import { HeroArrowLeft } from "../../leaf/Icon/heroicons.js"

/** One secondary command of a head: a text command, drawn as a `border` Button in a wide head and as a row of the "..." menu in a narrow one. */
export type PaneHeaderSecondary = {
    readonly id: string
    readonly label: string
    readonly onPress: () => void
    /** `danger` is a command that destroys something: it stands behind the "..." at every width, never as a Button beside the title. */
    readonly tone?: "danger"
    readonly isDisabled?: boolean
}

/** The way back of a head: to an address, or by a change of the page's state. */
export type PaneHeaderBack = {
    readonly label: string
    readonly placement?: "narrow" | "always"
} & ({ readonly href: string; readonly onPress?: never } | { readonly onPress: () => void; readonly href?: never })

export type PaneHeaderProps = NoChildren & {
    /** The pane's name: the subject it shows (a list's name, the opened item's name). Text, one line, truncated. */
    readonly title: string
    /** `1` when this pane holds the page's subject (the opened item), `2` for a list or a side panel. Default `2`. Core draws a name of level 1 at the size of a page's name in every pane. */
    readonly headingLevel?: 1 | 2
    /** The one muted supporting line under the title (a channel and a time, a count). */
    readonly description?: string
    /** Short summary facts about the pane's subject (e.g. a `DescriptionList`, rendered inline via `HeaderMetaContext`). */
    readonly meta?: ReactNode
    /** The identity mark left of the title: an `Avatar`, an `IconTile`, or for a group room an `AvatarGroup layout="grid"` (the Zalo-style cluster, the size of an Avatar). */
    readonly mark?: ReactNode
    /** Settled facts beside the title: one `Badge` or `StatusDot`, which takes the next line in a narrow head; or the one `IconButton` that changes what the title names, which stays beside it. */
    readonly status?: ReactNode
    /**
     * The pane's commands at the trailing end, never shrunk: icon buttons and at most one `Button` (the primary one). Further text commands are `secondary`,
     * never a second `Button` here. Where the head is narrower than 36rem (its own width) and `actions` holds that `Button`, it stays beside a title that fits whole (a head of words and that `Button` alone), else drops to a line of its own
     * under the title row, start-aligned, so the title and the description keep the whole row; icon buttons stay on the title row.
     */
    readonly actions?: ReactNode
    /**
     * The secondary text commands, before `actions`. A head is one primary action; the rest never queue up as Buttons that overflow a phone.
     * Where the head is wide each is a `border` Button, and the `danger` ones wait behind a "..." icon button after them; where the head is narrower than 36rem (its own
     * width, so a side pane on a desktop folds too) all fold into ONE "..." whose menu lists them in the same order. `label` names that icon button ("More actions").
     */
    readonly secondary?: { readonly label: string; readonly items: ReadonlyArray<PaneHeaderSecondary> }
    /**
     * The way back to the list, for a pane the phone shows alone. Drawn only where the pane grid shows one pane at a time
     * (below 48rem); a wider grid shows the list beside it, so the control is absent there. When the list has an address give `href`: the
     * arrow is then a link, opened by the app's router, and in a new tab on a middle click. `onPress` is for a list that is only state of the page.
     */
    readonly back?: PaneHeaderBack
    /**
     * Opens the drawer of a pane of the same PaneGrid (`<Pane area="rail" collapse="drawer" trigger="head" ...>`): an icon button at the
     * trailing end, shown only where that pane's area is not arranged (below its collapse width). The grid owns the open state, so a
     * server page needs none. `icon` is the button's glyph, `label` its accessible name.
     */
    readonly drawerOpener?: { readonly pane: string; readonly icon: IconSource; readonly label: string }
    /**
     * Closes the pane: the round close button (the Grammar's own glyph, so an app with no icon registry can use it) at the trailing end,
     * after `actions`, for a side pane that opens beside the page and goes away.
     */
    readonly close?: { readonly label: string; readonly onPress: () => void }
    /** The subject is unresolved: `title`, `description`, `mark`, `status` and `actions` lay out unseen under a shimmer. */
    readonly isLoading?: boolean
}

/**
 * Use when a pane or a side panel needs its head; not when a part of a scrolling page is headed: `Section`.
 *
 * The head band of one pane: the back control of a phone, the identity mark, the title with its status and one supporting
 * line, and the pane's commands, in one row as tall as a touch target so that heads side by side across a PaneGrid row
 * share one height. It is the content of a `PaneSection align="center"`; it takes no padding of its own (the section
 * applies the pane inset) and draws no surface or rule (the grid draws the dividers).
 */
export const PaneHeader = ({ title, headingLevel = 2, description, meta, mark, status, actions, secondary, back, drawerOpener, close, isLoading: ownLoading }: PaneHeaderProps) => {
    const isLoading = useIsLoading(ownLoading)
    const secondaryItems = secondary?.items ?? []
    const quietItems = secondaryItems.filter((item) => item.tone !== "danger")
    const heldItems = secondaryItems.filter((item) => item.tone === "danger")
    const menuOf = (label: string, items: ReadonlyArray<PaneHeaderSecondary>) => (
        <DropdownMenu
            placement="bottom end"
            trigger={<IconButton variant="border" glyph="more" label={label} />}
            entries={items.map((item) => ({
                id: item.id,
                label: item.label,
                onAction: item.onPress,
                ...(item.tone === undefined ? {} : { tone: item.tone }),
                ...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled }),
            }))}
        />
    )
    const secondaryControls = secondary === undefined || secondaryItems.length === 0 ? null
        // Only commands that destroy: the "..." alone, at every width.
        : quietItems.length === 0 ? <span className="starci-core-pane-header-secondary">{menuOf(secondary.label, heldItems)}</span>
        : (
            <>
                <span className="starci-core-pane-header-secondary" data-grammar-pane-header-secondary="buttons">
                    {quietItems.map((item) => (
                        <Button key={item.id} variant="border" onPress={item.onPress} {...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled })}>
                            {item.label}
                        </Button>
                    ))}
                    {heldItems.length === 0 ? null : menuOf(secondary.label, heldItems)}
                </span>
                <span className="starci-core-pane-header-secondary" data-grammar-pane-header-secondary="menu">{menuOf(secondary.label, secondaryItems)}</span>
            </>
        )
    const openerButton = drawerOpener === undefined ? null : <PaneDrawerOpener pane={drawerOpener.pane} icon={drawerOpener.icon} label={drawerOpener.label} />
    return (
        <div
            data-tier="composite"
            data-component="PaneHeader"
            className="starci-core-pane-header"
            data-grammar-heading-level={headingLevel}
            {...(isLoading ? { "data-loading": "true", "aria-busy": true } : {})}
        >
            <div className="starci-core-pane-header-lead">
                {back === undefined ? null : (
                    <span className="starci-core-pane-header-back" data-grammar-back-placement={back.placement ?? "narrow"}>
                        <GroundScope value={{ kind: "band" }}>
                            <IconButton variant="border" source={HeroArrowLeft} label={back.label} {...(back.href === undefined ? { onPress: back.onPress } : { href: back.href })} />
                        </GroundScope>
                    </span>
                )}
                {mark === undefined ? null : <span className="starci-core-pane-header-mark" aria-hidden={isLoading || undefined}>{isLoading ? <SkeletonPlaceholder shape="block">{mark}</SkeletonPlaceholder> : mark}</span>}
                <div className="starci-core-pane-header-copy">
                    <div className="starci-core-pane-header-title-line">
                        <div className="starci-core-pane-header-title">
                            <PaneHostContext.Provider value="pane-header">
                                <Heading level={headingLevel} isLoading={isLoading}>{title}</Heading>
                            </PaneHostContext.Provider>
                        </div>
                        {status === undefined ? null : <span className="starci-core-pane-header-status" aria-hidden={isLoading || undefined}>{isLoading ? <SkeletonPlaceholder>{status}</SkeletonPlaceholder> : status}</span>}
                    </div>
                    {description === undefined ? null : (
                        <PaneHostContext.Provider value="pane-header">
                            <Text role="caption" isLoading={isLoading}>{description}</Text>
                        </PaneHostContext.Provider>
                    )}
                    {meta === undefined ? null : <div className="starci-core-pane-header-meta" aria-hidden={isLoading || undefined}><HeaderMetaHost>{isLoading ? <SkeletonPlaceholder>{meta}</SkeletonPlaceholder> : meta}</HeaderMetaHost></div>}
                </div>
            </div>
            {/* A head is a band: its icon buttons are bare, the way back too. */}
            {actions === undefined && secondaryControls === null && openerButton === null && close === undefined ? null : (
                <GroundScope value={{ kind: "band" }}>
                    <span className="starci-core-pane-header-actions" aria-hidden={isLoading || undefined}>
                        {secondaryControls === null ? null : isLoading ? <SkeletonPlaceholder shape="block">{secondaryControls}</SkeletonPlaceholder> : secondaryControls}
                        {actions === undefined ? null : (
                            <span className="starci-core-pane-header-primary">{isLoading ? <SkeletonPlaceholder shape="block">{actions}</SkeletonPlaceholder> : actions}</span>
                        )}
                        {isLoading ? null : openerButton}
                        {close === undefined || isLoading ? null : <IconButton variant="border" label={close.label} onPress={close.onPress} />}
                    </span>
                </GroundScope>
            )}
        </div>
    )
}
