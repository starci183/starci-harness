"use client"

import { keepUnit, textLength } from "../../textMeasure.js"
import { useBoardCardRole } from "../../boardCardContext.js"
import { withRegionLoading } from "../../regionScope.js"
import { useId, useRef, useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type RefObject } from "react"
import { useDrag, type DragPreviewRenderer } from "react-aria-components"
import { staticRowClassName } from "../../classNames.js"
import { LeadingNumber } from "../../LeadingNumber.js"
import { StateMark } from "../../StateMark.js"
import { treatmentFor } from "../../state.js"
import { DropdownMenu } from "../../branch/DropdownMenu/index.js"
import { AgentName } from "../../leaf/AgentName/index.js"
import { Avatar } from "../../leaf/Avatar/index.js"
import { Badge } from "../../leaf/Badge/index.js"
import { BrandMark } from "../../leaf/BrandMark/index.js"
import { Button } from "../../leaf/Button/index.js"
import { Icon } from "../../leaf/Icon/index.js"
import { glyphSource } from "../../leaf/Icon/glyphs.js"
import { IconTile } from "../../leaf/IconTile/index.js"
import { Link } from "../../leaf/Link/index.js"
import { LinkHostContext } from "../../linkHostContext.js"
import { Skeleton, SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import type { NoChildren } from "../../tier.js"
import type { BadgeData, ItemAction, ItemLeading, ListRowData } from "../../surfaceCardData.js"
import { HeroGripVertical } from "../../leaf/Icon/heroicons.js"
import { RowMore } from "../../RowMore.js"
import { useInSidePanel } from "../../sidePanelContext.js"
import { Stand, useStanding } from "../../standingContext.js"

/** The gutter mark of a diff row (0.37.28): plus, the true minus sign, tilde; monospace, so the three stand in one column of their own. */
const DIFF_GLYPHS = { added: "+", removed: "−", changed: "~" } as const
/** The visible label over a diff row's value (0.55.0) when the app passes no `diffLabel`: an app localises it ("Đang dùng", "Sau khi duyệt"). */
const DIFF_LABELS = { added: "Added", removed: "Removed", changed: "Changed" } as const

/**
 * The drag image of a row (react-aria's `preview`): a LIFTED copy of the row under the pointer. The copy carries `data-grammar-row-lifted` (a soft shadow on the card face, no tilt, no
 * scale), stands out of the flow for one tick so the browser can take its picture, and is removed at once; the row itself stays put as the origin slot. A touch browser that draws its
 * own lift (iOS) ignores it.
 */
const liftRow = (row: HTMLLIElement | null, place: (node: HTMLElement | null) => void) => {
    const parent = row === null ? null : row.parentElement
    if (row === null || parent === null) {
        place(null)
        return
    }
    const copy = row.cloneNode(true) as HTMLElement
    copy.setAttribute("data-grammar-row-lifted", "true")
    copy.removeAttribute("draggable")
    copy.removeAttribute("data-grammar-row-origin")
    copy.removeAttribute("id")
    copy.setAttribute("aria-hidden", "true")
    copy.style.width = `${row.getBoundingClientRect().width}px`
    parent.appendChild(copy)
    place(copy)
    window.setTimeout(() => copy.remove(), 0)
}

/** What a control inside a row is: a press on it is its own, never the start of a drag. */
const CONTROL = "button, a[href], input, select, textarea, [role='button'], [role='menuitem'], [role='link']"

/** Joins the descriptions a focused row carries (react-aria's "how to drag" and the app's key hint) into one `aria-describedby`. */
const describedBy = (...ids: readonly (string | undefined)[]): { readonly "aria-describedby"?: string } => {
    const joined = ids.filter((id): id is string => id !== undefined && id !== "").join(" ")
    return joined === "" ? {} : { "aria-describedby": joined }
}

/** What the `<li>` of a draggable row carries: react-aria's drag props (mouse, touch, keyboard and screen-reader starts) and the row's own node for its lifted copy. */
type RowDragDom = {
    readonly props: HTMLAttributes<HTMLElement>
    readonly ref: RefObject<HTMLLIElement | null>
}

export type ListRowProps = NoChildren & {
    readonly row: ListRowData
    /**
     * Draw the row as inert geometry while its content is unresolved: the title becomes a Skeleton
     * text line, the description a second line, the leading mark a Skeleton circle and the action a small Skeleton
     * footprint, each only if the row carries it, so the loading row has the size of the loaded one. The `detail` is
     * drawn as the caller built it, from the same data with its own skeleton flag. The row is `aria-hidden` and
     * renders no badge or command; the collection owns `aria-busy`.
     */
    readonly isLoading?: boolean
    /**
     * The row is currently carried outside its Board column (`Board carriedId`): Grammar stamps
     * `data-grammar-board-carried=""` and hides it in place (`visibility: hidden`) while preserving
     * its layout space, so callers never mutate DOM `style`.
     */
    readonly isCarried?: boolean
}

const Leading = ({ leading }: { readonly leading: ItemLeading }) => {
    if ("logo" in leading) return <IconTile artwork={<BrandMark name={leading.logo} />} />
    if (leading.avatar !== undefined) return <Avatar {...leading.avatar} size={leading.size ?? "md"} isDecorative />
    // A number is always the round 20 item tile, a pressable row included; 40 is for an icon.
    if (leading.step !== undefined) return <IconTile step={leading.step} tone={leading.tone ?? "neutral"} size="item" />
    if ("image" in leading && leading.image !== undefined) {
        if (leading.activity !== undefined) return <IconTile image={leading.image} activity={leading.activity} />
        return <IconTile image={leading.image} state={leading.state ?? "notRun"} />
    }
    if (leading.icon !== undefined) {
        if (leading.activity !== undefined) return <IconTile source={leading.icon} activity={leading.activity} />
        if (leading.state !== undefined) return <IconTile source={leading.icon} state={leading.state} />
        return <IconTile source={leading.icon} {...("tone" in leading && leading.tone !== undefined ? { tone: leading.tone } : {})} />
    }
    return <LeadingNumber position={leading.position} {...(leading.format === undefined ? {} : { format: leading.format })} />
}

/** The quiet mark at the end of a pressable row: it opens something. Decorative (the title is the control); a right-to-left page mirrors it in CSS. */
const RowChevron = () => (
    <span className="starci-core-list-row-chevron" data-grammar-row-chevron="true" aria-hidden="true"><Icon source={glyphSource("chevron-end")} usage="text" /></span>
)

const RowBadge = ({ badge }: { readonly badge: BadgeData }) => (
    badge.state !== undefined
        ? <Badge state={badge.state} {...(badge.tone === undefined ? {} : { tone: badge.tone })}>{badge.label}</Badge>
        : badge.isDot === true
            ? <Badge isDot tone={badge.tone ?? "neutral"}>{badge.label}</Badge>
            : <Badge tone={badge.tone ?? "neutral"}>{badge.label}</Badge>
)

const RowAction = ({ action }: { readonly action: ItemAction }) => {
    const look = { variant: action.variant ?? "border" } as const
    const arrow = action.endArrow === true ? { endArrow: true as const } : {}
    return action.href === undefined
        ? <Button {...look} {...arrow} isDisabled={action.isDisabled === true} isPending={action.isPending === true} onPress={action.press}>{action.label}</Button>
        : <Button {...look} {...arrow} isDisabled={action.isDisabled === true} isPending={action.isPending === true} href={action.href}>{action.label}</Button>
}

/** What the first line of a narrow row (a phone) holds, in characters of the 14 type, less a button's own padding; the least a wrapping copy keeps of it, and the most lines it takes beside a button. */
const NARROW_LINE = 38
const NARROW_COPY = 17
const NARROW_COPY_LINES = 3
/** From this much room (two thirds of the line) the words are no thin column: the button stays beside them however many lines they take. */
const NARROW_ROOMY = 24
const NARROW_LEADING = 7
const NARROW_MENU = 6

/**
 * The one command that stands beside the copy on a narrow row (law "Rows at 390"): a control (the stylesheet sends a wide one, a select or an input, under the copy),
 * else a button while its label leaves the words most of the line, or leaves the title and the description three lines in all at most; `none` when every command but the "..." goes under the copy.
 */
const narrowCommandOf = (row: ListRowData, hasLeading: boolean): "action" | "control" | "none" => {
    if (row.control != null) return "control"
    if (row.action === undefined) return "none"
    const room = NARROW_LINE - textLength(row.action.label) - (hasLeading ? NARROW_LEADING : 0) - (row.menu === undefined ? 0 : NARROW_MENU)
    if (room >= NARROW_ROOMY) return "action"
    // Inline content (not a string) has no length to count: it is one line of marks and words.
    const words = [row.title, ...(row.description === undefined ? [] : [typeof row.description === "string" ? row.description : ""])].map(textLength)
    if (room < Math.min(NARROW_COPY, Math.max(...words))) return "none"
    return words.reduce((lines, length) => lines + Math.max(1, Math.ceil(length / room)), 0) <= NARROW_COPY_LINES ? "action" : "none"
}

/** The longest `meta` that stays at a narrow row's end: a time, a date, "Yesterday". */
const NARROW_META = 12
/** A badge that is only a count ("3", "99+"): it stays at a narrow row's end. */
const COUNT_LABEL = /^\d[\d.,]*\+?$/

/** A `meta` too long to stay at a narrow row's end. One such row sends the meta of every row of its list under the words: one list, one place. */
export const hasLongMeta = (row: ListRowData): boolean => row.meta !== undefined && textLength(row.meta.text) > NARROW_META

/**
 * What of a row's facts stands under its words on a narrow row, so the title and the description keep the row's width: a `meta` that is long (or whose list sends
 * its metas under), the badges with words, or both (`all`: they share one line, the meta first). `undefined` when everything is short enough to stay at the row's end.
 */
const narrowUnderOf = (row: ListRowData, isMetaUnder: boolean): "all" | "meta" | "badges" | undefined => {
    const meta = row.meta !== undefined && (isMetaUnder || hasLongMeta(row))
    const badges = row.badges?.some((badge) => !COUNT_LABEL.test(badge.label.trim())) === true
    if (badges) return meta || row.meta === undefined ? "all" : "badges"
    if (!meta) return undefined
    return row.badges === undefined ? "all" : "meta"
}

/**
 * The one drawing of a row, inside the `Section` of rows (and a Board item card): leading mark, title with its
 * badges, one supporting line, one visible command and a menu, with an optional detail under the copy. It is an `<li>`
 * and is never rendered loose; the collection that holds it is the list.
 */
const ListRowView = ({ row, isLoading = false, isCarried = false, dragDom }: ListRowProps & { readonly dragDom?: RowDragDom | undefined }) => {
    const state = row.state ?? "neutral"
    const boardRole = useBoardCardRole()
    // A Board card is a white ground for what stands in it.
    const boardGround = boardRole === null ? {} : { isRaised: true }
    const treatment = treatmentFor(state)
    const hasLeading = row.leading !== undefined
    const hasMark = !hasLeading && treatment.mark === "check"
    const hasActions = row.action !== undefined || row.menu !== undefined || row.control != null
    const hasTrail = row.meta !== undefined || row.badges !== undefined
    // A pressable row (onPress or href) ends in a chevron, unless it has its own command, menu or control: those already end it, and a chevron after a button would read as a second one.
    const hasChevron = boardRole === null && (row.onPress !== undefined || row.href !== undefined) && !hasActions
    const chevronOnly = hasChevron && !hasTrail
    // Two or more commands (an action and a menu, a control): on a narrow container they stand under the text, which keeps the row's width.
    const actionCount = [row.action, row.menu, row.control].filter((part) => part != null).length
    const drag = row.drag
    const hintId = useId()
    const inSidePanel = useInSidePanel()
    const { list, isInPane, isInVaultPane } = useStanding()
    const under = narrowUnderOf(row, list?.isMetaUnder === true)
    // Where the row stands: the list section it is a row of, and a pane around it.
    const standingAttrs = {
        ...(list === undefined ? {} : { "data-grammar-in-list": list.layout }),
        ...(isInPane === true || isInVaultPane === true ? { "data-grammar-in-pane": "true" } : {}),
    }
    const isFoot = row.actionPlacement === "foot"
    // A narrow row never puts its "..." on a line of its own: it stays at the end of the first line (not for a foot row, nor for a Board card's commands hidden at rest).
    const isRowMenu = row.menu !== undefined && row.actionPlacement !== "foot" && (row.actionsAtRest !== "hidden" || boardRole === null)
    const isMenuOnly = isRowMenu && row.action === undefined && row.control == null
    // Every row with commands but a foot row (they have their own line) and a Board card without a "..." takes the narrow row's command layout.
    const rowCommands = hasActions && !isFoot && (boardRole === null || isRowMenu) ? narrowCommandOf(row, hasLeading || hasMark || row.diff !== undefined) : undefined
    const skeletonActions = (
        <span className="starci-core-list-row-actions">
            {/* A control loads in its own slot, laid out unseen, so it stands where the loaded one does at every width; so does a button whose words are known, and one without takes the button's bone. */}
            {row.control == null ? null : <span className="starci-core-list-row-control"><SkeletonPlaceholder shape="block">{row.control}</SkeletonPlaceholder></span>}
            {isMenuOnly || (row.control != null && row.action === undefined) ? null
                : row.action === undefined || row.action.label.trim() === "" ? <span className="starci-core-list-row-skeleton-action"><Skeleton shape="button" width="100%" /></span>
                : <span className="starci-core-list-row-skeleton-action" data-grammar-skeleton-command="true"><SkeletonPlaceholder shape="block"><RowAction action={row.action} /></SkeletonPlaceholder></span>}
            {isRowMenu ? <span className="starci-core-list-row-skeleton-action" data-grammar-skeleton-more="true"><Skeleton shape="button" width="100%" /></span> : null}
        </span>
    )
    const actions = (
        <span className="starci-core-list-row-actions" {...(row.actionsInert === true ? { "data-grammar-actions-inert": "true", inert: true } : {})}>
            {row.control == null ? null : <span className="starci-core-list-row-control">{row.control}</span>}
            {row.action === undefined ? null : <RowAction action={row.action} />}
            {row.menu === undefined ? null : (
                <DropdownMenu
                    placement="bottom end"
                    entries={row.menu.entries}
                    trigger={<RowMore label={row.menu.label} />}
                />
            )}
        </span>
    )
    // The row itself takes the focus when it moves and has no control of its own to carry the keys.
    const rowFocusable = drag?.onMoveKey !== undefined && row.onPress === undefined && row.href === undefined
    const pressKeys = drag?.onMoveKey === undefined ? {} : {
        "aria-keyshortcuts": "Alt+ArrowLeft Alt+ArrowRight",
        ...(drag.keyHint === undefined ? {} : { "aria-describedby": hintId }),
        onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
            if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return
            event.preventDefault()
            drag.onMoveKey?.(event.key === "ArrowLeft" ? "previous" : "next")
        },
    }
    if (isLoading) {
        return (
            <Stand {...boardGround}>
            <li
                aria-hidden="true"
                className={`${staticRowClassName} starci-core-list-row`}
                data-grammar-row="true"
                {...(inSidePanel ? { "data-grammar-in-side-panel": "true" } : {})}
                {...standingAttrs}
                data-component="ListRow"
                data-tier="composite"
                {...(boardRole === null ? {} : { "data-grammar-board-card": boardRole })}
                data-grammar-skeleton="true"
                data-grammar-state="neutral"
                data-grammar-treatment={treatmentFor("neutral").tone}
                data-grammar-leading={hasLeading || row.diff !== undefined ? "true" : "false"}
                data-grammar-actions={hasActions || chevronOnly ? "true" : "false"}
                {...(row.actionPlacement === "end" || row.actionPlacement === "foot" ? { "data-grammar-action-placement": row.actionPlacement } : {})}
                {...(actionCount > 1 ? { "data-grammar-actions-multi": "true" } : {})}
                {...(isRowMenu ? { "data-grammar-row-menu": "true" } : {})}
                {...(rowCommands === undefined ? {} : { "data-grammar-row-commands": rowCommands })}
                {...(isMenuOnly ? { "data-grammar-menu-only": "true" } : {})}
                {...(hasActions && row.actionsAtRest === "hidden" ? { "data-grammar-actions-at-rest": "hidden" } : {})}
                {...(hasTrail ? { "data-grammar-trail": "true" } : {})}
                {...(under === undefined ? {} : { "data-grammar-trail-under": under })}
                {...(row.diff === undefined ? {} : { "data-grammar-diff-skeleton": row.diff })}
                {...(row.value == null ? {} : { "data-grammar-value": "true" })}
                {...(chevronOnly ? { "data-grammar-chevron-only": "true" } : {})}
            >
                {hasLeading || row.diff !== undefined ? (
                    <span className="starci-core-list-row-leading" {...(row.leading?.step === undefined ? {} : { "data-grammar-leading-step": "true" })} data-grammar-leading-size={row.leading !== undefined && "state" in row.leading && row.leading.state !== undefined ? "md" : row.leading !== undefined && "size" in row.leading ? row.leading.size ?? "md" : "md"}>
                        {/* A diff row loads with the same gutter column (0.37.29): the mark's box is kept, its glyph not shown, so the loading row is the loaded row's box. */}
                        {row.diff === undefined ? null : <span className="starci-core-list-row-diff" data-grammar-diff-mark={row.diff} aria-hidden="true">{DIFF_GLYPHS[row.diff]}</span>}
                        {!hasLeading ? null : row.leading?.step !== undefined ? <Skeleton shape="box" width="var(--grammar-tile-item-size)" height="var(--grammar-tile-item-size)" radius="full" /> : row.leading?.icon === undefined && !(row.leading !== undefined && "logo" in row.leading) ? <Skeleton shape="circle" size="md" /> : <span className="starci-core-list-row-skeleton-tile"><Skeleton shape="box" width="100%" height="100%" radius="full" /></span>}
                    </span>
                ) : null}
                <span className="starci-core-list-row-copy">
                    {/* The diff label's line loads as a skeleton line of the label's own type, so the loading block is the loaded block's box (0.55.0). */}
                    {row.diff === undefined ? null : <span className="starci-core-list-row-diff-label"><Skeleton shape="text" /></span>}
                    <span className="starci-core-list-row-title"><span className="starci-core-list-row-name"><Skeleton shape="text" /></span></span>
                    {row.description === undefined ? null : <span className="starci-core-list-row-description"><Skeleton shape="text" /></span>}
                    {row.diff !== "changed" || row.change === undefined ? null : <span className="starci-core-list-row-change"><Skeleton shape="text" /></span>}
                </span>
                {row.value == null ? null : <span className="starci-core-list-row-value" data-grammar-row-value="true"><Skeleton shape="text" /></span>}
                {hasTrail ? (
                    <span className="starci-core-list-row-trail">
                        {row.meta === undefined ? null : row.meta.text.trim() === ""
                            ? <span className="starci-core-list-row-meta" data-grammar-skeleton-meta="true"><Skeleton shape="text" /></span>
                            : <span className="starci-core-list-row-meta"><SkeletonPlaceholder>{row.meta.text}</SkeletonPlaceholder></span>}
                        {row.badges === undefined ? null : row.badges.every((badge) => badge.label.trim() !== "")
                            ? <span className="starci-core-list-row-badges"><SkeletonPlaceholder shape="block">{row.badges.map((badge) => <RowBadge key={badge.label} badge={badge} />)}</SkeletonPlaceholder></span>
                            : <span className="starci-core-list-row-skeleton-badge"><Skeleton shape="box" width="100%" height="100%" radius="full" /></span>}
                        {hasChevron ? <RowChevron /> : null}
                    </span>
                ) : null}
                {chevronOnly ? <span className="starci-core-list-row-actions"><RowChevron /></span> : null}
                {hasActions && !isFoot ? skeletonActions : null}
                {row.detail == null ? null : <div className="starci-core-list-row-detail">{row.detail}</div>}
                {hasActions && isFoot ? skeletonActions : null}
            </li>
            </Stand>
        )
    }
    return (
        <Stand {...boardGround}>
            <li
                className={`${staticRowClassName} starci-core-list-row`}
                data-grammar-row="true"
                {...(inSidePanel ? { "data-grammar-in-side-panel": "true" } : {})}
                {...standingAttrs}
                data-grammar-row-more-host="true"
                data-component="ListRow"
                data-tier="composite"
                {...(boardRole === null ? {} : { "data-grammar-board-card": boardRole })}
                data-grammar-state={state}
                {...(row.isCurrent === true ? { "data-grammar-current": "true" } : {})}
                data-grammar-treatment={treatment.tone}
                data-grammar-leading={hasLeading || hasMark || row.diff !== undefined ? "true" : "false"}
                data-grammar-actions={hasActions || chevronOnly ? "true" : "false"}
                {...(row.actionPlacement === "end" || row.actionPlacement === "foot" ? { "data-grammar-action-placement": row.actionPlacement } : {})}
                {...(actionCount > 1 ? { "data-grammar-actions-multi": "true" } : {})}
                {...(isRowMenu ? { "data-grammar-row-menu": "true" } : {})}
                {...(rowCommands === undefined ? {} : { "data-grammar-row-commands": rowCommands })}
                {...(isMenuOnly ? { "data-grammar-menu-only": "true" } : {})}
                {...(hasActions && row.actionsAtRest === "hidden" ? { "data-grammar-actions-at-rest": "hidden" } : {})}
                {...(hasTrail ? { "data-grammar-trail": "true" } : {})}
                {...(under === undefined ? {} : { "data-grammar-trail-under": under })}
                {...(row.value == null ? {} : { "data-grammar-value": "true" })}
                {...(chevronOnly ? { "data-grammar-chevron-only": "true" } : {})}
                {...(row.verdict === undefined ? {} : { "data-verdict": row.verdict })}
                {...(row.edgeTone === undefined ? {} : { "data-edge-tone": row.edgeTone })}
                {...(row.emphasis === undefined ? {} : { "data-grammar-emphasis": row.emphasis })}
                {...(row.diff === undefined ? {} : { "data-grammar-diff": row.diff })}
                {...(row.onPress === undefined && row.href === undefined ? {} : { "data-grammar-row-pressable": "true" })}
                {...(dragDom === undefined ? {} : { ...dragDom.props, ref: dragDom.ref, "data-grammar-row-draggable": "true" })}
                {...(drag?.isOrigin === true ? { "data-grammar-row-origin": "true" } : {})}
                {...(isCarried === true ? { "data-grammar-board-carried": "", "aria-hidden": true, inert: true } : {})}
                {...(rowFocusable ? { tabIndex: 0, ...pressKeys, ...describedBy(dragDom?.props["aria-describedby"], drag?.keyHint === undefined ? undefined : hintId) } : {})}
                data-grammar-row-id={row.id}
            >
                {drag?.keyHint === undefined ? null : <span id={hintId} hidden>{drag.keyHint}</span>}
                {drag === undefined ? null : <span className="starci-core-list-row-grip" aria-hidden="true"><Icon source={HeroGripVertical} usage="text" /></span>}
                {row.diff === undefined && row.leading === undefined && !hasMark ? null : (
                    <span className="starci-core-list-row-leading">
                        {row.diff === undefined ? null : <span className="starci-core-list-row-diff" data-grammar-diff-mark={row.diff} aria-hidden="true">{DIFF_GLYPHS[row.diff]}</span>}
                        {row.leading !== undefined ? <Leading leading={row.leading} /> : hasMark ? <StateMark state={state} /> : null}
                    </span>
                )}
                <span className="starci-core-list-row-copy">
                    {/* The diff label is visible text over the value (0.55.0), read once before it; it is never struck through. */}
                    {row.diff === undefined ? null : <span className="starci-core-list-row-diff-label" data-grammar-diff-label="true">{row.diffLabel ?? DIFF_LABELS[row.diff]}</span>}
                    <span className="starci-core-list-row-title">
                        {row.emphasis !== "unread" || row.unreadLabel === undefined ? null : <span className="starci-core-visually-hidden" data-grammar-unread-label="true">{`${row.unreadLabel}: `}</span>}
                        <AgentName
                            isAgent={row.isAgent === true}
                            {...(row.agentLabel === undefined ? {} : { agentLabel: row.agentLabel })}
                            name={(
                                <span className="starci-core-list-row-name">
                                    {row.href !== undefined
                                        ? (
                                            <LinkHostContext.Provider value={{ kind: "row", isPressable: true }}>
                                                <Link variant="plain" href={row.href} {...(row.isCurrent === true ? { isCurrent: true } : {})} {...(row.onFollow === undefined ? {} : { onFollow: row.onFollow })}>{row.title}</Link>
                                            </LinkHostContext.Provider>
                                        )
                                        : row.onPress === undefined
                                            ? (row.titleContent ?? row.title)
                                            : <button type="button" className="starci-core-list-row-press" data-grammar-row-press="true" onClick={row.onPress} {...pressKeys}>{row.title}</button>}
                                </span>
                            )}
                        />
                        {row.titleNote === undefined ? null : <span className="starci-core-list-row-title-note">{row.titleNote}</span>}
                        {row.emphasis === "unread" ? <span className="starci-core-list-row-unread" data-grammar-unread-dot="true" aria-hidden="true" /> : null}
                    </span>
                    {row.description === undefined ? null : <span className="starci-core-list-row-description" {...(typeof row.description === "string" ? {} : { "data-grammar-description-rich": "true" })} {...(row.descriptionLines === undefined ? {} : { "data-grammar-description-lines": row.descriptionLines })}>{keepUnit(row.description)}</span>}
                    {row.diff !== "changed" || row.change === undefined ? null : <span className="starci-core-list-row-change" data-grammar-diff-change="true">{row.change.from} <Icon source={glyphSource("arrow-end")} usage="control" /> {row.change.to}</span>}
                </span>
                {row.value == null ? null : <span className="starci-core-list-row-value" data-grammar-row-value="true">{row.value}</span>}
                {hasTrail ? (
                    <span className="starci-core-list-row-trail">
                        {row.meta === undefined ? null : <span className="starci-core-list-row-meta" data-tone={row.meta.tone ?? "muted"}>{row.meta.text}</span>}
                        {row.badges === undefined ? null : (
                            <span className="starci-core-list-row-badges">
                                {row.badges.map((badge) => <RowBadge key={badge.label} badge={badge} />)}
                            </span>
                        )}
                        {hasChevron ? <RowChevron /> : null}
                    </span>
                ) : null}
                {chevronOnly ? <span className="starci-core-list-row-actions"><RowChevron /></span> : null}
                {hasActions && !isFoot ? actions : null}
                {row.detail == null ? null : <div className="starci-core-list-row-detail">{row.detail}</div>}
                {/* foot (0.55.1): the commands follow the detail in the reading and focus order, on a row of their own */}
                {hasActions && isFoot ? actions : null}
            </li>
        </Stand>
    )
}

/**
 * A row a `Board` lets move: react-aria's `useDrag` makes the `<li>` the drag source for every input. A mouse drags it at once; a touch screen
 * lifts it on a long press (the browser's own drag on iOS and Android); a keyboard starts it with Enter on the focused row; a screen reader
 * (VoiceOver, TalkBack, NVDA, JAWS) starts it by activating the row, then reaches the stages one by one. A press on a control inside the row
 * (its title button, a link, its menu) stays that control's own and never starts a drag.
 */
const DraggableListRow = ({ row, drag, isCarried = false }: { readonly row: ListRowData; readonly drag: NonNullable<ListRowData["drag"]>; readonly isCarried?: boolean }) => {
    const node = useRef<HTMLLIElement | null>(null)
    const [preview] = useState<RefObject<DragPreviewRenderer | null>>(() => ({ current: (_items, place) => liftRow(node.current, place) }))
    const { dragProps } = useDrag({
        getItems: () => [{ "text/plain": row.title }],
        getAllowedDropOperations: () => ["move"],
        preview,
        onDragStart: () => drag.onDragStart(),
        onDragEnd: () => drag.onDragEnd(),
    })
    const { onClick, ...rest } = dragProps
    const props: HTMLAttributes<HTMLElement> = {
        ...rest,
        // react-aria starts a screen reader's drag on a virtual click; a click that lands on a control inside the row is that control's.
        onClick: (event: MouseEvent<HTMLElement>) => {
            const control = event.target instanceof Element ? event.target.closest(CONTROL) : null
            if (control !== null && control !== event.currentTarget && event.currentTarget.contains(control)) return
            onClick?.(event)
        },
    }
    return <ListRowView row={row} isCarried={isCarried} dragDom={{ props, ref: node }} />
}

const ListRowInner = ({ row, isLoading = false, isCarried = false }: ListRowProps) => (
    row.drag === undefined || isLoading ? <ListRowView row={row} isLoading={isLoading} isCarried={isCarried} /> : <DraggableListRow row={row} drag={row.drag} isCarried={isCarried} />
)

/**
 * Use when a `Section` or `Board` draws its rows from data; not as a card or a loose row of your own.
 *
 * The one drawing of a row, inside the `Section` of rows (and a Board item card): leading mark, title with its
 * badges, one supporting line, one visible command and a menu, with an optional detail under the copy. It is an `<li>`
 * and is never rendered loose; the collection that holds it is the list.
 */
export const ListRow = withRegionLoading(ListRowInner)
