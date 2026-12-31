"use client"

import { useFieldVariant } from "../../collectionItem.js"
import { withRegionLoading } from "../../regionScope.js"
import { InputGroup as HeroInputGroup, Label as HeroLabel, Tooltip as HeroTooltip } from "@heroui/react"
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { useOverlayContainer } from "../../overlayScope.js"
import { FieldSkeletonScope, StaticFieldError, fieldStateAttributes } from "../../leaf/Field/index.js"
import { tooltipContentClassName } from "../../tooltipClassName.js"
import type { NoChildren } from "../../tier.js"
import { HeroCheckCircle, HeroDocumentDuplicate, HeroExclamationCircle } from "../../leaf/Icon/heroicons.js"

type CopyFieldBase = {
    /** The visible accessible name of the value. */
    readonly label: ReactNode
    /** Keeps the label for assistive technology only. */
    readonly isLabelHidden?: boolean
    /** Standing guidance under the control; it joins the value's accessible description. */
    readonly description?: ReactNode
    /** The copy action's accessible name, in the app's language. */
    readonly copyLabel: string
    /** Replaces `copyLabel` on the action and is announced politely for about two seconds after a copy. */
    readonly copiedLabel: string
    /** Shown in the field's error slot and announced when the copy failed (the clipboard refused, or `onCopy` rejected). */
    readonly copyErrorLabel: string
    readonly isDisabled?: boolean
    /** In a `Grid kind="form"` (`FormGrid`): `full` makes the field stand alone on its own row across every column. The control itself ignores it. */
    readonly span?: "full"
    /** Initial unresolved content (contexts/ui/state/loading-real-parts.yaml): the label, the control and the description are inert Skeleton shapes. */
    readonly isLoading?: boolean
}

/** A value shown in full (truncated in the middle when it does not fit) and copied from what it shows. */
export type CopyFieldPlainProps = CopyFieldBase & {
    readonly masked?: false
    readonly value: string
    /** Called with the value after it reached the clipboard. */
    readonly onCopy?: (value: string) => void
}

/**
 * A secret, or a text that holds one: only `onCopy` knows the clear value. It resolves the text to copy (a server reveal may
 * take a moment); the field writes it to the clipboard and keeps no copy of it. A bare secret shows bullets and its last four
 * characters (`lastFour`); a command, a URL or a header that carries the secret shows its own words with the secret hidden by
 * the app (`shown`), so the reader sees what they copy instead of a lone key.
 */
export type CopyFieldMaskedProps = CopyFieldBase & {
    readonly masked: true
    readonly onCopy: () => string | Promise<string>
} & ({
    /** The trailing characters the app may show; only the last four are drawn. */
    readonly lastFour: string
    readonly shown?: never
} | {
    /** The text to draw, its secret already hidden ("curl -H 'Authorization: Bearer ••••4387' …"). Never the clear value. */
    readonly shown: string
    readonly lastFour?: never
})

export type CopyFieldProps = NoChildren & (CopyFieldPlainProps | CopyFieldMaskedProps)

/** The copy action's life: at rest, waiting for `onCopy` or the clipboard, confirmed for a moment, or refused. */
export type CopyFieldState = "idle" | "pending" | "copied" | "failed"

const MASK = "•".repeat(8)
/** A value longer than twice this keeps its last characters in view and gives up the middle when it does not fit. */
const TAIL_LENGTH = 8
const COPIED_MS = 2000

/** The value split for middle truncation: the head shrinks under an ellipsis, the tail never does. Text content stays whole. */
const splitForMiddle = (text: string): readonly [string, string] =>
    text.length > TAIL_LENGTH * 2 ? [text.slice(0, -TAIL_LENGTH), text.slice(-TAIL_LENGTH)] : [text, ""]

/**
 * Writes the text a copy resolves. A pending reveal goes through a `ClipboardItem` built in the press, so a browser that ties
 * clipboard access to the press (Safari) still accepts it; where that is refused the resolved text is written directly.
 */
const writeClipboard = async (text: string | Promise<string>): Promise<void> => {
    const { clipboard } = navigator
    if (typeof text !== "string" && typeof ClipboardItem !== "undefined") {
        try {
            await clipboard.write([new ClipboardItem({ "text/plain": text.then((resolved) => new Blob([resolved], { type: "text/plain" })) })])
            return
        } catch {
            // Fall through: the reveal may still resolve, and writeText is the API every browser takes.
        }
    }
    await clipboard.writeText(await text)
}

/**
 * Skeleton parity (contexts/ui/state/nothing-jumps.yaml): `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 */
const CopyFieldInner = (props: CopyFieldProps) => props.isLoading === true
    ? <FieldSkeletonScope component="CopyField" field={props} control={{ kind: "field" }} />
    : <CopyFieldControl {...props} />

/**
 * A read-only value with its copy action inside the field, at its end: HeroUI's field anatomy (label, the InputGroup frame
 * with the value and a Suffix action, description, error) at the height of every single-line field, so it sits level with
 * Input, Select and NumberField in a row. The value is a read-only textbox named by the label; its text content is the whole
 * value (screen readers read all of it), drawn truncated in the middle when it does not fit, with the full value in a
 * Tooltip on hover and focus. A masked field draws only bullets and the last four characters and has no Tooltip; with `shown`
 * it draws that text as a plain value is drawn, and the Tooltip says the same hidden text.
 */
const CopyFieldControl = (props: CopyFieldProps) => {
    const fieldVariant = useFieldVariant()
    const { label, isLabelHidden = false, description, copyLabel, copiedLabel, copyErrorLabel, isDisabled = false, isLoading = false } = props
    const id = `copy-field${useId().replaceAll(":", "")}`
    const labelId = `${id}-label`
    const descriptionId = description == null ? undefined : `${id}-description`
    const errorId = `${id}-error`
    const [state, setState] = useState<CopyFieldState>("idle")
    const failed = state === "failed" && !isLoading
    const lastFour = props.masked === true ? props.lastFour?.slice(-4) : undefined
    const shown = props.masked !== true ? props.value : props.shown ?? `${MASK}${lastFour ?? ""}`
    const [head, tail] = lastFour === undefined ? splitForMiddle(shown) : [MASK, lastFour] as const
    const headRef = useRef<HTMLSpanElement>(null)
    const [isTruncated, setIsTruncated] = useState(false)
    const { anchor, container } = useOverlayContainer("Tooltip")

    useLayoutEffect(() => {
        const node = headRef.current
        if (node === null) return
        const measure = () => setIsTruncated(node.scrollWidth > node.clientWidth)
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(node)
        return () => observer.disconnect()
    }, [shown])

    useEffect(() => {
        if (state !== "copied") return
        const timer = setTimeout(() => setState("idle"), COPIED_MS)
        return () => clearTimeout(timer)
    }, [state])

    const copy = async () => {
        if (state === "pending") return
        setState("pending")
        try {
            if (props.masked === true) {
                await writeClipboard(props.onCopy())
            } else {
                await writeClipboard(props.value)
                props.onCopy?.(props.value)
            }
            setState("copied")
        } catch {
            setState("failed")
        }
    }

    const describedBy = [descriptionId, failed ? errorId : undefined].filter((part) => part !== undefined).join(" ")
    const actionName = state === "copied" ? copiedLabel : copyLabel
    const Glyph = state === "copied" ? HeroCheckCircle : failed ? HeroExclamationCircle : HeroDocumentDuplicate
    const announcement = state === "copied" ? copiedLabel : failed ? copyErrorLabel : ""
    const showsTooltip = lastFour === undefined && isTruncated && !isLoading

    return (
        <div
            data-tier="branch"
            data-component="CopyField"
            className="starci-core-field starci-core-copy-field"
            data-grammar-copy-masked={props.masked === true ? "true" : "false"}
            data-grammar-copy-state={isLoading ? "idle" : state}
            {...fieldStateAttributes({ isInvalid: failed, isDisabled, isReadOnly: true, isPending: state === "pending" })}
        >
            <HeroLabel
                id={labelId}
                className={isLabelHidden ? "starci-core-field-label starci-core-form-label--screen-reader" : "starci-core-field-label"}
                data-grammar-field-label="true"
            >
                {label}
            </HeroLabel>
            <HeroInputGroup variant={fieldVariant}
                fullWidth
                className="starci-core-copy-field-group"
                data-grammar-field-control="true"
                {...(isDisabled ? { isDisabled: true } : {})}
                {...(failed ? { isInvalid: true } : {})}
            >
                <HeroTooltip isDisabled={!showsTooltip}>
                    <HeroTooltip.Trigger
                        role="textbox"
                        aria-readonly="true"
                        aria-labelledby={labelId}
                        {...(describedBy === "" ? {} : { "aria-describedby": describedBy })}
                        {...(isDisabled ? { "aria-disabled": "true", tabIndex: -1 } : {})}
                        className="starci-core-copy-field-value"
                        data-grammar-copy-value="true"
                        data-grammar-truncated={isTruncated ? "true" : "false"}
                    >
                        <span ref={headRef} className="starci-core-copy-field-head" data-grammar-copy-head="true">{head}</span>
                        {tail === "" ? null : <span className="starci-core-copy-field-tail" data-grammar-copy-tail="true">{tail}</span>}
                    </HeroTooltip.Trigger>
                    {container === null || !showsTooltip ? null : (
                        <HeroTooltip.Content
                            UNSTABLE_portalContainer={container}
                            placement="top"
                            className={`${tooltipContentClassName} starci-core-copy-field-tooltip`}
                            data-grammar-tooltip="true"
                            data-grammar-tooltip-content="true"
                            data-grammar-copy-full-value="true"
                        >
                            {shown}
                        </HeroTooltip.Content>
                    )}
                </HeroTooltip>
                <HeroInputGroup.Suffix className="starci-core-input-actions">
                    <button
                        type="button"
                        aria-label={actionName}
                        disabled={isDisabled}
                        {...(failed ? { "aria-describedby": errorId } : {})}
                        {...(state === "pending" ? { "aria-busy": true } : {})}
                        data-copied={state === "copied" ? "true" : "false"}
                        data-grammar-copy-action="true"
                        {...(failed ? { "data-grammar-copy-failed": "true" } : {})}
                        className="starci-core-field-action starci-core-input-copy"
                        onClick={() => void copy()}
                    >
                        <Glyph aria-hidden="true" className="starci-core-field-action-icon" />
                    </button>
                </HeroInputGroup.Suffix>
            </HeroInputGroup>
            {descriptionId === undefined ? null : (
                <span id={descriptionId} className="starci-core-field-description" data-grammar-field-description="true">{description}</span>
            )}
            {failed ? <StaticFieldError id={errorId}>{copyErrorLabel}</StaticFieldError> : null}
            <span className="starci-core-input-live" role="status" aria-live="polite">{announcement}</span>
            {anchor}
        </div>
    )
}

/**
 * Skeleton parity (contexts/ui/state/nothing-jumps.yaml): `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 */
export const CopyField = withRegionLoading(CopyFieldInner)
