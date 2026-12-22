"use client"

import { withRegionLoading } from "../../../core/regionScope.js"
import { AgentName } from "../../../core/leaf/AgentName/index.js"
import { Avatar } from "../../../core/leaf/Avatar/index.js"
import { Skeleton } from "../../../core/leaf/Skeleton/index.js"
import type { NoChildren } from "../../../core/tier.js"

export type SpeakerTagProps = NoChildren & {
    /** Who is speaking. It also draws the initials when there is no picture. */
    readonly name: string
    /** The speaker's picture. Omitted, the Avatar draws initials. */
    readonly src?: string
    /** When the run was said, already formatted. */
    readonly time?: string
    /** The speaker is an AI agent: the "AI" Chip follows the name (`AgentName`). */
    readonly isAgent?: boolean
    /** The Chip's word in the app's language; "AI" when omitted. */
    readonly agentLabel?: string
    readonly isLoading?: boolean
}

const SpeakerTagInner = ({ name, src, time, isAgent = false, agentLabel, isLoading = false }: SpeakerTagProps) => (
    <div
        className="starci-offset-pop-speaker"
        data-component="SpeakerTag"
        data-tier="composite"
        data-contract="A11Y-2 STATE-8"
        {...(isLoading ? { "data-grammar-skeleton": "true", "aria-hidden": true } : {})}
    >
        <Avatar name={name} {...(src === undefined ? {} : { src })} {...(isAgent ? { kind: "agent" as const } : {})} isDecorative isLoading={isLoading} />
        {isLoading ? <span className="starci-offset-pop-speaker-skeleton"><Skeleton shape="text" /></span> : (
            <>
                <span className="starci-offset-pop-speaker-name">
                    <AgentName isAgent={isAgent} {...(agentLabel === undefined ? {} : { agentLabel })} name={<span>{name}</span>} />
                </span>
                {time === undefined ? null : <span className="starci-offset-pop-speaker-time">{time}</span>}
            </>
        )}
    </div>
)

/**
 * COMPOSITE - `SpeakerTag` (Offset Pop): the face and name standing under the tail of the last `SpeechBubble` of a run, in place of an avatar column, so the
 * words get the whole width. The reader's own run has none.
 * Contract: A11Y-2 (the face is decorative beside the name), STATE-8 by `isLoading`.
 */
export const SpeakerTag = withRegionLoading(SpeakerTagInner)
