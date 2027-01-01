"use client"

import {
    FieldDescription,
    FieldSkeletonScope,
    StaticFieldError,
    fieldStateAttributes,
    isFieldInvalid,
    type FieldControlProps,
} from "../../leaf/Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import { useCallback, useId, useRef } from "react"
import { InputOTP, Label as HeroLabel, REGEXP_ONLY_DIGITS } from "@heroui/react"
import { horizontalScrollRegionClassName } from "../../classNames.js"
import { HorizontalScrollFrame } from "../../HorizontalScrollFrame.js"
import type { NoChildren } from "../../tier.js"

/** The field contract every control shares; a code is never read only, so that one state is not taken. */
export type OtpInputProps = NoChildren & Omit<FieldControlProps, "isReadOnly" | "name"> & {
    readonly id: string
    readonly name: string
    readonly defaultValue?: string
    /** The code the app holds: `""` empties the cells (a wrong code, a new one sent). With it, `onValueChange` must write it back. */
    readonly value?: string
    readonly onValueChange?: (value: string) => void
    /** Puts the cursor in the first empty cell when the field mounts (a page or a dialog whose one job is the code). */
    readonly autoFocus?: boolean
    /** Unresolved: the label, the control and the description are inert Skeleton shapes; a loading region is inherited. */
    readonly isLoading?: boolean
}

const LENGTH = 6

/**
 * A code is pasted as it was written in the message: "123 456", "123-456". The vendor cuts a paste to the cells only after this, so what is no digit goes first. Words with no digit
 * in them are handed on as they are, and the vendor's pattern refuses them.
 */
const digitsOf = (pasted: string): string => {
    const digits = pasted.replace(/\D/g, "")
    return digits === "" ? pasted : digits
}

/**
 * The cells are a `role="group"` named by the label, and the one real `<input>` under them carries the same name, the description and the error. The strip scrolls only the cells,
 * which the focused input already reaches, so it adds no Tab stop.
 */
const OtpInputControl = ({
    id, name, label, isLabelHidden, description, errorMessage, isInvalid, isRequired, isDisabled, defaultValue, value, onValueChange, autoFocus = false,
}: Omit<OtpInputProps, "isLoading">) => {
    const regionRef = useRef<HTMLDivElement>(null)
    const labelId = useId()
    const invalid = isFieldInvalid({ isInvalid, errorMessage })
    const descriptionId = description == null ? undefined : `${id}-description`
    const errorId = errorMessage == null ? undefined : `${id}-error`
    const describedBy = [descriptionId, errorId].filter((part) => part !== undefined).join(" ")
    const onChange = useCallback((nextValue: string) => {
        onValueChange?.(nextValue)
        window.requestAnimationFrame(() => {
            const slots = regionRef.current?.querySelectorAll<HTMLElement>("[data-slot='input-otp-slot']")
            if (!slots?.length) return
            const activeIndex = Math.min(nextValue.length, slots.length - 1)
            slots.item(activeIndex).scrollIntoView({ block: "nearest", inline: "nearest" })
        })
    }, [onValueChange])

    return (
        <div
            className="starci-core-field starci-core-otp-field"
            data-component="OtpInput"
            data-tier="branch"
            {...fieldStateAttributes({ isInvalid: invalid, isDisabled, isRequired })}
        >
            <HeroLabel
                className={isLabelHidden === true ? "starci-core-field-label starci-core-form-label--screen-reader" : "starci-core-field-label"}
                data-grammar-field-label="true"
                htmlFor={id}
                id={labelId}
                {...(isRequired === true ? { isRequired: true } : {})}
            >
                {label}
            </HeroLabel>
            <div className="starci-core-otp-control" data-grammar-field-control="true">
                <HorizontalScrollFrame
                    ref={regionRef}
                    className={horizontalScrollRegionClassName}
                    data-grammar-overflow="always"
                    hideScrollBar
                    orientation="horizontal"
                    scrollPreviousLabel="Scroll left"
                    scrollNextLabel="Scroll right"
                    role="group"
                    aria-labelledby={labelId}
                >
                    <InputOTP
                        id={id}
                        name={name}
                        maxLength={LENGTH}
                        pattern={REGEXP_ONLY_DIGITS}
                        pasteTransformer={digitsOf}
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        isDisabled={isDisabled === true}
                        isInvalid={invalid}
                        aria-labelledby={labelId}
                        {...(value === undefined ? defaultValue === undefined ? {} : { defaultValue } : { value })}
                        {...(describedBy === "" ? {} : { "aria-describedby": describedBy })}
                        {...(invalid ? { "aria-invalid": true } : {})}
                        {...(isRequired === true ? { required: true } : {})}
                        {...(autoFocus ? { autoFocus: true } : {})}
                        onChange={onChange}
                    >
                        <InputOTP.Group>
                            {Array.from({ length: LENGTH }, (_, index) => (
                                <InputOTP.Slot key={index} index={index} />
                            ))}
                        </InputOTP.Group>
                    </InputOTP>
                </HorizontalScrollFrame>
            </div>
            {descriptionId === undefined ? null : <FieldDescription id={descriptionId}>{description}</FieldDescription>}
            {errorId === undefined ? null : <StaticFieldError id={errorId}>{errorMessage}</StaticFieldError>}
        </div>
    )
}

const OtpInputRegion = ({ isLoading = false, ...props }: OtpInputProps) => isLoading
    ? <FieldSkeletonScope component="OtpInput" field={props} control={{ kind: "marks", count: LENGTH }} />
    : <OtpInputControl {...props} />

/** Use for the short code just sent to the reader; not another number: `NumberField`; a code of another length: `Input kind="code"`. */
export const OtpInput = withRegionLoading(OtpInputRegion)
