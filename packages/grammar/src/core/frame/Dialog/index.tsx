"use client"

import { LoadingScope } from "../../regionScope.js"
import { Modal as HeroModal } from "@heroui/react"
import { useId, type CSSProperties, type ReactNode } from "react"
import { commitOnEnter } from "../../enterCommit.js"
import { SurfaceNesting } from "../../surfaceContext.js"
import { overlayOpenProps, resolveTriggerlessOpenProps, useOverlayContainer, type OverlayOpenState } from "../../overlayScope.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { Badge } from "../../leaf/Badge/index.js"
import type { BadgeData } from "../../surfaceCardData.js"
import { Stand } from "../../standingContext.js"

export type DialogSize = "sm" | "md" | "lg" | "full"

/**
 * How the dialog is shown. `modal` (default): the dialog above the page, over its backdrop, with focus trapped and page scroll locked. `inline` (0.64.80): the dialog's
 * own look drawn in place, in the flow of the box it stands in, with no backdrop, no portal, no trap and no scroll lock: a picture of a dialog for a demo frame, a reel, a
 * design board or a docs page. Nothing in it dismisses it (there is no Escape and no outside press); a trigger is not drawn.
 */
export type DialogPresentation = "modal" | "inline"

/** Footer content, or a function receiving `close` for actions that should dismiss the dialog. */
export type OverlayFooter = ReactNode | ((close: () => void) => ReactNode)

export type DialogProps = OverlayOpenState & {
    /** Visible heading; it is the dialog's accessible name (`aria-labelledby`). */
    readonly title: string
    /** Supporting sentence under the heading, wired as `aria-describedby`. */
    /** Under the title, the dialog's description: words or a block (a status line, a row); drawn in a `div`, so block content is valid HTML. */
    readonly description?: ReactNode
    readonly children?: ReactNode
    /** The body is still loading: every component in it draws as the geometry of its ready box, inert, with real labels. */
    readonly isLoading?: boolean
    /** The decision, also when the body holds a form: the form carries an `id` and the commit is a `type="submit"` button naming it with `form`. */
    readonly footer?: OverlayFooter
    /**
     * The control that opens the dialog: a Common `Button`/`IconButton` (any React Aria pressable).
     * Omit it and drive `isOpen` for a dialog opened by app state.
     */
    readonly trigger?: ReactNode
    /** Name for the header close button. Omit only when the footer offers its own way out. */
    readonly closeLabel?: string
    readonly size?: DialogSize
    /** The one fact the title carries with it (a draft, a state), after its words. */
    readonly badge?: BadgeData
    /** The head's own controls, before the close: a few that change what the body shows (previous and next, a switch). Acts on the content stay in the `footer`. */
    readonly tools?: ReactNode
    /** `modal` (default) or `inline`, the look in place with no overlay (`DialogPresentation`). `isOpen={false}` draws nothing in either. */
    readonly presentation?: DialogPresentation
    /**
     * Scrubbed entrance progress (`0..1`) for `presentation="inline"` (e.g. a demo reel frame).
     * Clamped to `[0, 1]`. When set, Grammar owns the inline backdrop dimming, dialog opacity and rise/scale transform
     * through `--_dialog-progress`; ignored on `presentation="modal"`.
     */
    readonly progress?: number
    /** Close when the person presses outside the dialog. Default `true`. */
    readonly isDismissable?: boolean
    /** Disable Escape. Default `false`; keep Escape unless leaving would lose unsaved work. */
    readonly isKeyboardDismissDisabled?: boolean
}

/** The close of an inline dialog: it has nothing to dismiss. */
const noop = (): void => undefined

/** Clamps a scrubbed inline progress value into `[0, 1]`. */
const clampProgress = (value: number): number => {
    if (!Number.isFinite(value)) return 0
    return Math.min(1, Math.max(0, value))
}

/**
 * Use when one short task needs nothing from the page behind it; not for a yes or no on a destroying act (`AlertDialog`), a long side task (`Drawer`) or headed steps (a `Page`).
 *
 * FRAME - `Dialog` (modal): a focused task above the page.
 *
 * React Aria owns the behaviour: focus moves into the dialog and is trapped there, Escape and an
 * outside press dismiss it (each can be turned off), page scroll is locked, everything outside is
 * hidden from assistive tech, and focus returns to the trigger on close. The portal lands inside the
 * nearest `.grammar-common-root` (see `useOverlayContainer`), so the family scope still applies.
 * Enter in the dialog's only typed field presses the footer's one primary button, unless it is locked or busy; a `Form` in the body submits itself.
 */
export const Dialog = ({
    title,
    description,
    children,
    isLoading = false,
    footer,
    trigger,
    closeLabel,
    size = "md",
    badge,
    tools,
    presentation = "modal",
    progress,
    isDismissable = true,
    isKeyboardDismissDisabled = false,
    ...openState
}: DialogProps) => {
    const { anchor, container } = useOverlayContainer("Dialog")
    const descriptionId = useId()
    const titleId = useId()

    const badgeNode = badge === undefined ? null : <Badge tone={badge.tone ?? "neutral"}>{badge.label}</Badge>
    const toolsNode = tools === undefined ? null : <div className="starci-core-overlay-tools">{tools}</div>

    if (presentation === "inline") {
        if (openState.isOpen === false) return null
        const panel = (
            <div className="starci-core-dialog-container" data-size={size} data-grammar-dialog-presentation="inline">
                <section
                    data-tier="frame"
                    data-component="Dialog"
                    data-size={size}
                    data-grammar-overlay-surface="dialog"
                    data-grammar-nesting="surface"
                    role="group"
                    aria-labelledby={titleId}
                    {...(description === undefined ? {} : { "aria-describedby": descriptionId })}
                    className="starci-core-dialog"
                >
                    <LoadingScope isLoading={false}><SurfaceNesting host="overlay"><Stand isOnHost isInOverlay isRaised>
                        <header className="starci-core-overlay-header">
                            <div className="starci-core-overlay-heading-group">
                                {badgeNode === null ? <h2 id={titleId} className="starci-core-overlay-title">{title}</h2> : <div className="starci-core-overlay-title-line"><h2 id={titleId} className="starci-core-overlay-title">{title}</h2>{badgeNode}</div>}
                                {description === undefined ? null : <div id={descriptionId} className="starci-core-overlay-description">{description}</div>}
                            </div>
                            {toolsNode}
                            {closeLabel === undefined ? null : <IconButton variant="border" label={closeLabel} onPress={noop} />}
                        </header>
                        {children === undefined ? null : (
                            <div className="starci-core-overlay-body" {...(isLoading ? { "aria-busy": true, "data-grammar-loading-region": "true" } : {})}><LoadingScope isLoading={isLoading}>{children}</LoadingScope></div>
                        )}
                        {footer === undefined ? null : (
                            <footer className="starci-core-overlay-footer">{typeof footer === "function" ? footer(noop) : footer}</footer>
                        )}
                    </Stand></SurfaceNesting></LoadingScope>
                </section>
            </div>
        )
        if (progress === undefined) return panel
        const clamped = clampProgress(progress)
        return (
            <div
                className="starci-core-dialog-inline-stage"
                data-grammar-dialog-presentation="inline"
                data-grammar-dialog-progress={String(clamped)}
                style={{ "--_dialog-progress": String(clamped) } as CSSProperties}
            >
                <div className="starci-core-dialog-inline-backdrop" data-grammar-overlay-backdrop="Dialog" aria-hidden="true" />
                {panel}
            </div>
        )
    }

    const surface = container === null ? null : (
        <HeroModal.Backdrop
            UNSTABLE_portalContainer={container}
            isDismissable={isDismissable}
            isKeyboardDismissDisabled={isKeyboardDismissDisabled}
            data-grammar-overlay-backdrop="Dialog"
            className="starci-core-overlay-backdrop"
            {...resolveTriggerlessOpenProps(trigger, openState)}
        >
            <HeroModal.Container placement="center" size={size} scroll="inside" data-size={size} className="starci-core-dialog-container">
                <HeroModal.Dialog
                    data-tier="frame"
                    data-component="Dialog"
                    data-size={size}
                    data-grammar-overlay-surface="dialog"
                    data-grammar-nesting="surface"
                    {...(description === undefined ? {} : { "aria-describedby": descriptionId })}
                    className="starci-core-dialog"
                >
                    {({ close }) => (
                        <>
                        <LoadingScope isLoading={false}><SurfaceNesting host="overlay"><Stand isOnHost isInOverlay isRaised>
                            <HeroModal.Header className="starci-core-overlay-header">
                                <div className="starci-core-overlay-heading-group">
                                    {badgeNode === null ? <HeroModal.Heading className="starci-core-overlay-title">{title}</HeroModal.Heading> : <div className="starci-core-overlay-title-line"><HeroModal.Heading className="starci-core-overlay-title">{title}</HeroModal.Heading>{badgeNode}</div>}
                                    {description === undefined ? null : (
                                        <div id={descriptionId} className="starci-core-overlay-description">{description}</div>
                                    )}
                                </div>
                                {toolsNode}
                                {closeLabel === undefined ? null : <IconButton variant="border" label={closeLabel} onPress={close} />}
                            </HeroModal.Header>
                            {children === undefined ? null : (
                                <HeroModal.Body className="starci-core-overlay-body" onKeyDown={commitOnEnter} {...(isLoading ? { "aria-busy": true, "data-grammar-loading-region": "true" } : {})}><LoadingScope isLoading={isLoading}>{children}</LoadingScope></HeroModal.Body>
                            )}
                            {footer === undefined ? null : (
                                <HeroModal.Footer className="starci-core-overlay-footer">
                                    {typeof footer === "function" ? footer(close) : footer}
                                </HeroModal.Footer>
                            )}
                        </Stand></SurfaceNesting></LoadingScope>
                        </>
                    )}
                </HeroModal.Dialog>
            </HeroModal.Container>
        </HeroModal.Backdrop>
    )

    // With no trigger there is no `DialogTrigger` root (its PressResponder has no pressable child):
    // the Backdrop, React Aria's `ModalOverlay`, owns the open state itself (see `resolveTriggerlessOpenProps`).
    return trigger === undefined ? (
        <>
            {anchor}
            {surface}
        </>
    ) : (
        <HeroModal {...overlayOpenProps(openState)}>
            {trigger}
            {anchor}
            {surface}
        </HeroModal>
    )
}
