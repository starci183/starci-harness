import type { ReactNode } from "react"
import { Button } from "../../../core/leaf/Button/index.js"
import { Heading } from "../../../core/leaf/Heading/index.js"
import { Text } from "../../../core/leaf/Text/index.js"
import type { NoChildren } from "../../../core/tier.js"

/** What a press does: a command (`onAction`) or a destination (`href`, an anchor). Exactly one of the two. */
export type TicketAction = { readonly label: string } & (
    | { readonly onAction: () => void; readonly href?: never }
    | { readonly href: string; readonly onAction?: never }
)

/** The words on the face of a ticket: what is entered, without the way in. */
export type TicketFacts = {
    /** The name of the thing to enter (a lesson, a round, a booking). It names the ticket. */
    readonly title: string
    /** One line of facts under the name (how long, how much is left). */
    readonly meta: string
    /** Its place in a sequence, drawn large at the end of the face. */
    readonly number?: number
    /** A short line over the name ("Now learning"). */
    readonly kicker?: string
}

export type TicketProps = NoChildren & TicketFacts & {
    /** The one way in. On a used ticket it stands on the torn stub as a second-rank button ("Review"). */
    readonly action: TicketAction
    /** The ticket has been entered: the stub is torn off and the face is stamped. */
    readonly isUsed?: boolean
    /** Unresolved: the same ticket as a dashed outline. */
    readonly isLoading?: boolean
    /** Default: `{ used: "Done" }`. */
    readonly labels?: { readonly used?: string }
}

/** The two teeth lines where a stub came off: decoration only, stretched across the paper. */
const TornEdge = () => (
    <svg aria-hidden="true" focusable="false" className="starci-offset-pop-ticket-torn" viewBox="0 0 120 8" preserveAspectRatio="none">
        <path d="M0 0L4 6L8 0L12 6L16 0L20 6L24 0L28 6L32 0L36 6L40 0L44 6L48 0L52 6L56 0L60 6L64 0L68 6L72 0L76 6L80 0L84 6L88 0L92 6L96 0L100 6L104 0L108 6L112 0L116 6L120 0" vectorEffect="non-scaling-stroke" />
    </svg>
)

/** The paper both `Ticket` and `FinishScreen` draw: a face and a stub, joined by a perforation or torn apart. Not exported from the family entry. */
export const TicketPaper = ({ facts, stub, isUsed, isLoading = false, usedLabel }: {
    readonly facts: TicketFacts
    /** What stands on the stub; `null` draws no stub (it was torn off and kept). */
    readonly stub: ReactNode
    readonly isUsed: boolean
    readonly isLoading?: boolean
    readonly usedLabel: string
}) => (
    <article
        data-tier="composite"
        data-component="Ticket"
        data-grammar-ticket={isLoading ? "loading" : isUsed ? "used" : "ready"}
        aria-label={facts.title}
        {...(isLoading ? { "aria-busy": true } : {})}
        className="starci-offset-pop-ticket"
    >
        <div className="starci-offset-pop-ticket-face">
            <div className="starci-offset-pop-ticket-copy">
                {facts.kicker === undefined ? null : <Text role="body" tone="muted" isLoading={isLoading}>{facts.kicker}</Text>}
                <Heading level={2} isLoading={isLoading}>{facts.title}</Heading>
                <Text role="body" tone="muted" isLoading={isLoading}>{facts.meta}</Text>
            </div>
            {isUsed && !isLoading ? (
                <span className="starci-offset-pop-ticket-stamp" data-grammar-ticket-stamp="true">{usedLabel}</span>
            ) : facts.number === undefined ? null : (
                <span className="starci-offset-pop-ticket-number">{isLoading ? null : facts.number}</span>
            )}
            {isUsed && !isLoading ? <TornEdge /> : null}
        </div>
        {stub === null ? null : (
            <div className="starci-offset-pop-ticket-stub">
                {isUsed && !isLoading ? <TornEdge /> : null}
                {stub}
            </div>
        )}
    </article>
)

/**
 * COMPOSITE - `Ticket` (Offset Pop): something the reader can enter, with a stub that carries the one way in; once entered the stub is torn off and the
 * face is stamped. Keep at most one unused ticket on a screen.
 * Use when the reader goes into it (a lesson, a round, a booking) and no `Journey` on the screen leads there; not for what is only read: words on the
 * ground, or `SurfaceCard`.
 */
export const Ticket = ({ title, meta, number, kicker, action, isUsed = false, isLoading = false, labels }: TicketProps) => {
    const variant = isUsed ? "border" : "primary"
    return (
        <TicketPaper
            facts={{ title, meta, ...(number === undefined ? {} : { number }), ...(kicker === undefined ? {} : { kicker }) }}
            isUsed={isUsed}
            isLoading={isLoading}
            usedLabel={labels?.used ?? "Done"}
            stub={action.href === undefined
                ? <Button variant={variant} size="lg" width="fill" isLoading={isLoading} onPress={action.onAction}>{action.label}</Button>
                : <Button variant={variant} size="lg" width="fill" isLoading={isLoading} href={action.href}>{action.label}</Button>}
        />
    )
}
