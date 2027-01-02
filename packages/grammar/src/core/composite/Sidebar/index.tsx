"use client"

import { Button as HeroButton, Description as HeroDescription, Header, Label as HeroLabel, ListBox, Separator } from "@heroui/react"
import { useContext, useId, useRef, useState, type ReactNode } from "react"
import { OverlayTriggerStateContext } from "react-aria-components/Dialog"
import { useCollectionItemPresentation, type ItemDescriptionLines } from "../../collectionItem.js"
import { DropdownMenu, type DropdownMenuEntry } from "../../branch/DropdownMenu/index.js"
import { AnchoredTooltip } from "../../branch/Tooltip/index.js"
import { SurfaceNesting } from "../../surfaceContext.js"
import { Badge } from "../../leaf/Badge/index.js"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { OverlayCountContext } from "../../overlayCountContext.js"
import { IconButton, iconButtonBadgeText } from "../../leaf/IconButton/index.js"
import {
    sidebarClassName,
    sidebarFooterClassName,
    sidebarHeaderClassName,
    sidebarItemClassName,
    sidebarItemLabelClassName,
    sidebarItemTrailingClassName,
    sidebarListClassName,
    sidebarMoreClassName,
    sidebarSectionClassName,
    sidebarSectionLabelClassName,
    sidebarToggleClassName,
} from "./classNames.js"
import type { NavigationBadgeTone } from "../../navigationBadgeTone.js"
import type { NoChildren } from "../../tier.js"
import { Stand } from "../../standingContext.js"

export type SidebarItem = {
    readonly id: string
    readonly label: string
    readonly description?: ReactNode
    /** Visible description lines in the expanded sidebar (default one). */
    readonly descriptionLines?: ItemDescriptionLines
    readonly source?: IconSource
    /**
     * Trailing content, such as a `StatusDot`. The item's accessible name is its label, so the trailing content is
     * referenced as its description (`aria-describedby`): a status beside the label is announced with it.
     */
    readonly trailing?: ReactNode
    /** Unread or pending count, visible in both the expanded sidebar and the icon rail. */
    readonly badge?: number | string
    /** Count announcement, e.g. "3 unread conversations". */
    readonly badgeLabel?: string
    readonly badgeMax?: number
    /**
     * The tone of the count: `neutral` (default) for a count that is only information; `danger`, `warning`, `accent` or `success` for work waiting for the
     * person or an outcome. The words of the count stay in `badgeLabel`; the tone is never the only signal.
     */
    readonly badgeTone?: NavigationBadgeTone
    /** A destination: the item is a real anchor that opens `href` through the app root's router; `onAction` runs alongside. Without it the item is a command. */
    readonly href?: string
    readonly isDisabled?: boolean
}

export type SidebarGroup = {
    readonly id: string
    readonly label?: string
    /** Settings-type groups stay at the end, preserving their authored order. */
    readonly placement?: "start" | "end"
    readonly items: ReadonlyArray<SidebarItem>
}

/**
 * The rest of the destinations behind ONE item: after the groups the rail draws a separator and this item, whose press opens a menu of
 * the destinations in their groups. The item carries the SUM of the counts inside it; while the current page is one of them, the item is drawn
 * current, its label becomes that page's name and its count becomes that page's own (none when it has none): a count belongs to the entry it
 * counts, and the menu says the others. Collapsed, it is the glyph alone with the same count.
 */
export type SidebarMore = {
    readonly label: string
    readonly source: IconSource
    /** The destinations, grouped (the group label is the menu's section heading). Their ids are the sidebar's ids: `selectedKey` and `onAction` speak them. */
    readonly groups: ReadonlyArray<SidebarGroup>
    /** The words of the sum ("5 waiting"); default is the count itself. While the item wears a page's name, that page's own `badgeLabel` speaks. */
    readonly badgeLabel?: string
}

export type SidebarProps = NoChildren & {
    readonly label: string
    readonly groups: ReadonlyArray<SidebarGroup>
    /** The destinations behind the "more" item; absent, the rail has none. */
    readonly more?: SidebarMore
    readonly selectedKey?: string
    readonly presentation?: "rail" | "drawer"
    readonly isCollapsed?: boolean
    /**
     * The collapse control is always Grammar's icon button at the top of the rail, expanded and collapsed. `collapseLabel` and `expandLabel` are its names, `toggleSource` its glyph; the
     * button stands once the app passes all three and `onCollapsedChange`.
     */
    readonly collapseLabel?: string
    readonly expandLabel?: string
    readonly toggleSource?: IconSource
    readonly header?: ReactNode
    readonly footer?: ReactNode
    readonly onAction?: (id: string) => void
    readonly onCollapsedChange?: (collapsed: boolean) => void
}

/** Namespacing section keys lets a group and its destination share an app-owned id. */
const sectionKey = (id: string) => `sidebar-section:${id}`

type SidebarTooltipItem = { readonly target: Element; readonly id: string; readonly label: string }

/**
 * Use when a signed-in app's places fall in groups or are too many for one line, as the `navigation` of `WorkspaceShell`; not on a public site: `TopBar` or `SiteHeader`.
 *
 * Shared grouped sidebar renderer; apps own route, permission, copy and persistence policy.
 *
 * Geometry is owned by `.starci-core-sidebar*` in the packaged stylesheet, and the collapsed and
 * drawer projections are read from `data-collapsed` and `data-presentation` on this root. Items keep HeroUI's padding. Nothing
 * here depends on a consumer's Tailwind build scanning the package.
 */
export const Sidebar = ({
    label,
    groups,
    more,
    selectedKey,
    presentation = "rail",
    isCollapsed = false,
    collapseLabel,
    expandLabel,
    toggleSource,
    header,
    footer,
    onAction,
    onCollapsedChange,
}: SidebarProps) => {
    const itemPresentation = useCollectionItemPresentation()
    const overlayState = useContext(OverlayTriggerStateContext)
    const collapsed = presentation === "rail" && isCollapsed
    const listId = useId()
    const tooltipId = useId()
    const hoveredItem = useRef<SidebarTooltipItem | null>(null)
    const focusedItem = useRef<SidebarTooltipItem | null>(null)
    const [tooltip, setTooltip] = useState<SidebarTooltipItem | null>(null)
    const orderedGroups = [...groups.filter((group) => group.placement !== "end"), ...groups.filter((group) => group.placement === "end")]
    /** A menu that would not fit a laptop's height on the common rows: 16 places in three groups do, 20 and more do not. */
    const isLong = orderedGroups.reduce((rows, group) => rows + group.items.length + (group.label === undefined ? 0 : 1), more === undefined ? 0 : 1) > 20
    const updateTooltip = () => {
        const item = hoveredItem.current ?? focusedItem.current
        setTooltip(item)
    }
    const showTooltip = (target: Element, item: SidebarItem, kind: "hover" | "focus") => {
        if (!collapsed) return
        const ref = kind === "hover" ? hoveredItem : focusedItem
        ref.current = { target, id: item.id, label: item.label }
        updateTooltip()
    }
    const hideTooltip = (kind?: "hover" | "focus") => {
        if (kind !== "focus") hoveredItem.current = null
        if (kind !== "hover") focusedItem.current = null
        updateTooltip()
    }
    const toggleLabel = collapsed ? expandLabel : collapseLabel
    const canToggle = presentation === "rail" && toggleSource !== undefined && toggleLabel !== undefined && onCollapsedChange !== undefined

    const moreItems = more?.groups.flatMap((group) => group.items) ?? []
    const moreCurrent = moreItems.find((item) => item.id === selectedKey)
    const moreSum = moreItems.reduce((sum, item) => sum + (typeof item.badge === "number" ? item.badge : 0), 0)
    // the item wears the current page's name, so it carries that page's own count, never the sum of the others
    const moreBadgeText = moreCurrent === undefined ? iconButtonBadgeText(moreSum) : iconButtonBadgeText(moreCurrent.badge, moreCurrent.badgeMax)
    const moreBadgeLabel = moreCurrent === undefined ? more?.badgeLabel : moreCurrent.badgeLabel
    // the sum takes the most urgent tone of a count inside: danger before warning before the rest
    const sumTone = (["danger", "warning", "accent", "success", "info"] as const).find((tone) => moreItems.some((item) => typeof item.badge === "number" && item.badge > 0 && item.badgeTone === tone)) ?? "neutral"
    const moreTone = moreCurrent === undefined ? sumTone : moreCurrent.badgeTone ?? "neutral"
    const moreName = moreCurrent?.label ?? more?.label ?? ""
    // name, icon and count all speak of the one page; the group's own glyph then ends the row, so it still reads as a menu
    const moreSource = moreCurrent?.source ?? more?.source
    const moreEntries: ReadonlyArray<DropdownMenuEntry> = (more?.groups ?? []).map((group) => ({
        kind: "section",
        id: `sidebar-more:${group.id}`,
        ...(group.label === undefined ? {} : { label: group.label }),
        items: group.items.map((item) => ({
            id: item.id,
            label: item.label,
            ...(item.source === undefined ? {} : { iconSource: item.source }),
            ...(item.badge === undefined ? {} : { badge: item.badge }),
            ...(item.badgeLabel === undefined ? {} : { badgeLabel: item.badgeLabel }),
            ...(item.badgeTone === undefined ? {} : { badgeTone: item.badgeTone }),
            ...(item.trailing == null ? {} : { trailing: item.trailing }),
            ...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled }),
            ...(item.href === undefined ? {} : { href: item.href }),
            isCurrent: item.id === selectedKey,
        })),
    }))

    const content = (
        <>
        <div
            data-tier="composite"
            data-component="Sidebar"
            data-grammar-nesting="surface"
            data-presentation={presentation}
            data-collapsed={collapsed ? "true" : "false"}
            data-grammar-sidebar-long={isLong ? "true" : undefined}
            className={sidebarClassName}
        >
            {collapsed || header == null ? null : <div className={sidebarHeaderClassName}>{header}</div>}
            <ListBox
                id={listId}
                aria-label={label}
                selectionMode="none"
                onAction={(key) => {
                    hideTooltip()
                    onAction?.(String(key))
                    if (presentation === "drawer") overlayState?.close()
                }}
                className={sidebarListClassName}
                data-grammar-has-more={more === undefined ? undefined : "true"}
            >
                {orderedGroups.flatMap((group, groupIndex) => [
                    // HeroUI divides adjacent sections with its own `Separator`, so a group never forgets one.
                    ...(groupIndex === 0 ? [] : [<Separator key={`separator-${group.id}`} />]),
                    <ListBox.Section
                        key={group.id}
                        id={sectionKey(group.id)}
                        className={sidebarSectionClassName}
                        data-grammar-sidebar-group-placement={group.placement ?? "start"}
                        data-grammar-sidebar-end-start={group.placement === "end" && orderedGroups[groupIndex - 1]?.placement !== "end" ? "true" : undefined}
                    >
                        {group.label === undefined ? null : (
                            <Header
                                className={sidebarSectionLabelClassName}
                               
                            >
                                {group.label}
                            </Header>
                        )}
                        {group.items.map((item) => {
                            const badgeText = iconButtonBadgeText(item.badge, item.badgeMax)
                            const accessibleLabel = badgeText === null ? item.label : `${item.label}, ${item.badgeLabel ?? badgeText}`
                            // aria-label replaces the item's content as its name, so the trailing status is its description.
                            const trailingId = item.trailing == null ? undefined : `${tooltipId}-trailing-${item.id.replaceAll(/\s/gu, "-")}`
                            return (
                            <ListBox.Item
                                key={item.id}
                                id={item.id}
                                textValue={item.label}
                                className={sidebarItemClassName}
                                data-grammar-current={selectedKey === item.id ? "true" : "false"}
                                aria-current={selectedKey === item.id ? "page" : undefined}
                                aria-label={accessibleLabel}
                                render={(props) => {
                                    const describedBy = [props["aria-describedby"], trailingId, collapsed && tooltip?.id === item.id ? tooltipId : undefined].filter(Boolean).join(" ") || undefined
                                    return "href" in props ? <a {...props} aria-describedby={describedBy} /> : <div {...props} aria-describedby={describedBy} />
                                }}
                                onHoverStart={(event) => showTooltip(event.target, item, "hover")}
                                onHoverEnd={() => hideTooltip("hover")}
                                onFocus={(event) => showTooltip(event.target, item, "focus")}
                                onBlur={() => hideTooltip("focus")}
                                onKeyDown={(event) => { if (event.key === "Escape") hideTooltip() }}
                                {...(item.href === undefined ? {} : { href: item.href })}
                                {...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled })}
                            >
                                {item.source === undefined ? null : <Icon source={item.source} usage="control" />}
                                {collapsed ? null : item.description === undefined ? <span className={sidebarItemLabelClassName}>{item.label}</span> : (
                                    <div data-grammar-sidebar-copy="true">
                                        <HeroLabel className={sidebarItemLabelClassName} data-grammar-item-label="true">{item.label}</HeroLabel>
                                        <HeroDescription data-grammar-item-description="true" data-grammar-description-lines={item.descriptionLines ?? itemPresentation.descriptionLines}>{item.description}</HeroDescription>
                                    </div>
                                )}
                                {badgeText === null ? null : <Stand nav={{ kind: "sidebar", isCurrent: selectedKey === item.id }}><OverlayCountContext.Provider value={collapsed ? "overlay" : null}><span aria-hidden className="starci-core-icon-button-badge starci-core-sidebar-item-badge" data-grammar-sidebar-badge="true" data-grammar-badge-tone={item.badgeTone ?? "neutral"}><Badge kind="count" tone={item.badgeTone ?? "neutral"}>{badgeText}</Badge></span></OverlayCountContext.Provider></Stand>}
                                {trailingId === undefined ? null : <span id={trailingId} className={sidebarItemTrailingClassName}>{item.trailing}</span>}
                            </ListBox.Item>
                        )})}
                    </ListBox.Section>,
                ])}
            </ListBox>
            {more === undefined ? null : (
                <div className={sidebarMoreClassName} data-grammar-sidebar-more="true">
                    <Separator />
                    <DropdownMenu
                        rows="nav"
                        /* Beside the sidebar, where the whole height of the window is free; a drawer has no room beside it. */
                        placement={presentation === "drawer" ? "top start" : "end"}
                        entries={moreEntries}
                        onAction={(id) => { hideTooltip(); onAction?.(id); if (presentation === "drawer") overlayState?.close() }}
                        trigger={
                            <HeroButton
                                variant="ghost"
                                aria-label={moreBadgeText === null ? moreName : `${moreName}, ${moreBadgeLabel ?? moreBadgeText}`}
                                className={sidebarItemClassName}
                                data-component="SidebarMore"
                                data-grammar-current={moreCurrent === undefined ? "false" : "true"}
                                data-grammar-sidebar-more-trigger="true"
                                onHoverStart={(event) => showTooltip(event.target, { id: "more", label: moreName, source: moreSource ?? more.source }, "hover")}
                                onHoverEnd={() => hideTooltip("hover")}
                                onFocus={(event) => showTooltip(event.target, { id: "more", label: moreName, source: moreSource ?? more.source }, "focus")}
                                onBlur={() => hideTooltip("focus")}
                            >
                                <Icon source={moreSource ?? more.source} usage="control" />
                                {collapsed ? null : <span className={sidebarItemLabelClassName}>{moreName}</span>}
                                {moreBadgeText === null ? null : <Stand nav={{ kind: "sidebar", isCurrent: moreCurrent !== undefined }}><OverlayCountContext.Provider value={collapsed ? "overlay" : null}><span aria-hidden className="starci-core-icon-button-badge starci-core-sidebar-item-badge" data-grammar-sidebar-badge="true" data-grammar-badge-tone={moreTone}><Badge kind="count" tone={moreTone}>{moreBadgeText}</Badge></span></OverlayCountContext.Provider></Stand>}
                                {collapsed || moreCurrent === undefined ? null : <span aria-hidden="true" className="starci-core-sidebar-item-trailing" data-grammar-sidebar-more-mark="true"><Icon source={more.source} usage="control" /></span>}
                            </HeroButton>
                        }
                    />
                </div>
            )}
            {canToggle ? (
                <div className={sidebarToggleClassName}>
                    <IconButton
                        source={toggleSource}
                        label={toggleLabel}
                        isActive={collapsed}
                        aria-expanded={!collapsed}
                        aria-controls={listId}
                        onPress={() => { hideTooltip(); onCollapsedChange(!collapsed) }}
                    />
                </div>
            ) : null}
            {collapsed || footer == null ? null : <div className={sidebarFooterClassName}>{footer}</div>}
        </div>
        <AnchoredTooltip id={tooltipId} target={tooltip?.target ?? null} content={tooltip?.label} isOpen={collapsed && tooltip !== null} />
        </>
    )
    return <SurfaceNesting>{content}</SurfaceNesting>
}
