"use client"

import { useFieldVariant } from "../../collectionItem.js"
import { withRegionLoading } from "../../regionScope.js"
import { NumberField as HeroNumberField } from "@heroui/react"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    FieldSkeletonScope,
    vendorFieldProps,
    type FieldControlProps,
    type FieldSizeProps,
} from "../Field/index.js"
import { inlineGlyph } from "../Icon/inline.js"
import type { NoChildren } from "../../tier.js"

export type NumberFieldProps = NoChildren & FieldControlProps & FieldSizeProps & {
    readonly id?: string
    readonly placeholder?: string
    readonly value?: number
    readonly defaultValue?: number
    readonly onValueChange?: (value: number) => void
    readonly minValue?: number
    readonly maxValue?: number
    readonly step?: number
    /** Locale-aware display, e.g. `{ style: "percent" }` or a currency. */
    readonly formatOptions?: Intl.NumberFormatOptions
    /** Hides the stepper buttons; arrow keys, Page Up/Down and Home/End still step. */
    readonly hideSteppers?: boolean
    /**
     * Initial unresolved content: the label, the control box and the description are inert Skeleton shapes,
     * with no words, value or mark, and the loading field keeps the ready box. Nothing is invalid or pending while it loads.
     */
    readonly isLoading?: boolean
}

/*
 * Consumer hook: `starci-core-number-field` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/**
 * Skeleton parity: `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 */
const NumberFieldInner = ({ isLoading = false, ...props }: NumberFieldProps) => isLoading
    ? <FieldSkeletonScope component="NumberField" field={props} control={{ kind: "field" }} />
    : <NumberFieldControl {...props} />

/**
 * A number with stepping. The vendor owns `role="spinbutton"`-equivalent semantics on the input,
 * locale parsing, arrow-key and wheel stepping, clamping to min/max and the localized stepper names.
 */
const NumberFieldControl = ({
    id,
    placeholder,
    value,
    defaultValue,
    onValueChange,
    minValue,
    maxValue,
    step,
    formatOptions,
    hideSteppers = false,
    ...field
}: Omit<NumberFieldProps, "isLoading">) => {
    const fieldVariant = useFieldVariant()
    return (
        <HeroNumberField variant={fieldVariant}
            data-tier="leaf"
            data-component="NumberField"
            className="starci-core-field starci-core-number-field"
            fullWidth
            {...vendorFieldProps(field)}
            isReadOnly={field.isReadOnly === true}
            {...(value === undefined ? defaultValue === undefined ? {} : { defaultValue } : { value })}
            {...(onValueChange === undefined ? {} : { onChange: onValueChange })}
            {...(minValue === undefined ? {} : { minValue })}
            {...(maxValue === undefined ? {} : { maxValue })}
            {...(step === undefined ? {} : { step })}
            {...(formatOptions === undefined ? {} : { formatOptions })}
        >
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <HeroNumberField.Group className="starci-core-number-field-group" data-grammar-field-control="true">
                {hideSteppers ? null : <HeroNumberField.DecrementButton className="starci-core-number-field-step">{inlineGlyph("minus", { "data-slot": "number-field-decrement-button-icon" } as never)}</HeroNumberField.DecrementButton>}
                <HeroNumberField.Input
                    {...(id === undefined ? {} : { id })}
                    {...(placeholder === undefined ? {} : { placeholder })}
                    className="starci-core-number-field-input"
                />
                {hideSteppers ? null : <HeroNumberField.IncrementButton className="starci-core-number-field-step">{inlineGlyph("plus", { "data-slot": "number-field-increment-button-icon" } as never)}</HeroNumberField.IncrementButton>}
            </HeroNumberField.Group>
            <FieldDescription>{field.description}</FieldDescription>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
        </HeroNumberField>
    )
}

/**
 * Skeleton parity: `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 * Use for a number one could add to (a count, money); not for a code that may start with 0: `OtpInput`, or `Input kind="code"`.
 */
export const NumberField = withRegionLoading(NumberFieldInner)
