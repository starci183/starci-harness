"use client"

import { Autocomplete } from "react-aria-components"
import { OverlayTriggerStateContext } from "react-aria-components/Dialog"
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ListBox, type ListBoxItem, type ListBoxSection } from "../../branch/ListBox/index.js"
import { fuzzyScore } from "../../fuzzy.js"
import { Icon } from "../../leaf/Icon/index.js"
import { Kbd } from "../../leaf/Kbd/index.js"
import { SearchField } from "../../leaf/SearchField/index.js"
import type { ErrorData } from "../../loadingState.js"
import type { OverlayOpenState } from "../../overlayScope.js"
import { PaneHostContext } from "../../paneContext.js"
import { Dialog } from "../Dialog/index.js"
import type { CommandPaletteEntry, CommandPaletteGroup, CommandPaletteItem } from "./data.js"

/** The palette the app searches: it passes the query and the grouped results. */
export type CommandPaletteSearchProps = OverlayOpenState & {
    /** The dialog's title and the search field's accessible name ("Search"). */
    readonly label: string
    /** The close button's name. */
    readonly closeLabel: string
    /** The text in the field. The palette never filters: the app searches and passes the results. */
    readonly query: string
    readonly onQueryChange: (query: string) => void
    readonly placeholder?: string
    /** The name of the field's clear button. */
    readonly clearLabel?: string
    readonly groups: ReadonlyArray<CommandPaletteGroup>
    /** A result was chosen (Enter, a press or a link). The palette closes. */
    readonly onAction: (id: string) => void
    /** What stands where the results would, when there are none (no match for the query): an `EmptyNotice`. */
    readonly empty: ReactNode
    /** The results for this query are still coming: skeleton rows in the place of the results, and the field shows its pending mark. */
    readonly isLoading?: boolean
    /** The search failed: this takes the place of the results. */
    readonly error?: ErrorData
    /** The keys hint under the results (up and down choose, Enter opens, Escape closes), in the app's language. Not drawn on a coarse pointer (a touch screen has no keys). */
    readonly footer?: ReactNode
    readonly items?: never
    readonly onSelect?: never
}

/**
 * The palette that filters itself (0.64.43): a quick switcher (Ctrl O) or a command palette (Ctrl P). The app passes every entry; the
 * palette matches what is typed (accents ignored, letters in order, best first) and calls `onSelect` with the chosen id.
 */
export type CommandPaletteListProps = OverlayOpenState & {
    readonly items: ReadonlyArray<CommandPaletteEntry>
    readonly onSelect: (id: string) => void
    /** The field's hint, and its name when no `label` is given ("Tìm hoặc tạo ghi chú..."). */
    readonly placeholder: string
    /** The dialog's title and the field's name. Default: the placeholder. */
    readonly label?: string
    /** The close button's name. Default: the label. */
    readonly closeLabel?: string
    readonly clearLabel?: string
    /** What stands where the results would when nothing matches (an `EmptyNotice`, or a line of words). */
    readonly empty?: ReactNode
    /** The most entries listed at once, after the match (default 50): a vault of thousands lists its best fifty. */
    readonly maxResults?: number
    readonly footer?: ReactNode
    readonly query?: never
    readonly groups?: never
    readonly onAction?: never
}

export type CommandPaletteProps = CommandPaletteSearchProps | CommandPaletteListProps

const toListItem = (item: CommandPaletteItem): ListBoxItem => ({
    id: item.id,
    label: item.label,
    size: "sm",
    ...(item.hint === undefined ? {} : { description: item.hint, descriptionLines: 1 as const }),
    ...(item.source === undefined ? {} : { leading: <Icon source={item.source} usage="control" /> }),
    ...(item.shortcut === undefined ? {} : { trailing: <Kbd keys={item.shortcut} /> }),
    ...(item.href === undefined ? {} : { href: item.href }),
    ...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled }),
})

const toListSection = (group: CommandPaletteGroup): ListBoxSection => ({ id: group.id, label: group.label, items: group.items.map(toListItem) })

type BodyProps = Omit<CommandPaletteSearchProps, "closeLabel" | "footer" | "items" | "onSelect" | keyof OverlayOpenState>

/** The field and the results: virtual focus, so the arrows move through the results while the caret stays in the field. */
const PaletteBody = ({ label, query, onQueryChange, placeholder, clearLabel, groups, onAction, empty, isLoading = false, error }: BodyProps) => {
    const overlay = useContext(OverlayTriggerStateContext)
    return (
        <div className="starci-core-command-palette" data-component="CommandPalette" data-tier="frame" data-grammar-command-palette="true" data-contract="FOCUS-3 STATE-3 STATE-8">
            <Autocomplete inputValue={query} onInputChange={onQueryChange}>
                <SearchField
                    label={label}
                    isLabelHidden
                    value={query}
                    onValueChange={onQueryChange}
                    isPending={isLoading}
                    autoFocus
                    {...(placeholder === undefined ? {} : { placeholder })}
                    {...(clearLabel === undefined ? {} : { clearLabel })}
                />
                <PaneHostContext.Provider value="command-palette">
                    <ListBox
                        label={label}
                        sections={groups.map(toListSection)}
                        selectionMode="none"
                        size="sm"
                        isLoading={isLoading}
                        emptyContent={empty}
                        {...(error === undefined ? {} : { error })}
                        onAction={(id) => {
                            onAction(id)
                            overlay?.close()
                        }}
                    />
                </PaneHostContext.Provider>
            </Autocomplete>
        </div>
    )
}

/**
 * FRAME - `CommandPalette` (0.46.0): the one search of the whole app, a dialog over the page that takes a query and lists what matches, grouped,
 * to go to or to run. It is a `Dialog` holding a `SearchField` and a sectioned `ListBox` joined by React Aria's autocomplete: the caret stays in the
 * field and the arrows, Home and End move through the results, Enter chooses, Escape closes (the vendor's). A result is a destination (`href`) or a command (`onAction`).
 * It draws what it is given: the app searches, orders the groups and says what an empty or failed search shows. At 390 it takes the full width at the top and is as tall as its results (0.48.0);
 * the keys `footer` is not drawn on a touch screen, and the row the arrows are on wears the selected fill, not a focus ring.
 *
 * The app opens it with `isOpen` and registers the shortcut with `useCommandPaletteShortcut`; a `TopBar` search control (an `IconButton` or a `Button`
 * with a `Kbd`) opens it by press.
 * Contract: FOCUS-3 (modal trap and return), STATE-3 (empty), STATE-8 (loading keeps the list's shape).
 */
const SearchPalette = ({ closeLabel, footer, ...rest }: CommandPaletteSearchProps) => {
    const { isOpen, defaultOpen, onOpenChange, items: _items, onSelect: _onSelect, ...body } = rest
    return (
        <Dialog
            title={body.label}
            closeLabel={closeLabel}
            size="lg"
            {...(isOpen === undefined ? {} : { isOpen })}
            {...(defaultOpen === undefined ? {} : { defaultOpen })}
            {...(onOpenChange === undefined ? {} : { onOpenChange })}
            {...(footer === undefined ? {} : { footer })}
        >
            <PaletteBody {...body} />
        </Dialog>
    )
}

const UNGROUPED = "\u0000"

/** The entries that match `query`, best first (the given order for an empty query), at most `max`, grouped by their `group` in the order the groups first appear. */
export const commandPaletteMatches = (items: ReadonlyArray<CommandPaletteEntry>, query: string, max: number): ReadonlyArray<CommandPaletteGroup> => {
    const scored = items
        .map((item, index) => ({ item, index, score: fuzzyScore(query, item.hint === undefined ? item.label : `${item.label} ${item.hint}`) }))
        .filter((entry): entry is { item: CommandPaletteEntry; index: number; score: number } => entry.score !== null)
    // The label alone ranks first: a hint (a folder) only lets an entry in.
    const ranked = query.trim() === "" ? scored : scored.map((entry) => ({ ...entry, score: entry.score + (fuzzyScore(query, entry.item.label) ?? -500) })).sort((a, b) => b.score - a.score || a.index - b.index)
    const groups = new Map<string, CommandPaletteItem[]>()
    for (const { item } of ranked.slice(0, max)) {
        const key = item.group ?? UNGROUPED
        const row: CommandPaletteItem = { id: item.id, label: item.label, ...(item.hint === undefined ? {} : { hint: item.hint }) }
        groups.set(key, [...(groups.get(key) ?? []), row])
    }
    return [...groups.entries()].map(([key, rows]) => ({ id: key === UNGROUPED ? "ungrouped" : `group:${key}`, label: key === UNGROUPED ? "" : key, items: rows }))
}

const ListPalette = ({ items, onSelect, placeholder, label, closeLabel, clearLabel, empty, maxResults = 50, footer, isOpen, defaultOpen, onOpenChange }: CommandPaletteListProps) => {
    const [query, setQuery] = useState("")
    // Each opening starts from an empty field, as a quick switcher does.
    useEffect(() => {
        if (isOpen === true) setQuery("")
    }, [isOpen])
    const icons = useMemo(() => new Map(items.map((item) => [item.id, item.icon] as const)), [items])
    const groups = useMemo(() => commandPaletteMatches(items, query, maxResults), [items, query, maxResults])
    const name = label ?? placeholder
    const sections: ListBoxSection[] = groups.map((group) => ({
        id: group.id,
        label: group.label,
        items: group.items.map((row) => {
            const icon = icons.get(row.id)
            return { ...toListItem(row), ...(icon === undefined || icon === null ? {} : { leading: icon }) }
        }),
    }))
    const flat = sections.length === 1 && sections[0]?.label === ""
    return (
        <Dialog
            title={name}
            closeLabel={closeLabel ?? name}
            size="lg"
            {...(isOpen === undefined ? {} : { isOpen })}
            {...(defaultOpen === undefined ? {} : { defaultOpen })}
            {...(onOpenChange === undefined ? {} : { onOpenChange })}
            {...(footer === undefined ? {} : { footer })}
        >
            <ListBody label={name} query={query} onQueryChange={setQuery} placeholder={placeholder} clearLabel={clearLabel} empty={empty} sections={flat ? undefined : sections} items={flat ? sections[0]?.items ?? [] : undefined} onSelect={onSelect} />
        </Dialog>
    )
}

type ListBodyProps = {
    readonly label: string
    readonly query: string
    readonly onQueryChange: (query: string) => void
    readonly placeholder: string
    readonly clearLabel: string | undefined
    readonly empty: ReactNode
    readonly sections: ReadonlyArray<ListBoxSection> | undefined
    readonly items: ReadonlyArray<ListBoxItem> | undefined
    readonly onSelect: (id: string) => void
}

/** The field and the matches of the items mode: the same virtual focus as the search mode, the arrows moving through the matches and Enter choosing. */
const ListBody = ({ label, query, onQueryChange, placeholder, clearLabel, empty, sections, items, onSelect }: ListBodyProps) => {
    const overlay = useContext(OverlayTriggerStateContext)
    const content = items === undefined ? { sections: sections ?? [] } : { items }
    return (
        <div className="starci-core-command-palette" data-component="CommandPalette" data-tier="frame" data-grammar-command-palette="true" data-grammar-palette-mode="items" data-contract="FOCUS-3 STATE-3">
            <Autocomplete inputValue={query} onInputChange={onQueryChange}>
                <SearchField label={label} isLabelHidden value={query} onValueChange={onQueryChange} autoFocus placeholder={placeholder} {...(clearLabel === undefined ? {} : { clearLabel })} />
                <ListBox
                    label={label}
                    {...content}
                    selectionMode="none"
                    size="sm"
                    emptyContent={empty}
                    onAction={(id) => {
                        onSelect(id)
                        overlay?.close()
                    }}
                />
            </Autocomplete>
        </div>
    )
}

/**
 * FRAME - `CommandPalette` (0.46.0): the one search of the whole app, a dialog over the page that takes a query and lists what matches, grouped,
 * to go to or to run. It is a `Dialog` holding a `SearchField` and a sectioned `ListBox` joined by React Aria's autocomplete: the caret stays in the
 * field and the arrows, Home and End move through the results, Enter chooses, Escape closes (the vendor's). A result is a destination (`href`) or a command (`onAction`).
 * It draws what it is given: the app searches, orders the groups and says what an empty or failed search shows. At 390 it takes the full width at the top and is as tall as its results (0.48.0);
 * the keys `footer` is not drawn on a touch screen, and the row the arrows are on wears the selected fill, not a focus ring.
 *
 * Two modes (0.64.43). The search mode (`query`, `groups`, `onAction`) draws what the app found. The items mode (`items`, `onSelect`, `placeholder`)
 * filters itself: the quick switcher and the command palette of a vault, where every entry is already in the page. Its match ignores accents and
 * takes the letters in order (`fuzzyScore`), best first, the first match active, so Enter opens it.
 *
 * The app opens it with `isOpen` and registers the shortcut with `useCommandPaletteShortcut` (Ctrl K) or `useHotkey` (any chord); a `TopBar` search control (an `IconButton` or a `Button`
 * with a `Kbd`) opens it by press.
 * Contract: FOCUS-3 (modal trap and return), STATE-3 (empty), STATE-8 (loading keeps the list's shape).
 */
export const CommandPalette = (props: CommandPaletteProps) => (props.items === undefined ? <SearchPalette {...props} /> : <ListPalette {...props} />)

/**
 * Registers the palette's shortcut: Ctrl K, and Command K on a Mac, anywhere on the page, even while a field has focus. `onTrigger` opens the palette
 * (or toggles it). The page's own Ctrl K is taken, so call this once, in the shell.
 */
export const useCommandPaletteShortcut = (onTrigger: () => void): void => {
    const latest = useRef(onTrigger)
    useEffect(() => { latest.current = onTrigger })
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.defaultPrevented) return
            event.preventDefault()
            latest.current()
        }
        window.addEventListener("keydown", onKeyDown)
        return () => window.removeEventListener("keydown", onKeyDown)
    }, [])
}
