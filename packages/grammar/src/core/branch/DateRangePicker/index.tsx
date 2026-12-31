"use client"

import { useFieldVariant } from "../../collectionItem.js"
import { FieldSkeletonScope } from "../../leaf/Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import {
    DateField as HeroDateField,
    DateRangePicker as HeroDateRangePicker,
    type DateValue,
    type RangeValue,
} from "@heroui/react"
import { HeroCalendarDays } from "../../leaf/Icon/heroicons.js"
import { Icon } from "../../leaf/Icon/index.js"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    useGrammarPortal,
    vendorFieldProps,
    type FieldControlProps,
} from "../../leaf/Field/index.js"
import { DateSegments, type DateGranularity } from "../../leaf/DateField/index.js"
import { PickerRangeCalendar } from "../DatePicker/index.js"
import type { NoChildren } from "../../tier.js"

export type DateRangeValue = RangeValue<DateValue>

export type DateRangePickerProps = NoChildren & Omit<FieldControlProps, "name"> & {
    /** Unresolved: the label, the control and the description are inert Skeleton shapes; a loading region is inherited. */
    readonly isLoading?: boolean
    readonly value?: DateRangeValue | null
    readonly defaultValue?: DateRangeValue | null
    readonly onValueChange?: (value: DateRangeValue | null) => void
    readonly minValue?: DateValue
    readonly maxValue?: DateValue
    readonly isDateUnavailable?: (date: DateValue) => boolean
    /** Lets a range span unavailable days; by default such a range is invalid. */
    readonly allowsNonContiguousRanges?: boolean
    readonly granularity?: DateGranularity
    /** Form names for the two ends of the range. */
    readonly startName?: string
    readonly endName?: string
}

/*
 * Consumer hook: `starci-core-date-picker` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/*
 * Consumer hooks: `starci-core-date-popover`, `starci-core-date-suffix` name HeroUI parts whose
 * vendor paint Common leaves as it is. No shipped sheet paints them; the Grammar name lets a
 * consumer or family select those parts without reaching for vendor class names.
 */

/** A start and an end date, typed in two segment groups or picked as a span on a month grid. */
const DateRangePickerControl = ({
    value,
    defaultValue,
    onValueChange,
    minValue,
    maxValue,
    isDateUnavailable,
    allowsNonContiguousRanges = false,
    granularity = "day",
    startName,
    endName,
    ...field
}: Omit<DateRangePickerProps, "isLoading">) => {
    const fieldVariant = useFieldVariant()
    const { anchor, portalProps } = useGrammarPortal()
    return (
        <HeroDateRangePicker
            data-tier="branch"
            data-component="DateRangePicker"
            className="starci-core-field starci-core-date-picker"
            {...vendorFieldProps(field)}
            isReadOnly={field.isReadOnly === true}
            granularity={granularity}
            allowsNonContiguousRanges={allowsNonContiguousRanges}
            {...(value === undefined ? defaultValue === undefined ? {} : { defaultValue } : { value })}
            {...(onValueChange === undefined ? {} : { onChange: onValueChange })}
            {...(minValue === undefined ? {} : { minValue })}
            {...(maxValue === undefined ? {} : { maxValue })}
            {...(isDateUnavailable === undefined ? {} : { isDateUnavailable })}
            {...(startName === undefined ? {} : { startName })}
            {...(endName === undefined ? {} : { endName })}
        >
            {anchor}
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <HeroDateField.Group variant={fieldVariant} className="starci-core-date-group" data-grammar-field-control="true">
                <DateSegments slot="start" />
                <HeroDateRangePicker.RangeSeparator className="starci-core-date-range-separator" />
                <DateSegments slot="end" />
                <HeroDateField.Suffix className="starci-core-date-suffix">
                    <HeroDateRangePicker.Trigger className="starci-core-date-trigger">
                        <HeroDateRangePicker.TriggerIndicator><Icon source={HeroCalendarDays} usage="control" /></HeroDateRangePicker.TriggerIndicator>
                    </HeroDateRangePicker.Trigger>
                </HeroDateField.Suffix>
            </HeroDateField.Group>
            <FieldDescription>{field.description}</FieldDescription>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
            <HeroDateRangePicker.Popover className="starci-core-date-popover" data-grammar-popover="DateRangePicker" {...portalProps}>
                <PickerRangeCalendar />
            </HeroDateRangePicker.Popover>
        </HeroDateRangePicker>
    )
}

/** A start and an end date, typed in two segment groups or picked as a span on a month grid. */
const DateRangePickerRegion = ({ isLoading = false, ...props }: DateRangePickerProps) => isLoading
    ? <FieldSkeletonScope component="DateRangePicker" field={props} control={{ kind: "field" }} />
    : <DateRangePickerControl {...props} />

/** Use for a first and a last day; not two `DatePicker`s, which can end before they start. */
export const DateRangePicker = withRegionLoading(DateRangePickerRegion)
