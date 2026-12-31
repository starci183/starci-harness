import { Button } from "../../../core/leaf/Button/index.js"
import { Heading } from "../../../core/leaf/Heading/index.js"
import { Text } from "../../../core/leaf/Text/index.js"
import type { NoChildren } from "../../../core/tier.js"
import { StickerSheet, type StickerAlbumProps } from "../StickerAlbum/index.js"
import { TicketPaper, type TicketAction, type TicketFacts } from "../Ticket/index.js"

export type FinishScreenProps = NoChildren & {
    /** What was finished, said once as the screen's heading. */
    readonly title: string
    /** The ticket that was entered: it is stamped and its stub torn off. */
    readonly ticket: TicketFacts
    /** The chapter's album. */
    readonly album?: Pick<StickerAlbumProps, "items" | "earned" | "label" | "labels">
    /** The sticker earned by this lesson: it lands after the stub is torn. An id of `album.items`. */
    readonly earnedId?: string
    /** One line on the torn stub, what the reader takes along ("13 days in a row."). Left out, the stub is gone and only the torn edge is left. */
    readonly note?: string
    /** The way on. */
    readonly primaryAction: TicketAction
    /** The way out ("Tomorrow"). */
    readonly secondaryAction?: TicketAction
    /** Default: `{ used: "Done" }`. */
    readonly labels?: { readonly used?: string }
}

const Action = ({ action, variant }: { readonly action: TicketAction; readonly variant: "primary" | "border" }) => action.href === undefined
    ? <Button variant={variant} size={variant === "primary" ? "lg" : "md"} width="fill" onPress={action.onAction}>{action.label}</Button>
    : <Button variant={variant} size={variant === "primary" ? "lg" : "md"} width="fill" href={action.href}>{action.label}</Button>

/**
 * COMPOSITE - `FinishScreen` (Offset Pop): the end of what was entered by a `Ticket`, on a screen of its own with no navigation. The ticket is stamped,
 * its stub tears off and the sticker lands, one after the other within 1.8 s. The buttons answer from the first frame; reduced motion shows the last
 * frame at once, and no fact lives in the motion alone.
 * Use when a lesson or a round has just ended; not after a payment or a sent form, which had no ticket: a `Section` with the facts and one next `Button`.
 */
export const FinishScreen = ({ title, ticket, album, earnedId, note, primaryAction, secondaryAction, labels }: FinishScreenProps) => {
    if (earnedId !== undefined && album !== undefined && !album.items.some((item) => item.id === earnedId) && process.env.NODE_ENV !== "production") {
        throw new Error(`FinishScreen earnedId "${earnedId}" is not a sticker of the album given.`)
    }
    const earned = album === undefined ? [] : earnedId === undefined || album.earned.includes(earnedId) ? album.earned : [...album.earned, earnedId]
    return (
        <div data-tier="composite" data-component="FinishScreen" className="starci-offset-pop-finish">
            <div className="starci-offset-pop-finish-title"><Heading level={1} scale="display">{title}</Heading></div>
            <TicketPaper facts={ticket} stub={note === undefined ? null : <div className="starci-offset-pop-finish-note"><Text role="body">{note}</Text></div>} isUsed usedLabel={labels?.used ?? "Done"} />
            {album === undefined ? null : <StickerSheet {...album} earned={earned} {...(earnedId === undefined ? {} : { landingId: earnedId })} />}
            <div className="starci-offset-pop-finish-actions">
                <Action action={primaryAction} variant="primary" />
                {secondaryAction === undefined ? null : <Action action={secondaryAction} variant="border" />}
            </div>
        </div>
    )
}
