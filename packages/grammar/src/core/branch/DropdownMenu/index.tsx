"use client"

import { LoadingScope } from "../../regionScope.js"
import { Description as HeroDescription, Dropdown as HeroDropdown, Header as HeroHeader, Kbd as HeroKbd, Label as HeroLabel, Separator as HeroSeparator, Switch as HeroSwitch } from "@heroui/react"
import { selectionTick } from "../../selectionTick.js"
import { HeroChevronRight } from "../../leaf/Icon/heroicons.js"
import { useContext, useId, type ReactNode } from "react"
import { OverlayTriggerStateContext } from "react-aria-components/Dialog"
import { useCollectionItemPresentation, type ItemDescriptionLines } from "../../collectionItem.js"
import { overlayOpenProps, useOverlayContainer, type OverlayOpenState } from "../../overlayScope.js"
import type { LogoSource } from "../../logos/logo.js"
import { Badge } from "../../leaf/Badge/index.js"
import { BrandMark } from "../../leaf/BrandMark/index.js"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { IconButton, iconButtonBadgeText } from "../../leaf/IconButton/index.js"
import { KbdChord } from "../../leaf/Kbd/KbdChord.js"
import type { NavigationBadgeTone } from "../../navigationBadgeTone.js"
import type { NoChildren } from "../../tier.js"
import { Stand, StandingReset } from "../../standingContext.js"

export type DropdownMenuItemTone = "neutral" | "danger"

/** One command, destination or (inside a selectable section) checkable choice. */
export type DropdownMenuItem = {
    readonly kind?: "item"
    readonly id: string
    readonly label: string
    readonly description?: string
    /** Visible description lines (default one); longer content is clamped with an ellipsis. */
    readonly descriptionLines?: ItemDescriptionLines
    /** Shortcut chord drawn with `Kbd`, e.g. `["command", "K"]`. Display only: the app binds the keys. */
    readonly shortcut?: readonly string[]
    /** `danger` marks a destructive command. */
    readonly tone?: DropdownMenuItemTone
    readonly isDisabled?: boolean
    /** A count at the item's end, as a navigation item's: 0 or absent draws none. */
    readonly badge?: number | string
    /** Count announcement, e.g. "3 connections need you"; the item's name carries it. */
    readonly badgeLabel?: string
    /** The tone of the count: `neutral` (default) or the tones of a navigation count. */
    readonly badgeTone?: NavigationBadgeTone
    /**
     * A mark at the item's end, as a navigation item's: a lock, a `StatusDot`. The item's name is its label, so the mark is announced
     * as its description: give it words (`Icon ariaLabel`).
     */
    readonly trailing?: ReactNode
    /** The item is the page the person is on: drawn in the accent soft pair, `aria-current="page"`. */
    readonly isCurrent?: boolean
    /** A destination: the item renders a real link. */
    readonly href?: string
    readonly onAction?: () => void
    /** Nested entries open as a submenu (ArrowRight / Enter / hover open it, ArrowLeft / Escape close it). */
    readonly submenu?: readonly DropdownMenuEntry[]
} & (
    | {
        /** App-owned glyph; Grammar supplies the canon leading icon size (20px). Mutually exclusive with `mark`. */
        readonly iconSource?: IconSource
        readonly mark?: never
        readonly logo?: never
    }
    | {
        readonly iconSource?: never
        /** Decorative identity artwork in the same leading icon box. The item's label supplies its name. */
        readonly mark?: ReactNode
        readonly logo?: never
    }
    | {
        readonly iconSource?: never
        readonly mark?: never
        /** The logo of what the item names, as an option's of a `Select`: a core logo's name or another logo's constant (`codexLogo`). */
        readonly logo?: LogoSource
    }
)

/** Checkable items use HeroUI's default checkmark in both selection modes. */
export type DropdownMenuSelection = {
    readonly mode: "single" | "multiple"
    readonly selectedIds: readonly string[]
    readonly onChange: (selectedIds: readonly string[]) => void
}

export type DropdownMenuSection = {
    readonly kind: "section"
    readonly id: string
    /** Visible group heading; also the group's accessible name. */
    readonly label?: string
    readonly items: readonly DropdownMenuItem[]
    readonly selection?: DropdownMenuSelection
}

/**
 * An on/off setting inside the menu: the row is a `menuitemcheckbox` with a Switch at its end ("Show the assistant", with a
 * description line). Pressing the row, Enter or Space toggles it and the menu STAYS OPEN. The Switch is the row's own mark, not a second
 * control: it is not focusable and not announced twice; the row carries the state (`aria-checked`). The app owns `isSelected`.
 */
export type DropdownMenuSwitch = {
    readonly kind: "switch"
    readonly id: string
    readonly label: string
    readonly description?: string
    /** Visible description lines (default one); longer content is clamped with an ellipsis. */
    readonly descriptionLines?: ItemDescriptionLines
    /** App-owned leading glyph, as on an item. */
    readonly iconSource?: IconSource
    readonly isSelected: boolean
    readonly isDisabled?: boolean
    readonly onChange: (isSelected: boolean) => void
}

export type DropdownMenuEntry = DropdownMenuItem | DropdownMenuSection | DropdownMenuSwitch

/** `end` stands the menu beside its trigger, where the whole height of the window is free: for a long menu of a sidebar. */
export type DropdownMenuPlacement = "bottom start" | "bottom end" | "top start" | "top end" | "end"

/** The head of a menu that is a sheet on a phone: what is chosen here, and the words of its close button. */
export type DropdownMenuSheet = {
    readonly title: string
    readonly closeLabel: string
}

export type DropdownMenuProps = NoChildren & OverlayOpenState & {
    /**
     * A Common `Button`/`IconButton` (any React Aria pressable) that opens the menu. It also NAMES the
     * menu (`aria-labelledby`, the WAI-ARIA menu-button pattern), so give an icon trigger its label, naming the thing where rows repeat it.
     */
    readonly trigger: ReactNode
    readonly entries: readonly DropdownMenuEntry[]
    /** Called with the id of any activated item (after the item's own `onAction`). */
    readonly onAction?: (id: string) => void
    readonly placement?: DropdownMenuPlacement
    /** `nav`: every row stands on the nav item box (the sidebar's tokens), for a menu of destinations. */
    readonly rows?: "nav"
    /**
     * On a phone (at most 480) the menu is a sheet on the bottom edge, as a `Popover` is, with this title and a close button over its rows: for a menu of choices that need reading. Wider it
     * stands at its trigger and has no head. Without it the menu stands at its trigger everywhere: right for the few commands of a "…" button.
     */
    readonly phoneSheet?: DropdownMenuSheet
}

/** The head of the phone's sheet; `components-overlays.css` draws it at a phone's width alone. */
const SheetHead = ({ title, closeLabel }: DropdownMenuSheet) => {
    const overlay = useContext(OverlayTriggerStateContext)
    return (
        <div className="starci-core-menu-sheet-head">
            <h2 className="starci-core-menu-sheet-title">{title}</h2>
            <IconButton variant="border" label={closeLabel} onPress={() => overlay?.close()} />
        </div>
    )
}

const isSection = (entry: DropdownMenuEntry): entry is DropdownMenuSection => entry.kind === "section"
const isSwitch = (entry: DropdownMenuEntry): entry is DropdownMenuSwitch => entry.kind === "switch"

const collectItems = (entries: readonly DropdownMenuEntry[], into = new Map<string, DropdownMenuItem>()) => {
    for (const entry of entries) {
        if (isSection(entry)) collectItems(entry.items, into)
        else if (!isSwitch(entry)) {
            into.set(entry.id, entry)
            if (entry.submenu !== undefined) collectItems(entry.submenu, into)
        }
    }
    return into
}

/**
 * `DropdownMenu`: a trigger-owned `role="menu"` of commands, links, checkable choices and
 * submenus.
 *
 * React Aria owns the keyboard model (arrow keys, Home/End, typeahead, Enter/Space, ArrowRight into
 * a submenu, Escape and outside press dismiss, focus returns to the trigger). The menu and every
 * submenu portal into the nearest Grammar root so the family scope still applies.
 * Use when a button opens commands, links or several values of a filter; not to keep one value: `Select`; not for the app's places or the one main action.
 */
export const DropdownMenu = ({
    trigger,
    entries,
    onAction,
    placement = "bottom start",
    rows,
    phoneSheet,
    ...openState
}: DropdownMenuProps) => {
    const presentation = useCollectionItemPresentation()
    const { anchor, container } = useOverlayContainer("DropdownMenu")
    const items = collectItems(entries)
    const menuId = useId()
    const handleAction = (key: string | number) => {
        const id = String(key)
        items.get(id)?.onAction?.()
        onAction?.(id)
    }

    const renderItem = (item: DropdownMenuItem, selectionMode?: DropdownMenuSelection["mode"]): ReactNode => {
        const tone = item.tone ?? "neutral"
        const mark = item.logo === undefined ? item.mark : <BrandMark name={item.logo} />
        const icon = item.iconSource !== undefined ? <Icon source={item.iconSource} usage="control" />
            : mark === undefined || mark === null || mark === false || mark === "" ? null : (
                <span aria-hidden="true" className="starci-core-icon" data-usage="control" data-grammar-menu-mark="true">{mark}</span>
            )
        const badgeText = iconButtonBadgeText(item.badge)
        const trailingId = item.trailing == null ? undefined : `${menuId}-trailing-${item.id.replaceAll(/\s/gu, "-")}`
        const content = (
            <>
                {selectionMode === undefined ? null : <HeroDropdown.ItemIndicator>{selectionTick}</HeroDropdown.ItemIndicator>}
                {item.description === undefined ? icon : icon === null ? null : <div data-grammar-menu-icon-slot="true">{icon}</div>}
                {item.description === undefined ? <HeroLabel>{item.label}</HeroLabel> : (
                    <div data-grammar-menu-copy="true">
                        <HeroLabel>{item.label}</HeroLabel>
                        <HeroDescription data-grammar-item-description="true" data-grammar-description-lines={item.descriptionLines ?? presentation.descriptionLines}>{item.description}</HeroDescription>
                    </div>
                )}
                {badgeText === null ? null : <span aria-hidden="true" className="starci-core-menu-item-badge" data-grammar-menu-badge="true" data-grammar-badge-tone={item.badgeTone ?? "neutral"}><Badge kind="count" tone={item.badgeTone ?? "neutral"}>{badgeText}</Badge></span>}
                {trailingId === undefined ? null : <span id={trailingId} className="starci-core-menu-item-trailing" data-grammar-menu-trailing="true">{item.trailing}</span>}
                {item.shortcut === undefined ? null : (
                    <HeroKbd data-grammar-menu-shortcut="true" slot="keyboard" variant="light"><KbdChord keys={item.shortcut} /></HeroKbd>
                )}
                {item.submenu === undefined ? null : <HeroDropdown.SubmenuIndicator><HeroChevronRight aria-hidden="true" /></HeroDropdown.SubmenuIndicator>}
            </>
        )
        const itemElement = (
            <HeroDropdown.Item
                key={item.id}
                id={item.id}
                aria-label={badgeText === null ? item.label : `${item.label}, ${item.badgeLabel ?? badgeText}`}
                aria-current={item.isCurrent === true ? "page" : undefined}
                {...(trailingId === undefined ? {} : { "aria-describedby": trailingId })}
                data-grammar-current={item.isCurrent === true ? "true" : undefined}
                textValue={item.label}
                variant={tone === "danger" ? "danger" : "default"}
                isDisabled={item.isDisabled ?? false}
                {...(item.isDisabled === true && item.description !== undefined && item.iconSource === undefined && item.logo === undefined && item.onAction === undefined && item.href === undefined && item.submenu === undefined && onAction === undefined ? { "data-grammar-menu-static": "true" } : {})}
                {...(item.href === undefined ? {} : { href: item.href })}
                data-grammar-menu-item="true"
                data-grammar-tone={tone}
            >
                {content}
            </HeroDropdown.Item>
        )
        if (item.submenu === undefined) return itemElement
        return (
            <HeroDropdown.SubmenuTrigger key={item.id}>
                {itemElement}
                {/*
                  * No portal container here on purpose: React Aria mounts a submenu popover into the
                  * root menu popover's own group container, which is already inside the Grammar root.
                  * Portalling it to the root instead would put it outside that aria-hidden boundary.
                  */}
                <HeroDropdown.Popover
                    data-grammar-overlay-surface="menu"
                ><StandingReset><LoadingScope isLoading={false}>
                    <HeroDropdown.Menu
                        aria-label={item.label}
                        onAction={handleAction}
                        data-component="DropdownMenu"
                        data-grammar-menu-depth="submenu"
                    >
                        {renderEntries(item.submenu)}
                    </HeroDropdown.Menu>
                </LoadingScope></StandingReset></HeroDropdown.Popover>
            </HeroDropdown.SubmenuTrigger>
        )
    }

    /** A switch entry is a one-item multiple-selection group (React Aria's `menuitemcheckbox`, menu stays open) whose mark is a Switch, not a check. */
    const renderSwitch = (entry: DropdownMenuSwitch): ReactNode => (
        <HeroDropdown.Section
            key={entry.id}
            id={`${entry.id}-group`}
            aria-label={entry.label}
            selectionMode="multiple"
            selectedKeys={new Set(entry.isSelected ? [entry.id] : [])}
            onSelectionChange={(keys: "all" | Set<string | number>) => entry.onChange(keys === "all" || keys.has(entry.id))}
            data-grammar-menu-section="true"
            data-grammar-menu-switch-group="true"
        >
            <HeroDropdown.Item
                id={entry.id}
                aria-label={entry.label}
                textValue={entry.label}
                shouldCloseOnSelect={false}
                isDisabled={entry.isDisabled ?? false}
                data-grammar-menu-item="true"
                data-grammar-menu-switch="true"
                data-grammar-tone="neutral"
            >
                {entry.iconSource === undefined ? null : entry.description === undefined ? <Icon source={entry.iconSource} usage="control" /> : <div data-grammar-menu-icon-slot="true"><Icon source={entry.iconSource} usage="control" /></div>}
                {entry.description === undefined ? <HeroLabel>{entry.label}</HeroLabel> : (
                    <div data-grammar-menu-copy="true">
                        <HeroLabel>{entry.label}</HeroLabel>
                        <HeroDescription data-grammar-item-description="true" data-grammar-description-lines={entry.descriptionLines ?? presentation.descriptionLines}>{entry.description}</HeroDescription>
                    </div>
                )}
                <span aria-hidden="true" inert data-grammar-menu-switch-mark="true">
                    <HeroSwitch size="lg" isSelected={entry.isSelected} isReadOnly aria-label={entry.label} className="starci-core-choice starci-core-switch" data-grammar-switch-labelled="false">
                        <HeroSwitch.Control className="starci-core-choice-control" data-grammar-choice-control="switch" data-grammar-switch-track="true">
                            <HeroSwitch.Thumb data-grammar-switch-thumb="true" />
                        </HeroSwitch.Control>
                    </HeroSwitch>
                </span>
            </HeroDropdown.Item>
        </HeroDropdown.Section>
    )

    const renderEntry = (entry: DropdownMenuEntry): ReactNode => {
        if (isSwitch(entry)) return renderSwitch(entry)
        if (!isSection(entry)) return renderItem(entry)
        const selection = entry.selection
        return (
            <HeroDropdown.Section
                key={entry.id}
                id={`${entry.id}-section`}
                {...(entry.label === undefined ? {} : { "aria-label": entry.label })}
                {...(selection === undefined ? {} : {
                    selectionMode: selection.mode,
                    selectedKeys: new Set(selection.selectedIds),
                    onSelectionChange: (keys: "all" | Set<string | number>) => {
                        selection.onChange(keys === "all" ? entry.items.map((item) => item.id) : Array.from(keys, String))
                    },
                })}
                data-grammar-menu-section="true"
            >
                {entry.label === undefined ? null : <HeroHeader>{entry.label}</HeroHeader>}
                {entry.items.map((item) => renderItem(item, selection?.mode))}
            </HeroDropdown.Section>
        )
    }

    /** HeroUI's own `Separator` divides a section from what stands beside it, unless the section has a heading: the heading divides it from what is over it. */
    const renderEntries = (list: readonly DropdownMenuEntry[]): ReactNode[] => list.flatMap((entry, index) => {
        const previous = list[index - 1]
        const needsSeparator = previous !== undefined && (isSection(entry) ? entry.label === undefined : isSection(previous))
        return needsSeparator ? [<HeroSeparator key={`separator-${index}`} />, renderEntry(entry)] : [renderEntry(entry)]
    })

    return (
        <HeroDropdown {...overlayOpenProps(openState)}>
            <Stand isMenuTrigger>{trigger}</Stand>
            {anchor}
            {container === null ? null : (
                <HeroDropdown.Popover
                    UNSTABLE_portalContainer={container}
                    placement={placement}
                    data-grammar-overlay-surface="menu"
                    {...(phoneSheet === undefined ? {} : { className: "starci-core-menu-sheet" })}
                ><StandingReset><LoadingScope isLoading={false}>
                    {phoneSheet === undefined ? null : <SheetHead {...phoneSheet} />}
                    <HeroDropdown.Menu
                        onAction={handleAction}
                        data-tier="branch"
                        data-component="DropdownMenu"
                        data-grammar-menu-depth="root"
                        {...(rows === undefined ? {} : { "data-grammar-menu-rows": rows })}
                    >
                        {renderEntries(entries)}
                    </HeroDropdown.Menu>
                </LoadingScope></StandingReset></HeroDropdown.Popover>
            )}
        </HeroDropdown>
    )
}
