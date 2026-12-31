"use client"

import type { ReactNode } from "react"
import { Badge } from "../Badge/index.js"
import { Text } from "../Text/index.js"
import { BadgeHostContext } from "../../badgeHostContext.js"
import type { NoChildren } from "../../tier.js"

export type AgentNameProps = NoChildren & {
    /** The name, as the slot draws it (a title, a heading, the sender's name). */
    readonly name: ReactNode
    /** The name belongs to an AI agent: a small neutral "AI" Chip follows it. Without it the name is drawn alone. */
    readonly isAgent?: boolean
    /** The Chip's word, in the app's language; "AI" when omitted. */
    readonly agentLabel?: string
    /** Where the word is a trait repeated down a list (a sender line in a thread): the same word as quiet text, no Chip. */
    readonly isPlain?: boolean
}

/**
 * A name and, for an agent, the small neutral "AI" Chip right after it (the badge belongs after the name, never on the avatar). The one place the
 * Chip is placed: a slot that names someone takes `isAgent` and draws this, so an app never places the Chip by hand.
 * Use when a slot names somebody who may be an AI agent; not for a mark beside the name: `Avatar` instead.
 */
export const AgentName = ({ name, isAgent = false, agentLabel = "AI", isPlain = false }: AgentNameProps) => isAgent ? (
    <span className="starci-core-agent-name" data-component="AgentName" data-tier="leaf" data-grammar-agent="true">
        {name}
        {isPlain ? <Text as="span" role="caption" tone="muted">{agentLabel}</Text> : (
            <BadgeHostContext.Provider value="agent-name">
                <Badge>{agentLabel}</Badge>
            </BadgeHostContext.Provider>
        )}
    </span>
) : <>{name}</>
