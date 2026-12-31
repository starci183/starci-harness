"use client"

import { textLength } from "../../textMeasure.js"
import { AlertDialog as HeroAlertDialog } from "@heroui/react"
import type { GlyphName } from "../../leaf/Icon/glyphs.js"
import { inlineGlyph } from "../../leaf/Icon/inline.js"
import { useEffect, useId, useRef, type ReactNode } from "react"
import type { PresentationState } from "../../../common/state.js"
import { useAct, type ActOutcome } from "../../actOutcome.js"
import { SurfaceNesting } from "../../surfaceContext.js"
import { overlayOpenProps, resolveTriggerlessOpenProps, useOverlayContainer, vendorStatusFor, type OverlayOpenState } from "../../overlayScope.js"
import { Button } from "../../leaf/Button/index.js"
import { Stand } from "../../standingContext.js"

/** The glyph of the question's tone, as an `Alert` of that tone draws it. */
const TONE_GLYPH: Readonly<Record<PresentationState, GlyphName>> = { informative: "info", affirmative: "success", cautionary: "warning", negative: "danger", pending: "info", neutral: "info", unavailable: "info" }

export type AlertDialogProps = OverlayOpenState & {
    /** The question being confirmed; the dialog's accessible name. */
    readonly title: string
    /** The consequence, wired as `aria-describedby`. */
    readonly description?: ReactNode
    readonly children?: ReactNode
    /**
     * Meaning of the decision. `negative` marks a destructive confirm (danger-toned action);
     * anything else confirms with the family decision accent. Default `negative`.
     */
    readonly tone?: PresentationState
    readonly confirmLabel: string
    readonly cancelLabel: string
    /**
     * Runs the act and answers how it ended: "done" closes the question; "refused" keeps it open, with what was typed in it, so the person can try
     * again or cancel; a rejected promise is a refusal. The confirm is pending until the answer comes. The app says why in a toast.
     */
    readonly onConfirm: () => Promise<ActOutcome>
    readonly onCancel?: () => void
    /**
     * The confirm stays disabled until a gate in the body is met (typing the name of what is deleted). Cancel always works.
     */
    readonly isConfirmDisabled?: boolean
    /** A Common `Button` (any React Aria pressable) that opens the confirmation. */
    readonly trigger?: ReactNode
    /** Escape cancels by default; disable only when cancelling would itself be unsafe. */
    readonly isKeyboardDismissDisabled?: boolean
}

/** The characters two buttons may hold together on the one line of a small dialog; longer pairs stand one over the other, both at the full width. */
const FOOTER_LINE = 34

const stacksFooter = (...labels: ReadonlyArray<string>) => labels.reduce((sum, label) => sum + textLength(label), 0) > FOOTER_LINE

/** Holds the safe (cancel) action and takes initial focus when the dialog opens (WAI-ARIA APG). */
const SafeAction = ({ children }: { readonly children: ReactNode }) => {
    const ref = useRef<HTMLSpanElement>(null)
    useEffect(() => {
        ref.current?.querySelector<HTMLElement>("button, a[href]")?.focus()
    }, [])
    return <span ref={ref} data-grammar-overlay-action="cancel">{children}</span>
}

/**
 * Use when a press deletes stored data, cannot be undone or reaches many people at once; not when it is harmless or undone: do it and tell the result, or it takes fields: `Dialog`.
 *
 * FRAME - `AlertDialog`: an interrupting confirmation (`role="alertdialog"`).
 *
 * Dismiss rules differ from `Dialog` on purpose: an outside press never dismisses (the decision must
 * be explicit), Escape cancels, and the cancel action is first in focus order so initial focus lands
 * on the safe choice. Focus trap/return, scroll lock and the scoped portal are the `Dialog` rules.
 */
export const AlertDialog = ({
    title,
    description,
    children,
    tone = "negative",
    confirmLabel,
    cancelLabel,
    onConfirm,
    onCancel,
    isConfirmDisabled = false,
    trigger,
    isKeyboardDismissDisabled = false,
    ...openState
}: AlertDialogProps) => {
    const { anchor, container } = useOverlayContainer("AlertDialog")
    const descriptionId = useId()
    const { isRunning: pending, run } = useAct()
    const confirmedRef = useRef(false)
    const onOpenChange = (isOpen: boolean) => {
        if (isOpen) confirmedRef.current = false
        else if (confirmedRef.current) confirmedRef.current = false
        else onCancel?.()
        openState.onOpenChange?.(isOpen)
    }

    const openProps = overlayOpenProps({ ...openState, onOpenChange })
    const surface = container === null ? null : (
        <HeroAlertDialog.Backdrop
            UNSTABLE_portalContainer={container}
            isDismissable={false}
            isKeyboardDismissDisabled={isKeyboardDismissDisabled || pending}
            data-grammar-overlay-backdrop="AlertDialog"
            className="starci-core-overlay-backdrop"
            {...resolveTriggerlessOpenProps(trigger, { ...openState, onOpenChange })}
        >
            <HeroAlertDialog.Container placement="center" size="sm" data-size="sm" className="starci-core-dialog-container">
                <HeroAlertDialog.Dialog
                    data-tier="frame"
                    data-component="AlertDialog"
                    data-grammar-tone={tone}
                    data-grammar-overlay-surface="dialog"
                    data-grammar-nesting="surface"
                    {...(description === undefined ? {} : { "aria-describedby": descriptionId })}
                    className="starci-core-dialog starci-core-alert-dialog"
                >
                    {({ close }) => {
                        const confirm = () => {
                            run(onConfirm(), {
                                onDone: () => {
                                    confirmedRef.current = true
                                    close()
                                },
                            })
                        }
                        return (
                            <>
                            <SurfaceNesting host="overlay"><Stand isOnHost isInOverlay isRaised>
                                <HeroAlertDialog.Header className="starci-core-overlay-header">
                                    <HeroAlertDialog.Icon status={vendorStatusFor(tone)} className="starci-core-alert-dialog-icon">{inlineGlyph(TONE_GLYPH[tone], {}, "row")}</HeroAlertDialog.Icon>
                                    <div className="starci-core-overlay-heading-group">
                                        <HeroAlertDialog.Heading className="starci-core-overlay-title">{title}</HeroAlertDialog.Heading>
                                        {description === undefined ? null : (
                                            <div id={descriptionId} className="starci-core-overlay-description">{description}</div>
                                        )}
                                    </div>
                                </HeroAlertDialog.Header>
                                {children === undefined || children === null || typeof children === "boolean" || children === "" ? null : (
                                    <HeroAlertDialog.Body className="starci-core-overlay-body">{children}</HeroAlertDialog.Body>
                                )}
                                <HeroAlertDialog.Footer className="starci-core-overlay-footer" {...(stacksFooter(cancelLabel, confirmLabel) ? { "data-grammar-footer-stack": "true" } : {})}>
                                    <SafeAction>
                                        <Button variant="border" isDisabled={pending} onPress={close}>{cancelLabel}</Button>
                                    </SafeAction>
                                    <span data-grammar-overlay-action="confirm" data-grammar-tone={tone}>
                                        {tone === "negative"
                                            ? <Button variant="danger" isPending={pending} isDisabled={isConfirmDisabled} onPress={confirm}>{confirmLabel}</Button>
                                            : <Button variant="primary" isPending={pending} isDisabled={isConfirmDisabled} onPress={confirm}>{confirmLabel}</Button>}
                                    </span>
                                </HeroAlertDialog.Footer>
                            </Stand></SurfaceNesting>
                            </>
                        )
                    }}
                </HeroAlertDialog.Dialog>
            </HeroAlertDialog.Container>
        </HeroAlertDialog.Backdrop>
    )

    // With no trigger there is no `DialogTrigger` root (its PressResponder has no pressable child):
    // the Backdrop, React Aria's `ModalOverlay`, owns the open state itself (see `resolveTriggerlessOpenProps`).
    return trigger === undefined ? (
        <>
            {anchor}
            {surface}
        </>
    ) : (
        <HeroAlertDialog {...openProps}>
            {trigger}
            {anchor}
            {surface}
        </HeroAlertDialog>
    )
}
