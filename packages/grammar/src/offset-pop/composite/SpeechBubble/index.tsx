"use client"

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react"
import { withRegionLoading } from "../../../core/regionScope.js"
import { OutgoingBubbleContext } from "../../../core/outgoingBubbleContext.js"
import { Skeleton } from "../../../core/leaf/Skeleton/index.js"
import { TypingDots } from "../../../core/leaf/TypingDots/index.js"
import { VisuallyHidden } from "../../../core/leaf/VisuallyHidden/index.js"
import { MessageStatus, type MessageStatusProps } from "../../../core/composite/MessageStatus/index.js"
import { ReactionPill, topReaction, type MessageReaction } from "../../../core/composite/MessageBubble/Reactions.js"
import type { NoChildren } from "../../../core/tier.js"
import { observeBox } from "./observe.js"
import { speechPath, type SpeechVoice } from "./path.js"

export type { SpeechVoice } from "./path.js"

/** The longest `text` that is still shouted; a longer one, or one with a line break, is drawn as said. A burst around a paragraph is hard to read. */
export const SHOUT_MAX_LENGTH = 40

/** The words Grammar says to assistive technology before a bubble whose voice only its shape shows. */
export type SpeechBubbleLabels = {
    /** Default "shouts". */
    readonly shout?: string
    /** Default "whispers". */
    readonly whisper?: string
}

/** Who the bubble belongs to and what hangs on it, whatever the voice. */
type SpeechBubbleFrame = {
    /** `start` (default): someone else, the tail points to the start side. `end`: the reader's own words, on the accent. */
    readonly side?: "start" | "end"
    /** The bubble is the last of its speaker's run, so it carries the tail a `SpeakerTag` stands under. Default true. */
    readonly hasTail?: boolean
    /** The message has just arrived: its outline lands once. A thread that opens sets it on nothing. */
    readonly isNew?: boolean
}

type SpeechBubbleExtras = {
    /** The emoji on the message, drawn as one sticker over the bubble's corner. */
    readonly reactions?: ReadonlyArray<MessageReaction>
    /** A press on the sticker adds one more of the viewer's top reaction. Omitted, the sticker is read-only. */
    readonly onReact?: (emoji: string) => void
    /** The delivery or read state under the bubble (`MessageStatus`). */
    readonly status?: MessageStatusProps
    readonly labels?: SpeechBubbleLabels
}

type SpeechBubbleSpoken = SpeechBubbleFrame & SpeechBubbleExtras & {
    readonly isLoading?: false
    /** `say` (default), `shout` (good news, at most `SHOUT_MAX_LENGTH` characters) or `whisper` (only a look: nothing is sent differently). */
    readonly voice?: Exclude<SpeechVoice, "think">
    readonly typingLabel?: never
} & (
    | { /** The words. Line breaks are kept. */ readonly text: string; readonly body?: never }
    | { /** Short inline content (words with `Code`, a strong word, a `Link`, `MessageMarkdown`) when a string cannot say it. Long content is `Narration`. */ readonly body: ReactNode; readonly text?: never }
)

/** The cloud: someone is writing. It never holds words. */
type SpeechBubbleThinking = SpeechBubbleFrame & {
    readonly isLoading?: false
    readonly voice: "think"
    /** Who is writing ("Lan đang soạn tin"), announced once. */
    readonly typingLabel: string
    readonly text?: never
    readonly body?: never
    readonly reactions?: never
    readonly onReact?: never
    readonly status?: never
    readonly labels?: never
}

/** A message not read yet: the bubble's shape, dashed. */
type SpeechBubbleLoading = SpeechBubbleFrame & {
    readonly isLoading: true
    readonly voice?: SpeechVoice
    readonly text?: never
    readonly body?: never
    readonly typingLabel?: never
    readonly reactions?: never
    readonly onReact?: never
    readonly status?: never
    readonly labels?: never
}

export type SpeechBubbleProps = NoChildren & (SpeechBubbleSpoken | SpeechBubbleThinking | SpeechBubbleLoading)

/** Before the first measure (and on the server) CSS draws a plain outlined box of the same size; after it the path is the outline. */
const useOutline = (voice: SpeechVoice, side: "start" | "end", hasTail: boolean) => {
    const box = useRef<HTMLDivElement>(null)
    const useSafeLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect
    useSafeLayoutEffect(() => {
        const element = box.current
        if (element === null) return undefined
        return observeBox(element, (width, height) => {
            if (width === 0 || height === 0) return
            const path = speechPath(voice, width, height, side, hasTail)
            element.querySelectorAll(":scope > svg > path").forEach((node) => node.setAttribute("d", path))
            element.setAttribute("data-grammar-measured", "true")
        })
    }, [voice, side, hasTail])
    return box
}

const SpeechBubbleInner = (props: SpeechBubbleProps) => {
    const { side = "start", hasTail = true, isNew = false } = props
    const isLoading = props.isLoading === true
    const text = props.text
    const asked: SpeechVoice = props.voice ?? "say"
    const voice: SpeechVoice = asked === "shout" && text !== undefined && (text.length > SHOUT_MAX_LENGTH || text.includes("\n")) ? "say" : asked
    const box = useOutline(voice, side, hasTail)
    const reactions = props.reactions?.filter((reaction) => reaction.count > 0) ?? []
    const prefix = voice === "shout" ? props.labels?.shout ?? "shouts" : voice === "whisper" ? props.labels?.whisper ?? "whispers" : undefined
    const onReact = props.onReact
    return (
        <div
            className="starci-offset-pop-speech"
            data-component="SpeechBubble"
            data-tier="composite"
            data-contract="A11Y-2 STATE-8"
            data-grammar-voice={voice}
            data-grammar-side={side}
            data-grammar-tail={hasTail ? "true" : "false"}
            {...(isNew ? { "data-grammar-new": "true" } : {})}
            {...(isLoading ? { "data-grammar-skeleton": "true", "aria-hidden": true } : {})}
        >
            <div className="starci-offset-pop-speech-bubble" ref={box}>
                <svg aria-hidden="true" focusable="false" className="starci-offset-pop-speech-outline">
                    <path className="starci-offset-pop-speech-shade" />
                    <path className="starci-offset-pop-speech-shape" />
                </svg>
                <OutgoingBubbleContext.Provider value={{ onAccent: side === "end" && voice === "say", isPicking: false }}>
                    <div className="starci-offset-pop-speech-content">
                        {prefix === undefined ? null : <VisuallyHidden>{`${prefix}: `}</VisuallyHidden>}
                        {isLoading ? <Skeleton shape="text" lines={2} /> : props.voice === "think" ? <TypingDots label={props.typingLabel} /> : props.body ?? text}
                    </div>
                </OutgoingBubbleContext.Provider>
                {reactions.length === 0 ? null : (
                    <div className="starci-offset-pop-speech-reactions" {...(onReact === undefined ? { inert: true, "data-grammar-read-only": "true" } : {})}>
                        <ReactionPill reactions={reactions} onPress={() => { const emoji = topReaction(reactions); if (emoji !== undefined) onReact?.(emoji) }} />
                    </div>
                )}
            </div>
            {reactions.length === 0 || onReact !== undefined ? null : (
                <VisuallyHidden>{reactions.map((reaction) => `${reaction.emoji} ${reaction.count}`).join(", ")}</VisuallyHidden>
            )}
            {props.status === undefined ? null : <MessageStatus {...props.status} />}
        </div>
    )
}

/**
 * COMPOSITE - `SpeechBubble` (Offset Pop): one short message as a comic bubble. The voice is its shape (`say` round with a curved tail, `think` a cloud
 * with two small bubbles, `shout` a spiky burst, `whisper` a dashed edge with no shadow), the side says who, and the tail is part of the outline. Long or
 * structured content does not go in: `splitSpeech` keeps its first sentence here and sends the rest to `Narration`.
 * Contract: A11Y-2 (the outline is decorative; a voice carried by shape is also said), STATE-8 by `isLoading`.
 */
export const SpeechBubble = withRegionLoading(SpeechBubbleInner)
