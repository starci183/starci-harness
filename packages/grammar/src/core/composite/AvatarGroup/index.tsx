"use client"

import { withRegionGeometry } from "../../regionScope.js"
import { AvatarGroup as HeroAvatarGroup } from "@heroui/react"
import { useCallback, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import { Popover as AriaPopover } from "react-aria-components"
import { AgentName } from "../../leaf/AgentName/index.js"
import { Badge } from "../../leaf/Badge/index.js"
import { OverlayCountContext } from "../../overlayCountContext.js"
import { useOverlayContainer } from "../../overlayScope.js"
import { Avatar, avatarClusterCells, avatarGroupSlots, vendorAvatarSize, type AvatarGroupSize, type AvatarKind, type AvatarMark } from "../../leaf/Avatar/index.js"
import { AvatarGroupContext, type AvatarGroupContextValue } from "../../avatarGroupContext.js"
import type { NoChildren } from "../../tier.js"
import type { ToneSlot } from "../../toneSlot.js"
import { StandingReset, useStanding } from "../../standingContext.js"

export { AvatarGroupContext, type AvatarGroupContextValue } from "../../avatarGroupContext.js"

const ROW_GROUP_CONTEXT: AvatarGroupContextValue = { layout: "row" }

/**
 * One round item of a group: a PERSON (`name`, with an optional `seed`, drawn as initials) or a MARK (`mark`: an icon on a brand-colour circle, the provider or
 * the channel). Both are round, share the overlap and the "+N" tile, and are named by `name`.
 */
export type AvatarGroupItem = {
    readonly id: string
    /** Names the item (and gives a person's initials). A mark's name is the provider or channel. */
    readonly name: string
    readonly src?: string
    /** Stable identity id that picks the member's plate colour; otherwise `name` does. */
    readonly seed?: string
    /** `agent` names the item "Name (AI)" for assistive technology; no badge is drawn on the avatar. */
    readonly kind?: AvatarKind
    /** A provider or channel instead of a person: an icon on a brand-colour circle (a Grammar token or a brand colour passed in). */
    readonly mark?: AvatarMark
    /** Replaces the initials while the uploaded image loads or fails. */
    readonly fallback?: ReactNode
    /**
     * `danger`: a ring in the danger token around this item, for a broken account. A `ToneSlot` (`{ soft, ink }`): the item's initials on the app's own
     * soft pair, in the row, the grid and the member list alike. Default `default`.
     */
    readonly tone?: "default" | "danger" | ToneSlot
    /** A muted line under the name in the member list, e.g. the person's role. */
    readonly line?: string
}

export type AvatarGroupProps = NoChildren & {
    /** Names the group, e.g. who is in a space, and its member list. It is the group's accessible name unless `describe` builds one from the members. */
    readonly label: string
    readonly items: ReadonlyArray<AvatarGroupItem>
    /**
     * How many people the group really has, when `items` holds only some of them (a server that sends three faces and the number 47). "+N", `overflowLabel` and `describe` count from it, and
     * the member list ends with `overflowLabel` of those it cannot name. Left out, or under the number of `items`, the items are everyone.
     */
    readonly total?: number
    /**
     * `row` (default) overlaps the items in a line, for providers and channels beside a name; `grid` is the group's identity, the size of a single Avatar, drawn the
     * way Zalo draws it: NOT one big circle cut into tiles, but small round member avatars set close in a 2 by 2 cluster (two members stand on
     * the diagonal, three are two over one, four or more are three members and a count cell that reads the number of members). The cluster is never clipped by an
     * outer circle. `row` follows the overflow rule of `max`.
     */
    readonly layout?: "row" | "grid"
    /**
     * The slots the `row` may use, "+N" included (default 4): up to `max - 1` items show and the last slot is "+N" for the rest; when every item fits, all show.
     * For five providers in a row with "+2", pass 6 with seven items. The `grid` cluster ignores it: it always holds up to three members and the count cell.
     */
    readonly max?: number
    /** The most items the `row` shows before "+N", which then stands after them: `3` draws three of three, and three and "+1" of four. It wins over `max`. */
    readonly faces?: number
    /**
     * The group's own picture (a group photo): with `layout="grid"` it replaces the cluster, drawn as one round Avatar of the same size, named by `label`; the initials
     * of `label` show while it loads or fails. Omitted, the members make the identity.
     */
    readonly photo?: string
    /**
     * `md` 40px (default), the common size: a header, a detail view, a list lead. `sm` 24px, the icon size: inline beside text, in a table cell or a chip, the agents on
     * an account row. There is no other size; the 56 `lg` is a lone edited Avatar's alone.
     */
    readonly size?: AvatarGroupSize
    /** App-owned accessible text for hidden members in either layout, e.g. "3 more people". The tile shows "+N" for the same N. */
    readonly overflowLabel: (hiddenCount: number) => string
    /**
     * App-owned copy that lists the members in the group's accessible name from the names shown and the count left out, e.g. "A, B và 3 người khác"
     * (the copy is the app's i18n; Grammar writes no sentence). When given it replaces `label` as the name of the group.
     */
    readonly describe?: (shownNames: ReadonlyArray<string>, hiddenCount: number) => string
    /** The word of the small Chip after an agent's name in the member list, in the app's language; "AI" when omitted. */
    readonly agentLabel?: string
    /**
     * Default `true`: hover, focus or a tap opens the member list. `false` only where the group stands inside another press target (a whole-card link such as
     * `SurfaceCard wholeAction`), which may hold no control of its own; the group is then named by its label and is not focusable.
     */
    readonly hasMemberList?: boolean
    /** A muted line over the member list that says who they are, the app's words ("5 people can approve"). Left out, the list alone. */
    readonly listTitle?: string
}

const itemTone = (item: AvatarGroupItem) => item.tone ?? "default"

/**
 * The "+N" mark: always the NEUTRAL muted pair (the default plate, the muted ink), never a hashed or accent colour. The cluster's
 * count cell passes the number of members as its own `text` (no plus: Zalo reads "29", the whole group).
 */
const OverflowCount = ({ count, text }: { readonly count: number; readonly text?: string }) => (
    <OverlayCountContext.Provider value="avatar-overflow">
        <span aria-hidden="true" className="starci-core-avatar-overflow" data-grammar-avatar-overflow-mark="muted">
            <Badge kind="count" tone="muted">{text ?? `+${count}`}</Badge>
        </span>
    </OverlayCountContext.Provider>
)

/** How long the member list stays after the pointer leaves the group or the list, so the pointer can cross the gap between them. */
const HOVER_CLOSE_MS = 150

/**
 * The member list: hover, focus or a tap on the group opens a list of EVERY member, shown and hidden, each row its avatar (`sm`), its name and,
 * for an agent, the small "AI" Chip (`AgentName`). It is a non-modal popover: it takes no focus; Escape, a blur, the pointer leaving or a press outside closes it.
 */
const useMemberList = () => {
    const [isOpen, setOpen] = useState(false)
    const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const triggerRef = useRef<HTMLSpanElement>(null)
    // A press focuses the group too: that focus is the press's, so it does not open the list a second time.
    const pressing = useRef(false)
    const popoverRef = useRef<HTMLElement>(null)
    const cancelClose = useCallback(() => {
        if (closeTimer.current !== undefined) clearTimeout(closeTimer.current)
        closeTimer.current = undefined
    }, [])
    // Where the group stood when its list opened: the list is placed there once.
    const openedAt = useRef<{ readonly top: number; readonly left: number } | undefined>(undefined)
    const open = useCallback(() => {
        cancelClose()
        const box = triggerRef.current?.getBoundingClientRect()
        openedAt.current = box === undefined ? undefined : { top: box.top, left: box.left }
        setOpen(true)
    }, [cancelClose])
    const close = useCallback(() => { cancelClose(); setOpen(false) }, [cancelClose])
    const closeSoon = useCallback(() => {
        cancelClose()
        closeTimer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_MS)
    }, [cancelClose])
    useEffect(() => cancelClose, [cancelClose])
    useEffect(() => {
        if (!isOpen) return undefined
        const outside = (event: Event) => {
            const target = event.target as Node | null
            if (target !== null && (triggerRef.current?.contains(target) === true || popoverRef.current?.contains(target) === true)) return
            close()
        }
        document.addEventListener("pointerdown", outside, true)
        return () => document.removeEventListener("pointerdown", outside, true)
    }, [isOpen, close])
    const triggerProps = {
        ref: triggerRef,
        tabIndex: 0,
        "aria-expanded": isOpen,
        onPointerEnter: (event: PointerEvent) => { if (event.pointerType === "mouse") open() },
        onPointerLeave: (event: PointerEvent) => { if (event.pointerType === "mouse") closeSoon() },
        // A tap (touch, pen) toggles; a mouse click keeps the list its hover opened.
        onPointerDown: () => { pressing.current = true },
        onPointerUp: (event: PointerEvent) => {
            if (event.pointerType === "mouse") open()
            else if (isOpen) close()
            else open()
        },
        // The click ends the press, after the focus a touch emulates.
        onClick: () => { pressing.current = false },
        onFocus: (event: FocusEvent) => { if (event.target === event.currentTarget && !pressing.current) open() },
        onBlur: (event: FocusEvent) => { if (event.target === event.currentTarget) close() },
        onKeyDown: (event: KeyboardEvent) => {
            if (event.key === "Escape" && isOpen) { event.stopPropagation(); close(); return }
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (isOpen) close(); else open() }
        },
    }
    const popoverProps = {
        ref: popoverRef,
        onPointerEnter: (event: PointerEvent) => { if (event.pointerType === "mouse") cancelClose() },
        onPointerLeave: (event: PointerEvent) => { if (event.pointerType === "mouse") closeSoon() },
    }
    // The list owns its closing (React Aria's non-modal popover would close on the scroll a keyboard focus makes) but honours a close the popover asks for:
    // a non-modal popover is placed once when it opens and asks to close when a scroll region around its trigger scrolls (useCloseOnScroll). Ignoring that ask
    // left the open list standing where it was placed while the rows under it moved (a room list scrolled or re-sorted by a new message), a member card
    // floating between rows until the next click.
    // Only a list whose group has moved since it opened is closed, so the scroll a keyboard focus makes before the list opens keeps it open.
    const onOpenChange = (next: boolean) => {
        if (next) return
        const at = openedAt.current
        const now = triggerRef.current?.getBoundingClientRect()
        if (at === undefined || now === undefined || Math.abs(now.top - at.top) > 1 || Math.abs(now.left - at.left) > 1) close()
    }
    return { isOpen, triggerRef, triggerProps, popoverProps, onOpenChange } as const
}

/** The member list's rows: every member, its avatar (`md` over two lines, else `sm`), its name, its line and an agent's Chip, under the list's own title. */
const MemberList = ({ id, label, title, items, unnamed, agentLabel }: { readonly id: string; readonly label: string; readonly title: string | undefined; readonly items: ReadonlyArray<AvatarGroupItem>; readonly unnamed: string | undefined; readonly agentLabel: string | undefined }) => (
    <>
    {title === undefined || title === "" ? null : <span aria-hidden="true" className="starci-core-avatar-group-members-title">{title}</span>}
    <ul id={id} aria-label={label} className="starci-core-avatar-group-members" data-grammar-avatar-members="true">
        {items.map((item) => (
            <li key={item.id} className="starci-core-avatar-group-members-row" data-grammar-avatar-member={item.id}>
                <Avatar
                    name={item.name}
                    size={item.line === undefined ? "sm" : "md"}
                    isDecorative
                    tone={itemTone(item)}
                    {...(item.src === undefined ? {} : { src: item.src })}
                    {...(item.seed === undefined ? {} : { seed: item.seed })}
                    {...(item.kind === undefined ? {} : { kind: item.kind })}
                    {...(item.mark === undefined ? {} : { mark: item.mark })}
                    {...(item.fallback === undefined ? {} : { fallback: item.fallback })}
                />
                <span className="starci-core-avatar-group-members-name">
                    <AgentName name={item.name} isAgent={item.kind === "agent"} {...(agentLabel === undefined ? {} : { agentLabel })} />
                    {item.line === undefined ? null : <span className="starci-core-avatar-group-members-line">{item.line}</span>}
                </span>
            </li>
        ))}
        {unnamed === undefined ? null : <li className="starci-core-avatar-group-members-row" data-grammar-avatar-unnamed="true"><span className="starci-core-avatar-group-members-line">{unnamed}</span></li>}
    </ul>
    </>
)

/**
 * A group of round items, people and marks together: an overlapping `row` or one Zalo-style `grid` identity. Items past `max - 1` collapse into one "+N" tile.
 * The group shows alone (no member names beside it); hover, focus or a tap opens the member list.
 */
const AvatarGroupInner = ({ label, items, total, layout = "row", max = 4, size = "md", photo, faces, overflowLabel, describe, agentLabel, hasMemberList = true, listTitle }: AvatarGroupProps) => {
    const raisedAttr = useStanding().isRaised === true ? { "data-grammar-on-raised": "true" } : {}
    const everyone = Math.max(items.length, Math.floor(total ?? 0))
    // Under four the cluster has no count cell, so it is laid out for the faces there are.
    const cells = layout === "grid" && items.length > 0 ? avatarClusterCells(everyone >= 4 ? everyone : items.length) : []
    const room = layout === "grid" ? cells.filter((cell) => cell.kind === "member").length : faces ?? avatarGroupSlots(everyone, max).shown
    const shown = Math.min(items.length, room)
    const hidden = everyone - shown
    const visible = items.slice(0, shown)
    const groupName = describe !== undefined ? describe(visible.map((item) => item.name), hidden) : label
    const listId = useId()
    const members = useMemberList()
    const { anchor, container } = useOverlayContainer("AvatarGroup")
    const hasMembers = hasMemberList && items.length > 0
    const group = layout === "grid" ? (
        <span
            className="starci-core-avatar-cluster"
            data-component="AvatarGroup"
            data-tier="composite"
            data-grammar-avatar-size={size}
            data-grammar-avatar-layout="grid"
            data-grammar-avatar-cells={photo !== undefined ? 1 : cells.length}
            data-grammar-avatar-overflow={photo === undefined && hidden > 0 ? "true" : "false"}
            {...(photo === undefined ? {} : { "data-grammar-avatar-photo": "true" })}
        >
            {photo !== undefined ? <Avatar name={label} src={photo} size={size} isDecorative /> : items.length === 0 ? <Avatar name={label} size={size} isDecorative /> : cells.map((cell) => {
                if (cell.kind === "count") return (
                    <span aria-label={overflowLabel(hidden)} className="starci-core-avatar-group-count" data-grammar-avatar-count="true" data-grammar-cluster-slot={cell.slot} {...raisedAttr} key="count" role="img">
                        <OverflowCount count={hidden} text={String(cell.total)} />
                    </span>
                )
                const item = items[cell.index]
                if (item === undefined) return null
                return (
                    <AvatarGroupContext.Provider key={item.id} value={{ layout: "grid", slot: cell.slot }}>
                        <Avatar
                            name={item.name}
                            size={size}
                            tone={itemTone(item)}
                            {...(item.src === undefined ? {} : { src: item.src })}
                            {...(item.seed === undefined ? {} : { seed: item.seed })}
                            {...(item.kind === undefined ? {} : { kind: item.kind })}
                            {...(item.mark === undefined ? {} : { mark: item.mark })}
                            {...(item.fallback === undefined ? {} : { fallback: item.fallback })}
                        />
                    </AvatarGroupContext.Provider>
                )
            })}
        </span>
    ) : (
        <HeroAvatarGroup
            className="starci-core-avatar-group"
            data-component="AvatarGroup"
            data-tier="composite"
            data-grammar-avatar-size={size}
            data-grammar-avatar-layout="row"
            data-grammar-avatar-overflow={hidden > 0 ? "true" : "false"}
            overlap="clip"
            size={vendorAvatarSize(size)}
        >
            <AvatarGroupContext.Provider value={ROW_GROUP_CONTEXT}>
                {visible.map((item) => (
                    <Avatar
                        key={item.id}
                        name={item.name}
                        size={size}
                        tone={itemTone(item)}
                        {...(item.src === undefined ? {} : { src: item.src })}
                        {...(item.seed === undefined ? {} : { seed: item.seed })}
                        {...(item.kind === undefined ? {} : { kind: item.kind })}
                        {...(item.mark === undefined ? {} : { mark: item.mark })}
                        {...(item.fallback === undefined ? {} : { fallback: item.fallback })}
                    />
                ))}
            </AvatarGroupContext.Provider>
            {hidden > 0 ? (
                <HeroAvatarGroup.Count aria-label={overflowLabel(hidden)} className="starci-core-avatar" data-grammar-avatar-size={size} data-grammar-avatar-count="true" role="img">
                    <OverflowCount count={hidden} />
                </HeroAvatarGroup.Count>
            ) : null}
        </HeroAvatarGroup>
    )
    return (
        <span
            role="group"
            aria-label={groupName}
            className="starci-core-avatar-group-trigger"
            data-grammar-avatar-group-trigger={layout}
            data-grammar-avatar-size={size}
            {...(hasMembers ? { ...members.triggerProps, "aria-controls": listId } : {})}
        >
            {group}
            {anchor}
            {hasMembers && container !== null ? (
                <AriaPopover
                    {...members.popoverProps}
                    triggerRef={members.triggerRef}
                    isOpen={members.isOpen}
                    onOpenChange={members.onOpenChange}
                    isNonModal
                    placement="bottom start"
                    offset={8}
                    UNSTABLE_portalContainer={container}
                    className="popover starci-core-popover starci-core-avatar-group-popover"
                    data-size="sm"
                    data-grammar-overlay-surface="popover"
                    data-grammar-avatar-popover="true"
                >
                    <StandingReset isInOverlay isRaised><MemberList id={listId} label={label} title={listTitle} items={items} unnamed={everyone > items.length ? overflowLabel(everyone - items.length) : undefined} agentLabel={agentLabel} /></StandingReset>
                </AriaPopover>
            ) : null}
        </span>
    )
}

/**
 * Use when several people, agents or providers stand together as one identity; not when it is one: `Avatar`.
 *
 * A group of round items, people and marks together, in two sizes (`md` 40px, `sm` 24px); hover, focus or a tap opens the list of every member.
 */
export const AvatarGroup = withRegionGeometry(AvatarGroupInner)
