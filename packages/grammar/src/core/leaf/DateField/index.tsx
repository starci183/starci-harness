"use client"

import { useFieldVariant } from "../../collectionItem.js"
import { FieldSkeletonScope } from "../Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import { DateField as HeroDateField, type DateValue } from "@heroui/react"
import { useLocale } from "react-aria-components"
import type { ReactNode } from "react"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    isFieldInvalid,
    vendorFieldProps,
    type FieldControlProps,
} from "../Field/index.js"
import type { NoChildren } from "../../tier.js"

export type DateGranularity = "day" | "hour" | "minute" | "second"

export type DateFieldProps = NoChildren & FieldControlProps & {
    /** Unresolved: the label, the control and the description are inert Skeleton shapes; a loading region is inherited. */
    readonly isLoading?: boolean
    readonly value?: DateValue | null
    readonly defaultValue?: DateValue | null
    readonly onValueChange?: (value: DateValue | null) => void
    readonly minValue?: DateValue
    readonly maxValue?: DateValue
    /** Smallest editable unit. `day` is a date; finer units add a time. */
    readonly granularity?: DateGranularity
}

// The vendor's own date-group slot classes. `DateField.Group` would stamp them from its context; the
// standalone box below renders without that Group (see DateFieldBox), so it names them itself.
const DATE_GROUP_CLASS = "date-input-group date-input-group--primary date-input-group--full-width starci-core-date-group"
const DATE_INPUT_CLASS = "date-input-group__input starci-core-date-input"
const DATE_SEGMENT_CLASS = "date-input-group__segment starci-core-date-segment"

/** What an empty segment says in a language the vendor has no words for (it falls back to the English "dd / mm / yyyy"). */
const SEGMENT_WORDS: Readonly<Record<string, Readonly<Partial<Record<string, string>>>>> = { vi: { day: "ngày", month: "tháng", year: "năm" } }

/** The segmented date input (each part a spinbutton) shared by DateField, TimeField and the pickers. */
export const DateSegments = ({ slot }: { readonly slot?: "start" | "end" }) => {
    const { locale } = useLocale()
    const words = SEGMENT_WORDS[locale.split("-")[0] ?? ""]
    return (
        <HeroDateField.Input className={DATE_INPUT_CLASS} {...(slot === undefined ? {} : { slot })}>
            {(segment) => {
                const word = segment.isPlaceholder ? words?.[segment.type] : undefined
                return <HeroDateField.Segment segment={word === undefined ? segment : { ...segment, text: word, placeholder: word }} className={DATE_SEGMENT_CLASS} />
            }}
        </HeroDateField.Input>
    )
}

/**
 * The field box around a standalone date or time input. A plain element with the vendor's group
 * paint, NOT the vendor `Group`: the date input already renders the one labelled `role="group"`,
 * and a second vendor Group would take the same id and name from the field context. It wears the vendor's secondary class where fields do.
 */
export const DateFieldBox = ({ children, isInvalid, isDisabled }: {
    readonly children: ReactNode
    readonly isInvalid: boolean
    readonly isDisabled: boolean
}) => {
    const variant = useFieldVariant()
    return (
    <div
        className={variant === "secondary" ? DATE_GROUP_CLASS.replace("date-input-group--primary", "date-input-group--secondary") : DATE_GROUP_CLASS}
        data-slot="date-input-group"
        data-grammar-field-control="true"
        {...(isInvalid ? { "data-invalid": "true" } : {})}
        {...(isDisabled ? { "data-disabled": "true" } : {})}
    >
        {children}
    </div>
    )
}

/*
 * Consumer hook: `starci-core-date-field` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/*
 * Consumer hooks: `starci-core-date-segment` names a HeroUI part whose vendor paint Common leaves
 * as it is. No shipped sheet paints it; the Grammar name lets a consumer or family select that part
 * without reaching for vendor class names.
 */

/**
 * A typed date: locale-ordered segments that each take digits and arrow keys, the vendor's. Values
 * are `@internationalized/date` objects (the vendor's `DateValue`), never ambiguous strings.
 */
const DateFieldControl = ({
    value,
    defaultValue,
    onValueChange,
    minValue,
    maxValue,
    granularity = "day",
    ...field
}: Omit<DateFieldProps, "isLoading">) => {
    return (
        <HeroDateField
            data-tier="leaf"
            data-component="DateField"
            className="starci-core-field starci-core-date-field"
            fullWidth
            {...vendorFieldProps(field)}
            isReadOnly={field.isReadOnly === true}
            granularity={granularity}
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
        </HeroDateField>
    )
}

/**
 * A typed date: locale-ordered segments that each take digits and arrow keys, the vendor's. Values
 * are `@internationalized/date` objects (the vendor's `DateValue`), never ambiguous strings.
 */
const DateFieldRegion = ({ isLoading = false, ...props }: DateFieldProps) => isLoading
    ? <FieldSkeletonScope component="DateField" field={props} control={{ kind: "field" }} />
    : <DateFieldControl {...props} />

/** Use when the reader knows the date by heart or reads it off a paper; not when weekdays or free days decide: `DatePicker` or `Calendar`. */
export const DateField = withRegionLoading(DateFieldRegion)
