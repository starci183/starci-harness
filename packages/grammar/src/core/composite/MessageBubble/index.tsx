"use client"

import { ErrorView, type ErrorData } from "../../loadingState.js"
import { withRegionLoading } from "../../regionScope.js"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { OutgoingBubbleContext } from "../../outgoingBubbleContext.js"
import { AgentName } from "../../leaf/AgentName/index.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { MessageActions, type MessageActionsConfig } from "../MessageActions/index.js"
import { MessageMarkdown } from "./MessageMarkdown.js"
import { CardKeyboard, isEmptyKeyboard, type CardKeyboardData, type CardKeyboardRows } from "../CardKeyboard/index.js"
import type { NoChildren } from "../../tier.js"
import { DEFAULT_REACTION_LABELS, ReactionBar, ReactionPill, topReaction, useReactionBursts, type MessageReaction, type MessageReactionLabels } from "./Reactions.js"

export type { MessageReaction, MessageReactionLabels } from "./Reactions.js"
export { REACTION_EMOJI } from "./Reactions.js"

/**
 * Where a message stands in a run from one sender (Messenger grouping; the app computes it from the sender and the time gap). `single` (default): a lone
 * bubble, fully rounded. `first`, `middle`, `last`: the corners where two bubbles of the run touch are squared (4), the rest stay 18; the avatar sits
 * beside the `last` bubble and the earlier ones keep an avatar-width spacer. Outgoing bubbles mirror it on the end side.
 */
export type MessageBubbleGroupPosition = "single" | "first" | "middle" | "last"

/**
 * `incoming`: someone else wrote it (start side, the FLAT surface: `--surface` with its foreground, the edge line, no shadow, on the thread's `--background`).
 * `outgoing`: the reader's own message (end side, the brand fill `--accent` with `--accent-foreground`). Law DNA-COMMON-CHAT-SURFACES; the app never restyles a face.
 */
export type MessageBubbleSide = "incoming" | "outgoing"

/**
 * Where the message actions sit. `floating` (the default): a small bordered toolbar outside the bubble, over the thread.
 * `inline`: a bare toolbar in the message row itself, on the reading end of the bubble, with no border, fill or shadow.
 */
export type MessageBubbleActionsPlacement = "floating" | "inline"

/** How far a bubble reaches across its row. `standard` (the default): a reading measure, at most 40rem and 85% of the row. `wide`: 70% of the row, for a chat stack that fills its column. */
export type MessageBubbleMeasure = "standard" | "wide"

/** A resolved message. */
type MessageBubbleMessage = {
    readonly isLoading?: false
    readonly error?: never
    /** The message body. Plain text keeps its line breaks. */
    readonly body: ReactNode
    /**
     * How a string `body` is read (0.60.0). `plain` (default): words, line breaks kept. `markdown`: safe Markdown (bold, italic, strikethrough, inline code, links,
     * lists; nothing else: no heading, image, table or raw HTML, a link off http(s), mailto, tel is its words) drawn by `MessageMarkdown`. A body that is not a string
     * is drawn as given.
     */
    readonly format?: "plain" | "markdown"
    readonly side?: MessageBubbleSide
    /** Who wrote it, shown above the body. Omit on consecutive messages from the same author. */
    readonly author?: ReactNode
    /** The author is an AI agent: a small neutral "AI" Chip follows the name on the sender line (`AgentName`). Only with `author`; the app never places the Chip by hand. */
    readonly isAgent?: boolean
    /** The Chip's word in the app's language; "AI" when omitted. Only with `isAgent`. */
    readonly agentLabel?: string
    /** An `Avatar` or `IconTile` beside the bubble, on every bubble of a chat, both sides (an outgoing bubble draws it at the end). Omit (or pass the same width of nothing) on grouped follow-ups. */
    readonly avatar?: ReactNode
    /** The time or delivery state, muted after the author. */
    readonly meta?: ReactNode
    /** A short marker beside the author (a delivery or role mark). An AI sender is `isAgent`, never a hand-placed "AI" `Badge`. */
    readonly status?: ReactNode
    /**
     * Message actions (copy, reply, open): `IconButton`s (each with a `Tooltip`) drawn as a small floating toolbar beside the bubble on a
     * bordered surface, revealed on hover and keyboard focus inside the message. They take `chrome` placement (neutral = ghost).
     * Below 48rem they join the reaction toolbar in ONE tray that opens in the thread's flow above the bubble on a long press (or
     * keyboard focus inside the message), so nothing overlaps a bubble and nothing leaves the row.
     */
    readonly actions?: ReactNode
    /** Where `actions` sit; `floating` when omitted. `inline` draws them as a bare hover and focus toolbar in the row, beside the bubble on its reading end. Keyboard focus inside the message shows them in both. */
    readonly actionsPlacement?: MessageBubbleActionsPlacement
    /** The bubble's widest reach; `standard` when omitted. */
    readonly measure?: MessageBubbleMeasure
    /** Content under the body that is not part of the message text: an attachment, an approval card, a reaction row. */
    readonly footer?: ReactNode
    /** Draws the focus ring around the bubble, e.g. when a link jumps to this message. */
    readonly isHighlight?: boolean
    /** Anchor for links that jump to this message. */
    readonly id?: string
    /** The bubble's place in a run from one sender; `single` when omitted. */
    readonly groupPosition?: MessageBubbleGroupPosition
    /** The emoji on this message. A pill overlaps the bubble's bottom corner (the end corner of an incoming one, the start corner of an outgoing one) with up to three emoji and the total. */
    readonly reactions?: ReadonlyArray<MessageReaction>
    /** The viewer picked an emoji in the hover toolbar, or pressed the pill (which sends the viewer's top reaction, so the count may grow by taps). The app persists. */
    readonly onReact?: (emoji: string) => void
    /** The toolbar's reply button; omitted, no reply button. */
    readonly onReply?: () => void
    /** The toolbar's share (forward) button; omitted, no share button. */
    readonly onShare?: () => void
    /** The words of the toolbar and the pill; Vietnamese when omitted. */
    readonly reactionLabels?: MessageReactionLabels
    /**
     * The hover rail beside the bubble (`MessageActions`): react, reply and more as ghost icon buttons on the side away from the avatar,
     * vertically centred on the bubble, shown on hover, on a long press or on keyboard focus inside the message. The bubble gives it its `side`; `reactions`
     * still draws the chosen emoji as the chip on the bubble's bottom corner. Use it instead of `onReact`/`onReply`/`onShare`, not with them.
     */
    readonly messageActions?: MessageActionsConfig
    readonly hasAvatar?: never
} & MessageBubbleFace

/**
 * `content="text"` (default): the body is words in the bubble face. `content="card"`: the body is a structured card (what `MessageCard` renders): the face is the
 * flat surface, its own padding and line breaks, capped at the same measure as a text bubble with the avatar at the start. Never wrap a SurfaceCard in the bubble
 * for that: the layout collapses and the edges double.
 */
type MessageBubbleFace =
    | { readonly content?: "text", readonly keyboard?: never, readonly replyKeyboard?: never }
    | {
        readonly content: "card"
        /**
         * The card's bottom area (0.64.16, `CardKeyboard`): `rows` of 1 to 3 keys running edge to edge of the card, a `list` of picks (label start, meta end),
         * an `input` row (the app's field and the send key), or the `settled` line of an answered card. Omitted, the card has no bottom area.
         */
        readonly keyboard?: CardKeyboardData
        /** The reply keyboard: rows of keys ATTACHED under the card face, one shared edge, the face's bottom corners squared and the keyboard's rounded. */
        readonly replyKeyboard?: CardKeyboardRows
    }

/**
 * One unresolved message (knowledge STATE-8): with a `side`, the bubble face on that side with two Skeleton text lines in the
 * body and, only with `hasAvatar`, a Skeleton circle in its column. No author, meta, status, actions or footer are drawn, so no
 * control exists. The bubble is `aria-hidden`.
 */
type MessageBubbleSkeleton = {
    readonly isLoading: true
    readonly side: MessageBubbleSide
    readonly hasAvatar?: boolean
    readonly error?: never
}

/**
 * A conversation whose messages have not been read (knowledge STATE-8): without a `side`, one `aria-busy` thread of bubbles that
 * alternate incoming and outgoing, the way a list of `MessageBubble` reads. The Grammar chooses how many. Place it as the
 * conversation content of a `PaneGrid` (or any scroll owner). `hasAvatar` gives each incoming bubble a Skeleton circle.
 */
type MessageBubbleSkeletonThread = {
    readonly isLoading: true
    readonly hasAvatar?: boolean
    readonly side?: never
    readonly error?: never
}

/** A conversation whose read failed: the failure in the place of the messages, never an empty thread. */
type MessageBubbleFailed = {
    readonly isLoading?: false
    readonly error: ErrorData
    readonly side?: never
    readonly hasAvatar?: never
}

export type MessageBubbleProps = NoChildren & (MessageBubbleMessage | MessageBubbleSkeleton | MessageBubbleSkeletonThread | MessageBubbleFailed)

const SKELETON_CONTRACT = "SURFACE-3 SURFACE-4 RADIUS-3 STATE-8"
const THREAD_LINES = [2, 1, 3] as const

const SkeletonBubble = ({ side, hasAvatar, lines = 2 }: { readonly side: MessageBubbleSide, readonly hasAvatar: boolean, readonly lines?: number }) => (
    <div
        aria-hidden="true"
        className="starci-core-message-bubble"
        data-component="MessageBubble"
        data-tier="composite"
        data-contract={SKELETON_CONTRACT}
        data-grammar-bubble-side={side}
        data-grammar-bubble-highlight="false"
        data-grammar-bubble-footer="false"
        data-grammar-skeleton="true"
    >
        {hasAvatar ? <div className="starci-core-message-bubble-avatar"><Skeleton shape="circle" size="md" /></div> : null}
        <div className="starci-core-message-bubble-stack">
            <OutgoingBubbleContext.Provider value={{ onAccent: side === "outgoing", isPicking: false }}>
                <div className="starci-core-message-bubble-body starci-core-message-bubble-skeleton-body"><Skeleton shape="text" lines={lines} /></div>
            </OutgoingBubbleContext.Provider>
        </div>
    </div>
)

/** One resolved message (the part that holds state: the long press, the reaction bursts). */
const ResolvedMessageBubble = (props: MessageBubbleMessage) => {
    const { body: rawBody, format = "plain", side = "incoming", author, isAgent = false, agentLabel, avatar, meta, status, actions, actionsPlacement = "floating", measure = "standard", footer, isHighlight = false, id, groupPosition = "single", reactions, onReact, onReply, onShare, reactionLabels = DEFAULT_REACTION_LABELS, messageActions } = props
    const content = props.content ?? "text"
    const keyboard = props.content === "card" && props.keyboard !== undefined && !isEmptyKeyboard(props.keyboard) ? props.keyboard : undefined
    const replyKeyboard = props.content === "card" && props.replyKeyboard !== undefined && !isEmptyKeyboard(props.replyKeyboard) ? props.replyKeyboard : undefined
    const body = format === "markdown" && typeof rawBody === "string" ? <MessageMarkdown source={rawBody} /> : rawBody
    const actionsToolbar = actions == null ? null : <div className="starci-core-message-bubble-actions" data-grammar-bubble-actions="toolbar">{actions}</div>
    const hasHead = (author != null || meta != null || status != null) && (groupPosition === "single" || groupPosition === "first")
    const hasReactions = reactions !== undefined && reactions.some((reaction) => reaction.count > 0)
    const hasToolbar = onReact !== undefined || onReply !== undefined || onShare !== undefined
    const hasFloatingActions = actions != null && actionsPlacement === "floating"
    // The tray: the reaction toolbar and the floating actions as one piece. Wide, it adds no box (each part floats as before); below 48rem it
    // is one in-flow row above the body, opened by a long press, so it never covers the bubble above nor runs past the row's edge.
    const hasTray = hasToolbar || hasFloatingActions
    const { layer, burst } = useReactionBursts()
    const [isPicking, setIsPicking] = useState(false)
    const press = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const root = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (!isPicking) return undefined
        const close = (event: Event) => { if (!(event.target instanceof Node) || root.current?.contains(event.target) !== true) setIsPicking(false) }
        document.addEventListener("pointerdown", close)
        return () => document.removeEventListener("pointerdown", close)
    }, [isPicking])
    useEffect(() => () => { clearTimeout(press.current) }, [])
    const react = (emoji: string) => { burst(emoji); (onReact ?? messageActions?.onReact)?.(emoji); setIsPicking(false) }
    const cancelPress = () => { clearTimeout(press.current) }
    const pressable = hasTray || messageActions !== undefined
    const bodyHost = useMemo(() => ({ onAccent: side === "outgoing", isPicking }), [side, isPicking])
    const actionsHost = useMemo(() => ({ onAccent: false, isPicking }), [isPicking])
    const bodyElement = (
        <div
            className="starci-core-message-bubble-body"
            onPointerDown={pressable ? () => { cancelPress(); press.current = setTimeout(() => setIsPicking(true), 450) } : undefined}
            onPointerUp={pressable ? cancelPress : undefined}
            onPointerCancel={pressable ? cancelPress : undefined}
            onPointerMove={pressable ? cancelPress : undefined}
            {...(keyboard === undefined ? {} : { "data-grammar-card-keyboard": keyboard.kind })}
            {...(replyKeyboard === undefined ? {} : { "data-grammar-card-reply": "true" })}
        >
            <OutgoingBubbleContext.Provider value={bodyHost}>
                {body}{keyboard === undefined ? null : <CardKeyboard {...keyboard} />}
            </OutgoingBubbleContext.Provider>
        </div>
    )
    // A reply keyboard hangs under the face: the face and its keyboard are one column, so the message actions and the reactions still stand beside the pair.
    const faceElement = replyKeyboard === undefined ? bodyElement : (
        <div className="starci-core-message-bubble-face" data-grammar-bubble-face="reply">
            {bodyElement}
            <CardKeyboard {...replyKeyboard} placement="attached" />
        </div>
    )
    const avatarVisible = groupPosition === "single" || groupPosition === "last"
    return (
        <div
            ref={root}
            {...(id === undefined ? {} : { id })}
            className="starci-core-message-bubble"
            data-component="MessageBubble"
            data-tier="composite"
            data-contract="SURFACE-3 SURFACE-4 RADIUS-3"
            data-grammar-bubble-side={side}
            data-grammar-bubble-highlight={isHighlight ? "true" : "false"}
            data-grammar-bubble-footer={footer == null ? "false" : "true"}
            data-grammar-bubble-measure={measure}
            data-grammar-bubble-content={content === "card" ? "card" : undefined}
            data-grammar-bubble-format={format === "markdown" && typeof rawBody === "string" ? "markdown" : undefined}
            data-grammar-bubble-actions-placement={actions == null ? undefined : actionsPlacement}
            data-grammar-bubble-group={groupPosition}
            data-grammar-bubble-reactions={hasReactions ? "true" : undefined}
            data-grammar-bubble-toolbar={hasToolbar ? "true" : undefined}
            data-grammar-bubble-picking={isPicking ? "true" : undefined}
            data-grammar-bubble-avatar={avatar == null ? undefined : "true"}
            data-grammar-message-actions-host={messageActions !== undefined ? "true" : undefined}
            onKeyDown={(event) => { if (event.key === "Escape") setIsPicking(false) }}
        >
            {avatar == null ? null : <div className="starci-core-message-bubble-avatar" {...(avatarVisible ? {} : { "aria-hidden": true, "data-grammar-avatar-spacer": "true" })}>{avatar}</div>}
            <div className="starci-core-message-bubble-stack">
                {hasHead ? (
                    <div className="starci-core-message-bubble-head">
                        {author == null ? null : (
                            <AgentName isAgent={isAgent} {...(agentLabel === undefined ? {} : { agentLabel })} name={<span className="starci-core-message-bubble-author">{author}</span>} />
                        )}
                        {status}
                        {meta == null ? null : <span className="starci-core-message-bubble-meta">{meta}</span>}
                    </div>
                ) : null}
                {hasTray ? (
                    <div
                        className="starci-core-message-bubble-tray"
                        data-grammar-bubble-tray="true"
                        onClick={(event) => { if (event.target instanceof Element && event.target.closest("button") !== null) setIsPicking(false) }}
                    >
                        {hasToolbar ? <ReactionBar labels={reactionLabels} onReact={onReact === undefined ? undefined : react} onReply={onReply} onShare={onShare} /> : null}
                        {hasFloatingActions ? actionsToolbar : null}
                    </div>
                ) : null}
                {messageActions === undefined ? faceElement : (
                    <div className="starci-core-message-bubble-line" data-grammar-message-actions-host="true">
                        {faceElement}
                        <OutgoingBubbleContext.Provider value={actionsHost}>
                            <MessageActions
                                {...messageActions}
                                side={side}
                                isVisible={isPicking}
                                onReact={react}
                                {...(messageActions.onReply === undefined ? {} : { onReply: () => { messageActions.onReply?.(); setIsPicking(false) } })}
                                {...(messageActions.onMenuAction === undefined ? {} : { onMenuAction: (id: string) => { messageActions.onMenuAction?.(id); setIsPicking(false) } })}
                            />
                        </OutgoingBubbleContext.Provider>
                    </div>
                )}
                {hasReactions ? <ReactionPill reactions={reactions} labels={reactionLabels} onPress={() => { const emoji = topReaction(reactions); if (emoji !== undefined) react(emoji) }} /> : null}
                {layer}
                {footer == null ? null : <div className="starci-core-message-bubble-footer">{footer}</div>}
            </div>
            {actions == null || actionsPlacement !== "inline" ? null : actionsToolbar}
        </div>
    )
}

/**
 * One message of a conversation. The app owns the thread (order, grouping, day dividers with `Divider label`, scroll with
 * `VerticalScrollRegion`); this owns the anatomy of a single message: avatar column, author line, the bubble face and its
 * actions. Faces follow DNA-COMMON-CHAT-SURFACES: incoming is the flat surface pair (edge line, no shadow) on the thread's `--background`, outgoing the brand
 * fill (the accent pair; inline content inherits its foreground); the corner on
 * the author's side tightens to point at the avatar (RADIUS-3). With `isLoading` it draws inert geometry instead, one bubble or a
 * whole loading thread; with `error` the failure.
 */
const MessageBubbleInner = (props: MessageBubbleProps) => {
    if (props.isLoading === true) {
        if (props.side === undefined) {
            return (
                <div className="starci-core-message-bubble-thread" data-grammar-message-skeleton-thread="true" data-loading="true" aria-busy="true">
                    {THREAD_LINES.map((lines, index) => (
                        <SkeletonBubble key={index} side={index % 2 === 0 ? "incoming" : "outgoing"} hasAvatar={props.hasAvatar === true && index % 2 === 0} lines={lines} />
                    ))}
                </div>
            )
        }
        return <SkeletonBubble side={props.side} hasAvatar={props.hasAvatar === true} />
    }
    if (props.error !== undefined) return <div className="starci-core-message-bubble-thread" data-grammar-message-error="true"><ErrorView error={props.error} /></div>
    return <ResolvedMessageBubble {...props} />
}

/**
 * One message of a conversation. The app owns the thread (order, grouping, day dividers with `Divider label`, scroll with
 * `VerticalScrollRegion`); this owns the anatomy of a single message: avatar column, author line, the bubble face and its
 * actions. Faces follow DNA-COMMON-CHAT-SURFACES: incoming is the flat surface pair (edge line, no shadow) on the thread's `--background`, outgoing the brand
 * fill (the accent pair; inline content inherits its foreground); the corner on
 * the author's side tightens to point at the avatar (RADIUS-3). With `isLoading` it draws inert geometry instead, one bubble or a
 * whole loading thread; with `error` the failure.
 */
export const MessageBubble = withRegionLoading(MessageBubbleInner)
