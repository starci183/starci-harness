"use client"

import { FieldSkeletonScope } from "../Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import { Slider as HeroSlider } from "@heroui/react"
import { useId, useLayoutEffect, useRef, useState } from "react"
import { FieldLabel, StaticFieldError, fieldStateAttributes, isFieldInvalid, type FieldControlProps } from "../Field/index.js"
import type { NoChildren } from "../../tier.js"

/** One value, or one value per thumb for a range. */
export type SliderValue = number | ReadonlyArray<number>

export type SliderProps = NoChildren & FieldControlProps & {
    /** Unresolved: the label, the control and the description are inert Skeleton shapes; a loading region is inherited. */
    readonly isLoading?: boolean
    readonly value?: SliderValue
    readonly defaultValue?: SliderValue
    /** Every change while dragging or stepping. */
    readonly onValueChange?: (value: SliderValue) => void
    /** The value once the reader lets go - the moment to save or fetch. */
    readonly onValueCommit?: (value: SliderValue) => void
    readonly minValue?: number
    readonly maxValue?: number
    readonly step?: number
    readonly formatOptions?: Intl.NumberFormatOptions
    /** What the value reads as, where a bare number says nothing ("02:14 / 06:42"): it stands in the number's place and a screen reader says it. For one value, not a range. */
    readonly valueText?: string
    /** The colour of the part before the thumb. `foreground` spends no accent: a slider beside the one main act of a page, a recording that is played. Default `accent`. */
    readonly tone?: "accent" | "foreground"
    /** Accessible name per thumb for a range, e.g. minimum and maximum. */
    readonly thumbLabels?: ReadonlyArray<string>
    readonly orientation?: "horizontal" | "vertical"
}

const toVendor = (value: SliderValue): number | Array<number> => (typeof value === "number" ? value : [...value])

/** The vendor writes the number in the thumb's spoken value; the words take its place after each of its renders. */
const SpokenValue = ({ text }: { readonly text: string }) => {
    const mark = useRef<HTMLSpanElement | null>(null)
    useLayoutEffect(() => {
        mark.current?.parentElement?.querySelector("input")?.setAttribute("aria-valuetext", text)
    })
    return <span ref={mark} hidden />
}

/*
 * Consumer hooks: `starci-core-slider-track`, `starci-core-slider-fill` name HeroUI parts whose
 * vendor paint Common leaves as it is. No shipped sheet paints them; the Grammar name lets a
 * consumer or family select those parts without reaching for vendor class names.
 */

/**
 * A value on a continuous or stepped scale. Each thumb is a native range input under the hood, so
 * arrow keys, Page Up/Down, Home/End and screen-reader value announcements are the vendor's. The
 * vendor slider has no validation or read-only mode: description and error are wired to every thumb
 * through `aria-describedby`, and read-only holds the value while keeping the thumbs focusable.
 */
const SliderControl = ({
    value,
    defaultValue,
    onValueChange,
    onValueCommit,
    minValue = 0,
    maxValue = 100,
    step,
    formatOptions,
    valueText,
    tone = "accent",
    thumbLabels,
    orientation = "horizontal",
    label,
    isLabelHidden,
    description,
    errorMessage,
    isInvalid,
    isRequired,
    isDisabled,
    isReadOnly,
    name,
}: Omit<SliderProps, "isLoading">) => {
    const id = useId().replaceAll(":", "")
    const [heldValue] = useState<SliderValue>(value ?? defaultValue ?? minValue)
    const invalid = isFieldInvalid({ isInvalid, errorMessage })
    const readOnly = isReadOnly === true
    const descriptionId = description == null ? undefined : `slider${id}-description`
    const errorId = invalid && errorMessage != null ? `slider${id}-error` : undefined
    const describedBy = [descriptionId, errorId].filter((part) => part !== undefined).join(" ")
    const selection = readOnly
        ? { value: toVendor(value ?? heldValue) }
        : value === undefined ? defaultValue === undefined ? {} : { defaultValue: toVendor(defaultValue) } : { value: toVendor(value) }

    return (
        <HeroSlider
            data-tier="leaf"
            data-component="Slider"
            data-grammar-orientation={orientation}
            data-grammar-slider-tone={tone}
            className="starci-core-field starci-core-slider"
            {...fieldStateAttributes({ isInvalid: invalid, isDisabled, isReadOnly, isRequired })}
            {...(isDisabled === true ? { isDisabled: true } : {})}
            orientation={orientation}
            minValue={minValue}
            maxValue={maxValue}
            {...(step === undefined ? {} : { step })}
            {...(formatOptions === undefined ? {} : { formatOptions })}
            {...selection}
            onChange={(next) => {
                if (!readOnly) onValueChange?.(next)
            }}
            onChangeEnd={(next) => {
                if (!readOnly) onValueCommit?.(next)
            }}
        >
            <div className="starci-core-slider-header">
                <FieldLabel isHidden={isLabelHidden} isRequired={isRequired}>{label}</FieldLabel>
                <HeroSlider.Output className="starci-core-slider-output">{valueText}</HeroSlider.Output>
            </div>
            <HeroSlider.Track className="starci-core-slider-track" data-grammar-field-control="true">
                {({ state }) => (
                    <>
                        <HeroSlider.Fill className="starci-core-slider-fill" data-grammar-slider-fill="true" />
                        {state.values.map((_, index) => (
                            <HeroSlider.Thumb
                                key={index}
                                index={index}
                                className="starci-core-slider-thumb"
                                data-grammar-slider-thumb="true"
                                {...(name === undefined ? {} : { name })}
                                {...(thumbLabels?.[index] === undefined ? {} : { "aria-label": thumbLabels[index] })}
                                {...(describedBy === "" ? {} : { "aria-describedby": describedBy })}
                                {...(errorId === undefined ? {} : { "aria-errormessage": errorId })}
                            />
                        ))}
                        {valueText === undefined ? null : <SpokenValue text={valueText} />}
                    </>
                )}
            </HeroSlider.Track>
            {descriptionId === undefined ? null : (
                <span id={descriptionId} className="starci-core-field-description" data-grammar-field-description="true">{description}</span>
            )}
            {errorId === undefined ? null : (
                <StaticFieldError id={errorId}>{errorMessage}</StaticFieldError>
            )}
        </HeroSlider>
    )
}

/**
 * A value on a continuous or stepped scale. Each thumb is a native range input under the hood, so
 * arrow keys, Page Up/Down, Home/End and screen-reader value announcements are the vendor's. The
 * vendor slider has no validation or read-only mode: description and error are wired to every thumb
 * through `aria-describedby`, and read-only holds the value while keeping the thumbs focusable.
 */
const SliderRegion = ({ isLoading = false, ...props }: SliderProps) => isLoading
    ? <FieldSkeletonScope component="Slider" field={props} control={{ kind: "slider" }} />
    : <SliderControl {...props} />

/** Use when a value is felt along a range; not when an exact figure matters: `NumberField`. */
export const Slider = withRegionLoading(SliderRegion)
