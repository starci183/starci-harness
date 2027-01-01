"use client"

import { FieldSkeletonScope } from "../../leaf/Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import { useId } from "react"
import { InputOTP, Label as HeroLabel, REGEXP_ONLY_DIGITS } from "@heroui/react"
import type { NoChildren } from "../../tier.js"

export type OtpInputProps = NoChildren & {
    /** In a `Grid kind="form"` (`FormGrid`): `full` makes the field stand alone on its own row across every column. The control itself ignores it. */
    readonly span?: "full"
    /** Unresolved: the label, the control and the description are inert Skeleton shapes; a loading region is inherited. */
    readonly isLoading?: boolean
    readonly id: string
    readonly name: string
    /**
     * Visible name of the code, e.g. "Verification code". It is drawn above the slots as a
     * `<label for={id}>` and names both the slot group (`role="group"`) and the one real input.
     */
    readonly label?: string
    /** Keep `label` as the accessible name but hide the drawn text. */
    readonly isLabelHidden?: boolean
    /** Id of an app-owned element (a Field label, a heading) that names the code instead of `label`. */
    readonly labelledBy?: string
    readonly defaultValue?: string
    readonly isDisabled?: boolean
    readonly isInvalid?: boolean
    readonly describedBy?: string
    readonly onValueChange?: (value: string) => void
}

/**
 * Own the conventional six-digit OTP control.
 *
 * The slot strip is a `role="group"` named by `label` (or `labelledBy`), and the single hidden
 * `<input>` that receives the code carries the same name, so the control is announced as, e.g.,
 * "Verification code, group" and "Verification code, edit text". The slots never scroll: in a
 * column under their 268 they give way together, so the whole code is in view while it is typed.
 */
const OtpInputControl = (props: Omit<OtpInputProps, "isLoading">) => {
    const generatedLabelId = useId()
    const labelId = props.label === undefined ? props.labelledBy : generatedLabelId
    const control = (
        <div
            className="starci-core-otp-control"
            {...(props.label === undefined ? { "data-component": "OtpInput", "data-tier": "branch" } : {})}
            {...(labelId === undefined ? {} : { role: "group", "aria-labelledby": labelId })}
        >
            <InputOTP
                id={props.id}
                name={props.name}
                maxLength={6}
                pattern={REGEXP_ONLY_DIGITS}
                autoComplete="one-time-code"
                inputMode="numeric"
                defaultValue={props.defaultValue}
                isDisabled={props.isDisabled === true}
                isInvalid={props.isInvalid === true}
                aria-invalid={props.isInvalid === true ? true : undefined}
                aria-describedby={props.describedBy}
                {...(labelId === undefined ? {} : { "aria-labelledby": labelId })}
                onChange={(nextValue) => props.onValueChange?.(nextValue)}
            >
                <InputOTP.Group>
                    {Array.from({ length: 6 }, (_, index) => (
                        <InputOTP.Slot key={index} index={index} />
                    ))}
                </InputOTP.Group>
            </InputOTP>
        </div>
    )

    if (props.label === undefined) return control
    return (
        <div className="starci-core-otp-field" data-grammar-otp-field="true" data-component="OtpInput" data-tier="branch">
            <HeroLabel
                className={props.isLabelHidden === true ? "starci-core-visually-hidden" : "starci-core-otp-label"}
                htmlFor={props.id}
                id={labelId}
            >
                {props.label}
            </HeroLabel>
            {control}
        </div>
    )
}

/**
 * Own the conventional six-digit OTP control.
 *
 * The slot strip is a `role="group"` named by `label` (or `labelledBy`), and the single hidden
 * `<input>` that receives the code carries the same name, so the control is announced as, e.g.,
 * "Verification code, group" and "Verification code, edit text". The slots never scroll: in a
 * column under their 268 they give way together, so the whole code is in view while it is typed.
 */
const OtpInputRegion = ({ isLoading = false, ...props }: OtpInputProps) => isLoading
    ? <FieldSkeletonScope component="OtpInput" field={props} control={{ kind: "marks", count: 6 }} />
    : <OtpInputControl {...props} />

/** Use for the short code just sent to the reader; not another number: `NumberField`; a code of another length: `Input kind="code"`. */
export const OtpInput = withRegionLoading(OtpInputRegion)
