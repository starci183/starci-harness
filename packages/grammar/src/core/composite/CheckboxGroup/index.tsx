"use client"

import { useFieldVariant } from "../../collectionItem.js"
import { withRegionLoading } from "../../regionScope.js"
import { Checkbox as HeroCheckbox, CheckboxGroup as HeroCheckboxGroup } from "@heroui/react"
import type { ReactNode } from "react"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    FieldSkeletonScope,
    vendorFieldProps,
    type FieldControlProps,
} from "../../leaf/Field/index.js"
import { CheckboxItem } from "../../leaf/Checkbox/index.js"
import type { NoChildren } from "../../tier.js"

/** One option in a choice group. */
export type ChoiceOption = {
    readonly value: string
    readonly label: ReactNode
    readonly description?: ReactNode
    readonly isDisabled?: boolean
}

export type ChoiceOrientation = "vertical" | "horizontal"

export type CheckboxGroupProps = NoChildren & FieldControlProps & {
    readonly options: ReadonlyArray<ChoiceOption>
    readonly value?: ReadonlyArray<string>
    readonly defaultValue?: ReadonlyArray<string>
    readonly onValueChange?: (value: Array<string>) => void
    readonly orientation?: ChoiceOrientation
    /**
     * Initial unresolved content (contexts/ui/state/loading-and-failed.yaml), with skeleton parity: the ready anatomy at the same props (label,
     * description, control box, options) inside an inert, `aria-busy` scope, its control box painted as a Skeleton and its
     * value or mark not drawn, so the loading field keeps the ready box. Nothing is invalid or pending while it loads.
     */
    readonly isLoading?: boolean
}

/*
 * Consumer hook: `starci-core-choice-group` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/*
 * Consumer hook: `starci-core-checkbox` names each option's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-choice`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/**
 * Skeleton parity (contexts/ui/state/nothing-jumps.yaml): `isLoading` renders the ready anatomy at the same props inside
 * `FieldSkeletonScope` (inert, `aria-busy`, control box painted as a Skeleton), so the loading field keeps the ready box.
 */
const CheckboxGroupInner = ({ isLoading = false, ...props }: CheckboxGroupProps) => isLoading
    ? <FieldSkeletonScope component="CheckboxGroup" field={props} control={{ kind: "choices", options: props.options.map((option) => ({ label: option.label, sentence: option.description })), orientation: props.orientation ?? "vertical" }} />
    : <CheckboxGroupControl {...props} />

/**
 * Several independent choices under one group name (`role="group"`, labelled by the group label).
 * Required means "at least one", validated by the vendor; the group owns the one error slot.
 */
const CheckboxGroupControl = ({
    options,
    value,
    defaultValue,
    onValueChange,
    orientation = "vertical",
    isDataLoading = false,
    ...field
}: Omit<CheckboxGroupProps, "isLoading"> & { readonly isDataLoading?: boolean }) => {
    const fieldVariant = useFieldVariant()
    return (
        <HeroCheckboxGroup
            data-tier="composite"
            data-component="CheckboxGroup"
            data-grammar-orientation={orientation}
            className="starci-core-field starci-core-choice-group"
            {...vendorFieldProps(field)}
            isReadOnly={field.isReadOnly === true}
            {...(value === undefined ? defaultValue === undefined ? {} : { defaultValue: [...defaultValue] } : { value: [...value] })}
            {...(onValueChange === undefined ? {} : { onChange: onValueChange })}
        >
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <FieldDescription>{field.description}</FieldDescription>
            <div className="starci-core-choice-group-options" data-grammar-field-control="true">
                {options.map((option) => (
                    <HeroCheckbox variant={fieldVariant}
                        key={option.value}
                        value={option.value}
                        isDisabled={option.isDisabled === true}
                        className="starci-core-choice starci-core-checkbox"
                        data-grammar-option="true"
                    >
                        <CheckboxItem label={option.label} description={option.description} isStandalone={false} isDataLoading={isDataLoading} />
                    </HeroCheckbox>
                ))}
            </div>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
        </HeroCheckboxGroup>
    )
}

/**
 * Skeleton parity (contexts/ui/state/nothing-jumps.yaml): `isLoading` renders the ready anatomy at the same props inside
 * `FieldSkeletonScope` (inert, `aria-busy`, control box painted as a Skeleton), so the loading field keeps the ready box.
 */
export const CheckboxGroup = withRegionLoading(CheckboxGroupInner)
