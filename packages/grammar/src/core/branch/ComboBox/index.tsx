"use client"

import { LoadingScope, withRegionLoading } from "../../regionScope.js"
import {
    ComboBox as HeroComboBox,
    Input as HeroInput,
    ListBox as HeroListBox,
    Spinner as HeroSpinner,
    type Key,
} from "@heroui/react"
import { HeroChevronDown } from "../../leaf/Icon/heroicons.js"
import { useState, type ReactNode } from "react"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    FieldSkeletonScope,
    useGrammarPortal,
    vendorFieldProps,
    type FieldControlProps,
    type FieldSizeProps,
} from "../../leaf/Field/index.js"
import { ListOptions, OptionMark, type SelectOption } from "../Select/index.js"
import type { NoChildren } from "../../tier.js"

export type ComboBoxProps = NoChildren & FieldControlProps & FieldSizeProps & {
    readonly id?: string
    readonly options: ReadonlyArray<SelectOption>
    readonly placeholder?: string
    /** Selected option id. */
    readonly value?: string | null
    readonly defaultValue?: string | null
    readonly onValueChange?: (value: string | null) => void
    /** Typed text. Control it to filter or fetch options yourself. */
    readonly inputValue?: string
    readonly defaultInputValue?: string
    readonly onInputChange?: (value: string) => void
    /** Keeps typed text that matches no option as the field value (autocomplete / free entry). */
    readonly allowsCustomValue?: boolean
    /**
     * `label` (default): only the options whose label holds the typed text are listed. `none`: the options are the answer to the typed text already
     * (a server searched by phone), so every one is listed.
     */
    readonly filter?: "label" | "none"
    /**
     * The line in the open list while it holds no option; without it an empty list closes. The copy is the app's: that nothing matches, or, while
     * `isPending`, that the search is on.
     */
    readonly emptyState?: ReactNode
    /** Options are being fetched for the typed text. */
    readonly isPending?: boolean
    /** When the list opens: while typing (default), on focus, or only from the trigger/arrow keys. */
    readonly menuTrigger?: "input" | "focus" | "manual"
    /** Initial unresolved content: the label, the control and the description are inert Skeleton shapes. */
    readonly isLoading?: boolean
}

/*
 * Consumer hook: `starci-core-combo-box` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/*
 * Consumer hooks: `starci-core-list-popover`, `starci-core-list` name HeroUI parts whose vendor
 * paint Common leaves as it is. No shipped sheet paints them; the Grammar name lets a consumer or
 * family select those parts without reaching for vendor class names.
 */

/** The option drawn at the start of the input: the chosen one, as long as its label is what stands there. */
const markedOption = (options: ReadonlyArray<SelectOption>, key: string | null, text: string | undefined): SelectOption | undefined =>
    options.find((option) => option.id === key && option.label === text && (option.avatar ?? option.icon ?? option.logo) !== undefined)

/**
 * Skeleton parity: `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 */
const ComboBoxInner = ({ isLoading = false, ...props }: ComboBoxProps) => isLoading
    ? <FieldSkeletonScope component="ComboBox" field={props} control={{ kind: "field" }} />
    : <ComboBoxControl {...props} />

/**
 * Type to filter a list, then pick (combobox / autocomplete).
 *
 * The vendor owns the combobox role, `aria-expanded`, `aria-activedescendant`, arrow/Enter/Escape
 * handling and the "contains" filter. Pending keeps the input editable and marks the list busy.
 */
const ComboBoxControl = ({
    id,
    options,
    placeholder,
    value,
    defaultValue,
    onValueChange,
    inputValue,
    defaultInputValue,
    onInputChange,
    allowsCustomValue = false,
    filter = "label",
    emptyState,
    isPending = false,
    menuTrigger = "input",
    ...field
}: Omit<ComboBoxProps, "isLoading">) => {
    const { anchor, portalProps } = useGrammarPortal()
    const [chosen, setChosen] = useState<string | null>(defaultValue ?? null)
    const [typed, setTyped] = useState<string | null>(null)
    /** The full text of the field: the one-line input ellipsizes, so it keeps the text as its title. */
    const shownKey = value === undefined ? chosen : value
    const fullText = inputValue ?? typed ?? options.find((option) => option.id === shownKey)?.label
    const marked = markedOption(options, shownKey, fullText)
    return (
        <HeroComboBox
            data-tier="branch"
            data-component="ComboBox"
            className="starci-core-field starci-core-combo-box"
            fullWidth
            {...vendorFieldProps({ ...field, isPending })}
            isReadOnly={field.isReadOnly === true}
            allowsCustomValue={allowsCustomValue}
            menuTrigger={menuTrigger}
            allowsEmptyCollection={emptyState != null}
            {...(filter === "none" ? { defaultFilter: () => true } : {})}
            {...(value === undefined ? defaultValue === undefined ? {} : { defaultValue } : { value })}
            {...(inputValue === undefined ? defaultInputValue === undefined ? {} : { defaultInputValue } : { inputValue })}
            onInputChange={(text: string) => {
                setTyped(text)
                onInputChange?.(text)
            }}
            onChange={(key: Key | null) => {
                setChosen(key === null ? null : String(key))
                setTyped(null)
                onValueChange?.(key === null ? null : String(key))
            }}
        >
            {anchor}
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <HeroComboBox.InputGroup className="starci-core-combo-box-group" data-grammar-field-control="true">
                {marked === undefined ? null : <OptionMark option={marked} />}
                <HeroInput
                    {...(id === undefined ? {} : { id })}
                    {...(placeholder === undefined ? {} : { placeholder })}
                    className="starci-core-combo-box-input"
                    {...(fullText === undefined || fullText === "" ? {} : { title: fullText })}
                    {...(isPending ? { "aria-busy": true } : {})}
                />
                <HeroComboBox.Trigger className="starci-core-combo-box-trigger">
                    {isPending ? <HeroSpinner size="sm" color="current" aria-hidden="true" className="starci-core-field-spinner" /> : <HeroChevronDown aria-hidden="true" data-slot="combo-box-trigger-default-icon" />}
                </HeroComboBox.Trigger>
            </HeroComboBox.InputGroup>
            <FieldDescription>{field.description}</FieldDescription>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
            <HeroComboBox.Popover className="starci-core-list-popover" data-grammar-popover="ComboBox" {...portalProps}><LoadingScope isLoading={false}>
                <HeroListBox
                    className="starci-core-list"
                    {...(isPending ? { "aria-busy": true } : {})}
                    {...(emptyState == null ? {} : {
                        renderEmptyState: () => <div className="starci-core-list-empty" data-grammar-list-empty="true">{emptyState}</div>,
                    })}
                >
                    <ListOptions options={options} />
                </HeroListBox>
            </LoadingScope></HeroComboBox.Popover>
        </HeroComboBox>
    )
}

/**
 * Skeleton parity: `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 * Use when the reader knows the name and would rather type than scroll; not for a short list: `Select` or `RadioGroup`.
 */
export const ComboBox = withRegionLoading(ComboBoxInner)
