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
import { PaneHostContext } from "../../paneContext.js"
import type { NoChildren } from "../../tier.js"
import { TablerArrowLeft } from "../../leaf/Icon/tabler.js"

/** One secondary command of a head (0.64.66): a text command, drawn as a `border` Button in a wide head and as a row of the "..." menu in a narrow one. */
export type PaneHeaderSecondary = {
    readonly id: string
    readonly label: string
    readonly onPress: () => void
    /** `danger` draws the Button in the danger look and its menu row as a destructive one. */
    readonly tone?: "danger"
    readonly isDisabled?: boolean
}

export type PaneHeaderProps = NoChildren & {
    /** The pane's name: the subject it shows (a list's name, the opened item's name). Text, one line, truncated. */
    readonly title: string
    /** `1` when this pane holds the page's subject (the opened item), `2` for a list or a side panel. Default `2`. */
    readonly headingLevel?: 1 | 2
    /** The one muted supporting line under the title (a channel and a time, a count). */
    readonly description?: string
    /** Short summary facts about the pane's subject (e.g. a `DescriptionList`, rendered inline via `HeaderMetaContext`). */
    readonly meta?: ReactNode
    /** The identity mark left of the title: an `Avatar`, an `IconTile`, or for a group room an `AvatarGroup layout="grid"` (the Zalo-style cluster, the size of an Avatar). */
    readonly mark?: ReactNode
    /** Settled facts beside the title: one `Badge` or `StatusDot`. */
    readonly status?: ReactNode
    /**
     * The pane's commands at the trailing end, never shrunk: icon buttons and at most one `Button` (the primary one). Further text commands are `secondary`,
     * never a second `Button` here. Where the head is narrower than 36rem (its own width) and `actions` holds that `Button`, it stays beside a title that fits whole (a head of words and that `Button` alone), else drops to a line of its own
     * under the title row, start-aligned (0.64.70), so the title and the description keep the whole row; icon buttons stay on the title row.
     */
    readonly actions?: ReactNode
    /**
     * The secondary text commands (0.64.66), before `actions`. A head is one primary action; the rest never queue up as Buttons that overflow a phone.
     * Where the head is wide each is a `border` Button; where the head is narrower than 36rem (its own width, so a side pane on a desktop folds too) they
     * fold into ONE "..." icon button whose menu lists them in the same order. `label` names that icon button ("More actions").
     */
    readonly secondary?: { readonly label: string; readonly items: ReadonlyArray<PaneHeaderSecondary> }
    /**
     * The way back to the list, for a pane the phone shows alone. Drawn only where the pane grid shows one pane at a time
     * (below 48rem); a wider grid shows the list beside it, so the control is absent there.
     */
    readonly back?: { readonly label: string; readonly onPress: () => void; readonly placement?: "narrow" | "always" }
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
    /** The subject is unresolved (STATE-8): `title`, `description`, `mark`, `status` and `actions` lay out unseen under a shimmer. */
    readonly isLoading?: boolean
}

/**
 * The head band of one pane: the back control of a phone, the identity mark, the title with its status and one supporting
 * line, and the pane's commands, in one row as tall as a touch target so that heads side by side across a PaneGrid row
 * share one height. It is the content of a `PaneSection align="center"`; it takes no padding of its own (the section
 * applies the pane inset) and draws no surface or rule (the grid draws the dividers).
 */
export const PaneHeader = ({ title, headingLevel = 2, description, meta, mark, status, actions, secondary, back, drawerOpener, close, isLoading: ownLoading }: PaneHeaderProps) => {
    const isLoading = useIsLoading(ownLoading)
    const secondaryItems = secondary?.items ?? []
    const secondaryControls = secondary === undefined || secondaryItems.length === 0 ? null : (
        <>
            <span className="starci-core-pane-header-secondary" data-grammar-pane-header-secondary="buttons">
                {secondaryItems.map((item) => (
                    <Button key={item.id} variant={item.tone === "danger" ? "danger" : "border"} onPress={item.onPress} {...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled })}>
                        {item.label}
                    </Button>
                ))}
            </span>
            <span className="starci-core-pane-header-secondary" data-grammar-pane-header-secondary="menu">
                <DropdownMenu
                    placement="bottom end"
                    trigger={<IconButton variant="border" glyph="more" label={secondary.label} />}
                    entries={secondaryItems.map((item) => ({
                        id: item.id,
                        label: item.label,
                        onAction: item.onPress,
                        ...(item.tone === undefined ? {} : { tone: item.tone }),
                        ...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled }),
                    }))}
                />
            </span>
        </>
    )
    const openerButton = drawerOpener === undefined ? null : <PaneDrawerOpener pane={drawerOpener.pane} icon={drawerOpener.icon} label={drawerOpener.label} />
    return (
        <div
            data-tier="composite"
            data-component="PaneHeader"
            data-contract="GAP-3"
            className="starci-core-pane-header"
            {...(isLoading ? { "data-loading": "true", "aria-busy": true } : {})}
        >
            {back === undefined ? null : (
                <span className="starci-core-pane-header-back" data-grammar-back-placement={back.placement ?? "narrow"}>
                    <IconButton variant="border" source={TablerArrowLeft} label={back.label} onPress={back.onPress} />
                </span>
            )}
            {mark === undefined ? null : <span className="starci-core-pane-header-mark" aria-hidden={isLoading || undefined}>{isLoading ? <SkeletonPlaceholder shape="block">{mark}</SkeletonPlaceholder> : mark}</span>}
            <div className="starci-core-pane-header-copy" data-contract="GAP-1">
                <div className="starci-core-pane-header-title-line" data-contract="GAP-2">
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
                {meta === undefined ? null : <div className="starci-core-pane-header-meta" data-contract="FONT-1 TONE-2" aria-hidden={isLoading || undefined}><HeaderMetaHost>{isLoading ? <SkeletonPlaceholder>{meta}</SkeletonPlaceholder> : meta}</HeaderMetaHost></div>}
            </div>
            {actions === undefined && secondaryControls === null && openerButton === null && close === undefined ? null : (
                <span className="starci-core-pane-header-actions" data-contract="GAP-2" aria-hidden={isLoading || undefined}>
                    {secondaryControls === null ? null : isLoading ? <SkeletonPlaceholder shape="block">{secondaryControls}</SkeletonPlaceholder> : secondaryControls}
                    {actions === undefined ? null : (
                        <span className="starci-core-pane-header-primary">{isLoading ? <SkeletonPlaceholder shape="block">{actions}</SkeletonPlaceholder> : actions}</span>
                    )}
                    {isLoading ? null : openerButton}
                    {close === undefined || isLoading ? null : <IconButton variant="border" label={close.label} onPress={close.onPress} />}
                </span>
            )}
        </div>
    )
}
