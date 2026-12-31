"use client"

import { FieldSkeletonScope } from "../Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import { TimeField as HeroTimeField, type TimeValue } from "@heroui/react"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    isFieldInvalid,
    vendorFieldProps,
    type FieldControlProps,
} from "../Field/index.js"
import { DateFieldBox, DateSegments } from "../DateField/index.js"
import type { NoChildren } from "../../tier.js"

export type TimeFieldProps = NoChildren & FieldControlProps & {
    /** Unresolved: the label, the control and the description are inert Skeleton shapes; a loading region is inherited. */
    readonly isLoading?: boolean
    readonly value?: TimeValue | null
    readonly defaultValue?: TimeValue | null
    readonly onValueChange?: (value: TimeValue | null) => void
    readonly minValue?: TimeValue
    readonly maxValue?: TimeValue
    readonly granularity?: "hour" | "minute" | "second"
    /** Forces 12- or 24-hour display; the locale decides by default. */
    readonly hourCycle?: 12 | 24
}

/*
 * Consumer hook: `starci-core-time-field` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/** A typed time of day in locale-ordered spinbutton segments. */
const TimeFieldControl = ({
    value,
    defaultValue,
    onValueChange,
    minValue,
    maxValue,
    granularity = "minute",
    hourCycle,
    ...field
}: Omit<TimeFieldProps, "isLoading">) => {
    return (
        <HeroTimeField
            data-tier="leaf"
            data-component="TimeField"
            className="starci-core-field starci-core-time-field"
            fullWidth
            {...vendorFieldProps(field)}
            isReadOnly={field.isReadOnly === true}
            granularity={granularity}
            {...(hourCycle === undefined ? {} : { hourCycle })}
            {...(value === undefined ? defaultValue === undefined ? {} : { defaultValue } : { value })}
            {...(onValueChange === undefined ? {} : { onChange: onValueChange })}
            {...(minValue === undefined ? {} : { minValue })}
            {...(maxValue === undefined ? {} : { maxValue })}
        >
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <DateFieldBox isInvalid={isFieldInvalid(field)} isDisabled={field.isDisabled === true}>
                <DateSegments />
            </DateFieldBox>
            <FieldDescription>{field.description}</FieldDescription>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
        </HeroTimeField>
    )
}

/** A typed time of day in locale-ordered spinbutton segments. */
const TimeFieldRegion = ({ isLoading = false, ...props }: TimeFieldProps) => isLoading
    ? <FieldSkeletonScope component="TimeField" field={props} control={{ kind: "field" }} />
    : <TimeFieldControl {...props} />

/** Use when any time of day may be given; not when only some times are offered: `Select` or `RadioGroup`. */
export const TimeField = withRegionLoading(TimeFieldRegion)
