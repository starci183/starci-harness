"use client"
import type { ReactNode } from "react"
import { usePaneHost } from "../../paneContext.js"
import { keepUnit } from "../../textMeasure.js"

/** `narrow` shows the bar below 48rem only (the page header carries the command at wider widths); `always` at every width. */
export type PinnedActionBarVisibility = "narrow" | "always"

type PinnedActionBarBase = {
    /** Accessible name of the bar (`role="group"`), e.g. the command's purpose. */
    readonly label: string
    /** Default `narrow`. */
    readonly visibility?: PinnedActionBarVisibility
}

/** The one page command: a single `Button` (normally `variant="primary"`, `width="fill"`). */
type SingleCommandBar = PinnedActionBarBase & {
    readonly children: ReactNode
    readonly summary?: never
    readonly total?: never
    readonly dismiss?: never
    readonly commit?: never
}

/** What the reader is about to pay or commit to: a word and the amount, already formatted. */
export type PinnedActionBarTotal = {
    /** What the amount is, e.g. "Total". */
    readonly label: string
    /** The amount in the app's format, e.g. "15.833.232 ₫". */
    readonly amount: string
}

/**
 * A summary with up to two actions. `summary` is text or a node (a selection count, a total, unsaved changes);
 * `dismiss` is the secondary action (a `Button` with `variant="border"`) and `commit` the primary one
 * (a `Button` with `variant="primary"`). The dismiss action sits before the commit action. Two quiet actions are two Buttons in one fragment
 * (`dismiss={<><Button>Send back</Button><Button>Edit</Button></>}`), never a `Cluster`: on a phone the summary then has its own line and the three share the next.
 */
type SummaryBar = PinnedActionBarBase & {
    readonly children?: never
    readonly summary: ReactNode
    readonly total?: never
    readonly dismiss?: ReactNode
    readonly commit?: ReactNode
}

/** A total with up to two actions: the bar draws the amount as its strongest words, so an app never picks a type for it. */
type TotalBar = PinnedActionBarBase & {
    readonly children?: never
    readonly summary?: never
    readonly total: PinnedActionBarTotal
    readonly dismiss?: ReactNode
    readonly commit?: ReactNode
}

export type PinnedActionBarProps = SingleCommandBar | SummaryBar | TotalBar

/**
 * The page's primary command pinned to the bottom edge on a narrow screen, in thumb reach (contexts/ui/judge/ux/thumb.yaml):
 * sticky at the bottom of its scroll container, on the ground it stands on (its family's: `contexts/grammar/<family>/look/nav.pinned.yaml`) behind a 1px `--separator` top hairline
 * (contexts/ui/structure/surface/line.yaml), inset 0.75rem above and below and 1rem at the sides (none in a page body, whose gutter it already has, so its command lines up with the content) - plus the device's bottom safe-area
 * inset. As the `footer` of a `Pane` it takes the pane's own inset; in Core what scrolls under it fades and no line parts it from the pane. It holds one Button, or a summary (or a `total`, its amount in full ink) beside up to two Buttons (dismiss, then commit); it is not
 * navigation. Hidden at 48rem and wider unless `visibility="always"`, so the same
 * command is shown once per viewport (contexts/ui/structure/width/one-branch.yaml).
 */
export const PinnedActionBar = (props: PinnedActionBarProps) => {
    const { label, visibility = "narrow" } = props
    const atPaneFoot = usePaneHost() === "pane-footer"
    const summary = props.total === undefined ? props.summary : (
        <dl className="starci-core-pinned-action-bar-total" data-grammar-pinned-total="true">
            <dt>{props.total.label}</dt>
            <dd>{keepUnit(props.total.amount)}</dd>
        </dl>
    )
    const hasSummary = summary !== undefined
    return (
        <div
            aria-label={label}
            className="starci-core-pinned-action-bar"
            data-component="PinnedActionBar"
            data-grammar-bottom-chrome="true"
            data-grammar-pane-host={atPaneFoot ? "pane-footer" : undefined}
            data-grammar-pinned-visibility={visibility}
            data-grammar-pinned-layout={hasSummary ? "summary" : "command"}
            data-tier="frame"
            role="group"
        >
            {hasSummary ? (
                <>
                    <div className="starci-core-pinned-action-bar-summary" data-grammar-pinned-summary="true">{summary}</div>
                    <div className="starci-core-pinned-action-bar-actions" data-grammar-pinned-actions="true">
                        {props.dismiss}
                        {props.commit}
                    </div>
                </>
            ) : props.children}
        </div>
    )
}
