"use client"

import type { ReactNode } from "react"
import { StatusDot, type StatusDotTone } from "../../leaf/StatusDot/index.js"
import { Text } from "../../leaf/Text/index.js"
import { DescriptionList, type DescriptionListItem } from "../DescriptionList/index.js"
import type { CardKey, CardKeyboardData } from "../CardKeyboard/index.js"
import { MessageBubble, type MessageBubbleGroupPosition, type MessageBubbleMeasure, type MessageReaction, type MessageReactionLabels } from "../MessageBubble/index.js"
import type { NoChildren } from "../../tier.js"

/**
 * One action of a message card, drawn as a key of the card's keyboard (0.64.16, `CardKeyboard`). `primary` (at most one) stands first, filled; `neutral` (default)
 * actions follow as plain keys; `open` leads somewhere ("Open ..."): a plain key ending in Grammar's arrow, always last. Give `onPress` or `href`.
 */
export type MessageCardAction = {
    readonly id: string
    readonly label: string
    readonly kind?: "primary" | "neutral" | "open"
    readonly onPress?: () => void
    readonly href?: string
    readonly isPending?: boolean
}

type MessageCardBody =
    | { readonly body?: ReactNode, readonly details?: undefined }
    | { readonly body?: undefined, readonly details: ReadonlyArray<DescriptionListItem> }

export type MessageCardProps = NoChildren & MessageCardBody & {
    /** Who wrote it, above the card (as `MessageBubble author`). */
    readonly author?: ReactNode
    /** An `Avatar` or `IconTile` at the start of the card. */
    readonly avatar?: ReactNode
    readonly title: string
    /** One muted line under the title (0.64.16): who or what the card is from ("Duyệt bài · Agent Nội dung"). */
    readonly subtitle?: string
    /** The status beside the title: one `Badge`. */
    readonly chip?: ReactNode
    /**
     * A REAL state as a small dot before the title (0.60.0): the tone and the state in words (the dot's name and tooltip), for a card whose subject is in a state
     * (overdue, cancelled, paused, failed). A card that only informs has none: a dot never decorates.
     */
    readonly status?: { readonly tone: StatusDotTone; readonly label: string }
    /** `compact` (0.60.0): the notification card of a chat frame, a tighter inset and gap than the default card. */
    readonly density?: "default" | "compact"
    /** The card's keyboard: rows of up to three keys running edge to edge of the card, the primary first, an `open` action last. */
    readonly actions?: ReadonlyArray<MessageCardAction>
    /** The meta line under the card, muted at xs ("Sales · 04:38"). */
    readonly meta?: string
    /** The card's widest reach; `standard` (40rem or 85%) when omitted, `wide` (70%) for a chat stack that uses it. */
    readonly measure?: MessageBubbleMeasure
    readonly id?: string
    /** As `MessageBubble groupPosition`. */
    readonly groupPosition?: MessageBubbleGroupPosition
    /** As `MessageBubble reactions`, `onReact`, `onReply`, `onShare` and `reactionLabels`: the same lifted card, pill and toolbar. */
    readonly reactions?: ReadonlyArray<MessageReaction>
    readonly onReact?: (emoji: string) => void
    readonly onReply?: () => void
    readonly onShare?: () => void
    readonly reactionLabels?: MessageReactionLabels
}

const ORDER = { primary: 0, neutral: 1, open: 2 } as const

const KEY_KIND = { primary: "primary", neutral: "plain", open: "plain" } as const

/** The actions as the card's keyboard: in order (primary, neutral, open), three keys to a row. */
const keyboardOf = (actions: ReadonlyArray<MessageCardAction>, label: string): CardKeyboardData => ({
    kind: "rows",
    label,
    rows: [actions.map((action): CardKey => ({
        id: action.id,
        label: action.label,
        kind: KEY_KIND[action.kind ?? "neutral"],
        ...(action.kind === "open" ? { opens: true } : {}),
        ...(action.href === undefined ? (action.onPress === undefined ? {} : { onPress: action.onPress }) : { href: action.href }),
        ...(action.isPending === undefined ? {} : { isPending: action.isPending }),
    }))],
})

/**
 * An agent's rich message as data: `MessageBubble content="card"` with a fixed order, the title with its chip, then the body (or a
 * nested key/value list through `details`), then the meta line at xs, then the actions as the card's keyboard (`CardKeyboard`: rows of up to
 * three keys edge to edge of the card, primary first, an `open` action with the arrow last). The card is capped at the bubble's measure with the avatar at the start; its content column fills the card (a nested
 * list or a composer in `body` spans it), so an app needs no CSS of its own. Its face is the flat surface (the 1px edge line, no shadow) on the thread;
 * the replies it offers are `Section kind="list" layout="suggestions"` in `body` (flat rows, a pressable plain-text row per reply).
 */
export const MessageCard = ({ author, avatar, title, subtitle, chip, status, density = "default", body, details, actions, meta, measure, id, groupPosition, reactions, onReact, onReply, onShare, reactionLabels }: MessageCardProps) => {
    const ordered = actions === undefined ? [] : [...actions].sort((a, b) => ORDER[a.kind ?? "neutral"] - ORDER[b.kind ?? "neutral"])
    return (
        <MessageBubble
            content="card"
            {...(id === undefined ? {} : { id })}
            {...(author === undefined ? {} : { author })}
            {...(avatar === undefined ? {} : { avatar })}
            {...(measure === undefined ? {} : { measure })}
            {...(groupPosition === undefined ? {} : { groupPosition })}
            {...(reactions === undefined ? {} : { reactions })}
            {...(onReact === undefined ? {} : { onReact })}
            {...(onReply === undefined ? {} : { onReply })}
            {...(onShare === undefined ? {} : { onShare })}
            {...(reactionLabels === undefined ? {} : { reactionLabels })}
            {...(ordered.length === 0 ? {} : { keyboard: keyboardOf(ordered, title) })}
            body={
                <div className="starci-core-message-card" data-component="MessageCard" data-tier="composite" data-contract="GAP-2 PADDING-4" data-grammar-message-card-density={density}>
                    <div className="starci-core-message-card-head">
                        {status === undefined ? null : <StatusDot tone={status.tone} aria-label={status.label} size="sm" />}
                        <Text role="label.item" overflow="truncate">{title}</Text>
                        {chip}
                    </div>
                    {subtitle === undefined || subtitle.trim() === "" ? null : <Text role="caption">{subtitle}</Text>}
                    {body == null ? null : <div className="starci-core-message-card-body">{body}</div>}
                    {details === undefined ? null : <DescriptionList items={details} density="compact" layout="columns" />}
                    {meta === undefined ? null : <Text role="caption">{meta}</Text>}
                </div>
            }
        />
    )
}
