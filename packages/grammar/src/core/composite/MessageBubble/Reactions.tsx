"use client"

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

/** The six reactions of the picker, in order. */
export const REACTION_EMOJI = ["❤️", "👍", "😆", "😮", "😢", "😡"] as const

/**
 * One emoji on a message: `count` is everyone's total, `mine` is what the viewer sent (`true` is one, a number is how many
 * times; as in many chat apps, the same person may tap many times and the count grows). Pure presentation: the app persists.
 */
export type MessageReaction = {
    readonly emoji: string
    readonly count: number
    readonly mine: boolean | number
}

export const mineCount = (reaction: MessageReaction): number => (typeof reaction.mine === "number" ? reaction.mine : reaction.mine ? 1 : 0)

/** The viewer's top reaction (most sent by the viewer), else the most used one. */
export const topReaction = (reactions: ReadonlyArray<MessageReaction>): string | undefined => {
    const mine = reactions.filter((reaction) => mineCount(reaction) > 0).sort((a, b) => mineCount(b) - mineCount(a))
    return (mine[0] ?? [...reactions].sort((a, b) => b.count - a.count)[0])?.emoji
}

const defaultPillLabel = (summary: string, mine: number): string => (mine > 0 ? `${summary}, you reacted ${mine}` : summary)

type ReactionPillProps = {
    readonly reactions: ReadonlyArray<MessageReaction>
    readonly onPress: () => void
}

/** The pill that overlaps the bubble's bottom corner: up to three emoji (most used first) and the total; pressing it adds one more of the viewer's top reaction. */
export const ReactionPill = ({ reactions, onPress }: ReactionPillProps) => {
    const ordered = [...reactions].filter((reaction) => reaction.count > 0).sort((a, b) => b.count - a.count)
    if (ordered.length === 0) return null
    const total = ordered.reduce((sum, reaction) => sum + reaction.count, 0)
    const shown = ordered.slice(0, 3).map((reaction) => reaction.emoji)
    const mine = reactions.reduce((sum, reaction) => sum + mineCount(reaction), 0)
    return (
        <button type="button" className="starci-core-reaction-pill" aria-label={defaultPillLabel(`${shown.join(" ")} ${total}`, mine)} data-grammar-reaction-pill="true" data-grammar-reaction-mine={mine > 0 ? "true" : "false"} onClick={onPress}>
            <span aria-hidden="true" className="starci-core-reaction-pill-emoji">{shown.join("")}</span>
            <span aria-hidden="true" className="starci-core-reaction-pill-count">{total}</span>
        </button>
    )
}

type Burst = { readonly id: number, readonly emoji: string, readonly drift: number, readonly turn: number }

/** The floating emoji of the burst effect (about 1s, rises and fades; transform and opacity only). None under `prefers-reduced-motion`. */
export const useReactionBursts = (): { readonly layer: ReactNode, readonly burst: (emoji: string) => void } => {
    const [bursts, setBursts] = useState<ReadonlyArray<Burst>>([])
    const next = useRef(0)
    const mounted = useRef(true)
    useEffect(() => () => { mounted.current = false }, [])
    const burst = useCallback((emoji: string) => {
        if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
        const id = next.current++
        setBursts((current) => [...current.slice(-11), { id, emoji, drift: Math.round((Math.random() - 0.5) * 56), turn: Math.round((Math.random() - 0.5) * 36) }])
    }, [])
    const done = (id: number) => { if (mounted.current) setBursts((current) => current.filter((item) => item.id !== id)) }
    const layer = (
        <span className="starci-core-reaction-burst-layer" aria-hidden="true" data-grammar-reaction-burst-layer="true">
            {bursts.map((item) => (
                <span key={item.id} className="starci-core-reaction-burst" style={{ "--starci-reaction-drift": `${item.drift}px`, "--starci-reaction-turn": `${item.turn}deg` } as CSSProperties} onAnimationEnd={() => done(item.id)}>{item.emoji}</span>
            ))}
        </span>
    )
    return { layer, burst }
}
