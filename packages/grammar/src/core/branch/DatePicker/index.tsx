"use client"

import { useFieldVariant } from "../../collectionItem.js"
import { FieldSkeletonScope } from "../../leaf/Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import {
    Calendar as HeroCalendar,
    DateField as HeroDateField,
    DatePicker as HeroDatePicker,
    RangeCalendar as HeroRangeCalendar,
    type DateValue,
} from "@heroui/react"
import { HeroCalendarDays } from "../../leaf/Icon/heroicons.js"
import { Icon } from "../../leaf/Icon/index.js"
import { inlineGlyph } from "../../leaf/Icon/inline.js"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    useGrammarPortal,
    vendorFieldProps,
    type FieldControlProps,
} from "../../leaf/Field/index.js"
import { DateSegments, type DateGranularity } from "../../leaf/DateField/index.js"
import type { NoChildren } from "../../tier.js"

export type DatePickerProps = NoChildren & FieldControlProps & {
    /** Unresolved: the label, the control and the description are inert Skeleton shapes; a loading region is inherited. */
    readonly isLoading?: boolean
    readonly value?: DateValue | null
    readonly defaultValue?: DateValue | null
    readonly onValueChange?: (value: DateValue | null) => void
    readonly minValue?: DateValue
    readonly maxValue?: DateValue
    /** Days the reader may not pick; they stay visible and are announced unavailable. */
    readonly isDateUnavailable?: (date: DateValue) => boolean
    readonly granularity?: DateGranularity
}

/** Month grid used by DatePicker: heading, previous/next, and the day grid (arrow-key navigable). */
export const PickerCalendar = () => (
    <HeroCalendar className="starci-core-calendar" data-grammar-calendar="single">
        <HeroCalendar.Header className="starci-core-calendar-header">
            <HeroCalendar.NavButton slot="previous" className="starci-core-calendar-nav">{inlineGlyph("chevron-start")}</HeroCalendar.NavButton>
            <HeroCalendar.Heading className="starci-core-calendar-heading" />
            <HeroCalendar.NavButton slot="next" className="starci-core-calendar-nav">{inlineGlyph("chevron-end")}</HeroCalendar.NavButton>
        </HeroCalendar.Header>
        <HeroCalendar.Grid className="starci-core-calendar-grid">
            <HeroCalendar.GridHeader>{(day) => <HeroCalendar.HeaderCell>{day}</HeroCalendar.HeaderCell>}</HeroCalendar.GridHeader>
            <HeroCalendar.GridBody>{(date) => <HeroCalendar.Cell date={date} className="starci-core-calendar-cell" data-grammar-calendar-cell="true" />}</HeroCalendar.GridBody>
        </HeroCalendar.Grid>
    </HeroCalendar>
)

/** Month grid used by DateRangePicker: the same anatomy, selecting a start and an end. */
export const PickerRangeCalendar = () => (
    <HeroRangeCalendar className="starci-core-calendar" data-grammar-calendar="range">
        <HeroRangeCalendar.Header className="starci-core-calendar-header">
            <HeroRangeCalendar.NavButton slot="previous" className="starci-core-calendar-nav">{inlineGlyph("chevron-start")}</HeroRangeCalendar.NavButton>
            <HeroRangeCalendar.Heading className="starci-core-calendar-heading" />
            <HeroRangeCalendar.NavButton slot="next" className="starci-core-calendar-nav">{inlineGlyph("chevron-end")}</HeroRangeCalendar.NavButton>
        </HeroRangeCalendar.Header>
        <HeroRangeCalendar.Grid className="starci-core-calendar-grid">
            <HeroRangeCalendar.GridHeader>{(day) => <HeroRangeCalendar.HeaderCell>{day}</HeroRangeCalendar.HeaderCell>}</HeroRangeCalendar.GridHeader>
            <HeroRangeCalendar.GridBody>{(date) => <HeroRangeCalendar.Cell date={date} className="starci-core-calendar-cell" data-grammar-calendar-cell="true" />}</HeroRangeCalendar.GridBody>
        </HeroRangeCalendar.Grid>
    </HeroRangeCalendar>
)

/*
 * Consumer hook: `starci-core-date-picker` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/*
 * Consumer hooks: `starci-core-date-popover`, `starci-core-date-suffix`,
 * `starci-core-calendar-heading`, `starci-core-calendar-grid` name HeroUI parts whose vendor paint
 * Common leaves as it is. No shipped sheet paints them; the Grammar name lets a consumer or family
 * select those parts without reaching for vendor class names.
 */

/**
 * A date typed in segments or picked from a month grid in a popover. The trigger is a named button,
 * the popover is a dialog that traps and returns focus, and the grid is the vendor's.
 */
const DatePickerControl = ({
    value,
    defaultValue,
    onValueChange,
    minValue,
    maxValue,
    isDateUnavailable,
    granularity = "day",
    ...field
}: Omit<DatePickerProps, "isLoading">) => {
    const fieldVariant = useFieldVariant()
    const { anchor, portalProps } = useGrammarPortal()
    return (
        <HeroDatePicker
            data-tier="branch"
            data-component="DatePicker"
            className="starci-core-field starci-core-date-picker"
            {...vendorFieldProps(field)}
            isReadOnly={field.isReadOnly === true}
            granularity={granularity}
            {...(value === undefined ? defaultValue === undefined ? {} : { defaultValue } : { value })}
            {...(onValueChange === undefined ? {} : { onChange: onValueChange })}
            {...(minValue === undefined ? {} : { minValue })}
            {...(maxValue === undefined ? {} : { maxValue })}
            {...(isDateUnavailable === undefined ? {} : { isDateUnavailable })}
        >
            {anchor}
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <HeroDateField.Group variant={fieldVariant} className="starci-core-date-group" data-grammar-field-control="true">
                <DateSegments />
                <HeroDateField.Suffix className="starci-core-date-suffix">
                    <HeroDatePicker.Trigger className="starci-core-date-trigger">
                        <HeroDatePicker.TriggerIndicator><Icon source={HeroCalendarDays} usage="control" /></HeroDatePicker.TriggerIndicator>
                    </HeroDatePicker.Trigger>
                </HeroDateField.Suffix>
            </HeroDateField.Group>
            <FieldDescription>{field.description}</FieldDescription>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
            <HeroDatePicker.Popover className="starci-core-date-popover" data-grammar-popover="DatePicker" {...portalProps}>
                <PickerCalendar />
            </HeroDatePicker.Popover>
        </HeroDatePicker>
    )
}

/**
 * A date typed in segments or picked from a month grid in a popover. The trigger is a named button,
 * the popover is a dialog that traps and returns focus, and the grid is the vendor's.
 */
const DatePickerRegion = ({ isLoading = false, ...props }: DatePickerProps) => isLoading
    ? <FieldSkeletonScope component="DatePicker" field={props} control={{ kind: "field" }} />
    : <DatePickerControl {...props} />

/** Use for one day, with or without its time; not for a span: `DateRangePicker`; a date known by heart: `DateField`. */
export const DatePicker = withRegionLoading(DatePickerRegion)
