"use client"

import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { withRegionLoading } from "../../regionScope.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { Radio as HeroRadio, RadioGroup as HeroRadioGroup } from "@heroui/react"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    FieldSkeletonScope,
    vendorFieldProps,
    type FieldControlProps,
} from "../../leaf/Field/index.js"
import type { ChoiceOption, ChoiceOrientation } from "../CheckboxGroup/index.js"
import type { NoChildren } from "../../tier.js"

/**
 * One option of a `RadioGroup`: a `ChoiceOption` that may carry `reveal`, content shown under its description only while the option is
 * selected (a people picker under "Only the people chosen"). An unselected option stays compact: its reveal is not rendered.
 */
export type RadioOption = ChoiceOption & {
    readonly reveal?: ReactNode
}

/** The look of a `RadioGroup`: `rows`, the grouped card (one bordered card, hairline seams, a row per option); `plain`, bare radios. */
export type RadioGroupAppearance = "plain" | "rows"

export type RadioGroupProps = NoChildren & FieldControlProps & {
    readonly options: ReadonlyArray<RadioOption>
    readonly value?: string | null
    readonly defaultValue?: string | null
    readonly onValueChange?: (value: string) => void
    readonly orientation?: ChoiceOrientation
    /**
     * `rows`: THE GROUPED CARD, for a few choices that each need a sentence (who may use an agent, where work is sent, a plan). The options
     * stand in ONE bordered card on the section's left edge at the full content width, hairline seams between rows; each row is the radio,
     * the label (500 once selected) and the muted description, the whole row pressable, the keyboard ring on the row. The selected row is
     * shown by the radio's dot and the label's weight alone: no fill, no coloured or thicker edge. A selected option's `reveal` stands under
     * its description. `plain`: bare radios, for short options with no sentence.
     * Default: `rows` when an option has a `description` or a `reveal`, else `plain`.
     */
    readonly appearance?: RadioGroupAppearance
    /** Initial unresolved content (knowledge STATE-8): the same anatomy, inert, its control painted as a Skeleton. */
    readonly isLoading?: boolean
}

/** The appearance a group takes when the app names none: the grouped card as soon as one option carries a sentence or a reveal. */
export const radioGroupAppearanceOf = (options: ReadonlyArray<RadioOption>, appearance?: RadioGroupAppearance): RadioGroupAppearance =>
    appearance ?? (options.some((option) => option.description != null || option.reveal != null) ? "rows" : "plain")

/*
 * Consumer hook: `starci-core-choice-group` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/*
 * Consumer hook: `starci-core-radio` names each option's root for a consumer or family stylesheet.
 * No shipped sheet paints it: the root is drawn as a whole by `.starci-core-choice`, so a rule on
 * the hook adds to the shared anatomy and never has to replace it.
 */

/**
 * Skeleton parity (knowledge STATE-8): `isLoading` renders the ready anatomy at the same props inside
 * `FieldSkeletonScope` (inert, `aria-busy`, control box painted as a Skeleton), so the loading field keeps the ready box.
 */
const RadioGroupInner = ({ isLoading = false, ...props }: RadioGroupProps) => isLoading
    ? <FieldSkeletonScope component="RadioGroup" field={props} control={{ kind: "choices", count: props.options.length }} />
    : <RadioGroupControl {...props} />

/** A key pressed inside a reveal (a picker, a field) is that content's own: the group's arrow keys never take it. */
const keepRevealKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
}

/**
 * Exactly one of a few visible choices (`role="radiogroup"`). Arrow keys move and select within the
 * group, Tab leaves it - roving focus is the vendor's. In the grouped card a press anywhere on a row
 * (its description included, its reveal excluded) selects it.
 */
const RadioGroupControl = ({
    options,
    value,
    defaultValue,
    onValueChange,
    orientation = "vertical",
    appearance,
    isDataLoading = false,
    ...field
}: Omit<RadioGroupProps, "isLoading"> & { readonly isDataLoading?: boolean }) => {
    const look = radioGroupAppearanceOf(options, appearance)
    const isControlled = value !== undefined
    const [own, setOwn] = useState<string | null>(defaultValue ?? null)
    const current = isControlled ? value : own
    const isLocked = field.isDisabled === true || field.isReadOnly === true
    const choose = (next: string) => {
        if (!isControlled) setOwn(next)
        onValueChange?.(next)
    }
    /** A press on the row outside its radio button and its reveal selects the row, and focus goes to its radio. */
    const pressRow = (option: RadioOption) => (event: MouseEvent<HTMLDivElement>) => {
        if (isLocked || option.isDisabled === true || look !== "rows") return
        const target = event.target as Element
        if (target.closest("[data-grammar-choice-reveal], [data-slot='radio-content']") !== null) return
        event.currentTarget.querySelector<HTMLInputElement>("input[type='radio']")?.focus()
        if (current !== option.value) choose(option.value)
    }
    return (
        <HeroRadioGroup
            data-tier="composite"
            data-component="RadioGroup"
            data-contract="A11Y-1 STATE-6 FOCUS-2"
            data-grammar-orientation={look === "rows" ? "vertical" : orientation}
            data-grammar-radio-appearance={look}
            className="starci-core-field starci-core-choice-group"
            orientation={look === "rows" ? "vertical" : orientation}
            {...vendorFieldProps(field)}
            isReadOnly={field.isReadOnly === true}
            value={current ?? null}
            onChange={choose}
        >
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <FieldDescription>{field.description}</FieldDescription>
            <div className="starci-core-choice-group-options" data-grammar-field-control="true">
                {options.map((option) => {
                    const isSelected = current === option.value
                    return (
                        <div
                            key={option.value}
                            className="starci-core-choice-row"
                            data-grammar-choice-row="true"
                            data-selected={isSelected ? "true" : "false"}
                            {...(option.isDisabled === true ? { "data-disabled": "true" } : {})}
                            onClick={pressRow(option)}
                        >
                            <HeroRadio
                                value={option.value}
                                isDisabled={option.isDisabled === true}
                                className="starci-core-choice starci-core-radio"
                                data-grammar-option="true"
                            >
                                <HeroRadio.Content className="starci-core-choice-content" data-grammar-choice-target="true">
                                    <HeroRadio.Control className="starci-core-choice-control" data-grammar-choice-control="radio">
                                        <HeroRadio.Indicator />
                                    </HeroRadio.Control>
                                    <FieldLabel>{isDataLoading ? <SkeletonPlaceholder>{option.label}</SkeletonPlaceholder> : option.label}</FieldLabel>
                                </HeroRadio.Content>
                                <FieldDescription>{isDataLoading && option.description != null ? <SkeletonPlaceholder>{option.description}</SkeletonPlaceholder> : option.description}</FieldDescription>
                            </HeroRadio>
                            {isSelected && option.reveal != null && !isDataLoading ? (
                                <div className="starci-core-choice-reveal" data-grammar-choice-reveal="true" onKeyDown={keepRevealKeys}>
                                    {option.reveal}
                                </div>
                            ) : null}
                        </div>
                    )
                })}
            </div>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
        </HeroRadioGroup>
    )
}

/**
 * Skeleton parity (knowledge STATE-8): `isLoading` renders the ready anatomy at the same props inside
 * `FieldSkeletonScope` (inert, `aria-busy`, control box painted as a Skeleton), so the loading field keeps the ready box.
 */
export const RadioGroup = withRegionLoading(RadioGroupInner)
