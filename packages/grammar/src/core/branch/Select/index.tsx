"use client"

import { LoadingScope, withRegionLoading } from "../../regionScope.js"
import { useCollectionItemPresentation, type ItemDescriptionLines } from "../../collectionItem.js"
import { useInSectionFilter } from "../../sectionFilterContext.js"
import {
    Description as HeroDescription,
    Label as HeroLabel,
    ListBox as HeroListBox,
    Select as HeroSelect,
    Spinner as HeroSpinner,
    type Key,
} from "@heroui/react"
import { selectionTick } from "../../selectionTick.js"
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
import { BrandMark, type LogoSource } from "../../leaf/BrandMark/index.js"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import { inlineGlyph } from "../../leaf/Icon/inline.js"
import type { NoChildren } from "../../tier.js"

/** One choice in a list-backed control. `label` is plain text because it is also the typeahead value. */
export type ListOption = {
    readonly id: string
    readonly label: string
    readonly description?: ReactNode
    /** Visible option-description lines (default one). */
    readonly descriptionLines?: ItemDescriptionLines
    readonly isDisabled?: boolean
}

/** One choice of a `Select`: a `ListOption` that may carry the mark of what it names, a logo of the Grammar or a drawing of the app's (a bank). */
export type SelectOption = ListOption & ({
    /**
     * The logo of what the option names, by a core logo's name (`claude`) or another logo's constant (`redisLogo`): the plain mark before the label, in the list and in the trigger once chosen.
     * Decorative: the label says the name.
     */
    readonly logo?: LogoSource
    readonly icon?: never
} | {
    /** A mark the app draws, for what the Grammar has no logo of; same place, same size, as decorative. */
    readonly icon: IconSource
    readonly logo?: never
})

export type SelectProps = NoChildren & FieldControlProps & FieldSizeProps & {
    readonly options: ReadonlyArray<SelectOption>
    /** The words in the trigger while nothing is chosen, in the app's language. Omitted: the trigger shows no words (never the vendor's English "Select an item"). */
    readonly placeholder?: string
    /**
     * `pill`: the trigger is a pill on the field tone (a picker in a page head: "Position: Technician"); `field` (default): the form field;
     * `compact`: the pill with no prefix room, for a picker in a toolbar, a pane head or a `Section` filter row. Every appearance is the one control
     * size (0.64.49): `compact` is a look, never a smaller height.
     */
    readonly appearance?: "field" | "pill" | "compact"
    /** Muted words before the value inside the trigger ("Position:"); the control stays named by `label`. */
    readonly prefix?: string
    /**
     * A glyph at the start of the trigger, before any `prefix` and the value (0.47.1; a calendar on a date range, a funnel on a filter). Decoration: it is
     * `aria-hidden` and the control stays named by `label`. The 20px chip step in every appearance, the muted tone; the app owns which glyph.
     */
    readonly icon?: IconSource
    readonly value?: string | null
    readonly defaultValue?: string | null
    readonly onValueChange?: (value: string | null) => void
    /** Options are still arriving. The trigger stays named and focusable, announces pending, and does not open. */
    readonly isPending?: boolean
    /**
     * Initial unresolved content: the label, the control box and the description are inert Skeleton shapes,
     * with no words, value or mark, and the loading field keeps the ready box. Nothing is invalid or pending while it loads.
     */
    readonly isLoading?: boolean
}

const toValue = (key: Key | null): string | null => (key === null ? null : String(key))

/**
 * Renders the options as HeroUI list-box items: a `Label`, a `Description` under it when the option has one (both in one column,
 * the only Grammar element, which lays out and paints nothing), then the vendor item indicator.
 */
export const ListOptions = ({ options }: { readonly options: ReadonlyArray<SelectOption> }) => {
    const presentation = useCollectionItemPresentation()
    return (
    <>
        {options.map((option) => (
            <HeroListBox.Item
                key={option.id}
                id={option.id}
                aria-label={option.label}
                textValue={option.label}
                isDisabled={option.isDisabled === true}
                className="starci-core-list-option"
                data-grammar-option="true"
            >
                {option.logo === undefined && option.icon === undefined ? null : <span className="starci-core-option-logo" aria-hidden="true">{option.icon === undefined ? <BrandMark name={option.logo as LogoSource} /> : <Icon source={option.icon} usage="control" />}</span>}
                {option.description == null ? <HeroLabel>{option.label}</HeroLabel> : (
                    <div data-grammar-option-copy="true">
                        <HeroLabel>{option.label}</HeroLabel>
                        <HeroDescription data-grammar-item-description="true" data-grammar-description-lines={option.descriptionLines ?? presentation.descriptionLines}>{option.description}</HeroDescription>
                    </div>
                )}
                <HeroListBox.ItemIndicator>{selectionTick}</HeroListBox.ItemIndicator>
            </HeroListBox.Item>
        ))}
    </>
    )
}

/*
 * Anatomy and look are HeroUI's own: `Select.Trigger` holding `Select.Value` and `Select.Indicator`, `Select.Popover` holding a
 * `ListBox` of items. The Grammar class names (`starci-core-select`, `-select-trigger`, `-select-indicator`, `-list-popover`,
 * `-list`) are stamps a consumer or family stylesheet selects. Grammar sets the trigger's shared field-height floor to match Input
 * and the larger touch-target floor on a coarse pointer.
 */

/**
 * Skeleton parity: `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 */
const SelectInner = ({ isLoading = false, ...props }: SelectProps) => isLoading
    ? <FieldSkeletonScope component="Select" field={props} control={{ kind: "field", words: loadingWords(props) }} />
    : <SelectControl {...props} />

/** The words of the ready trigger: the prefix and the chosen value, else the placeholder, else (options still unknown) the field's name. */
const loadingWords = ({ prefix, options, value, defaultValue, placeholder, label }: Omit<SelectProps, "isLoading">): string => {
    const chosen = options.find((option) => option.id === (value ?? defaultValue))?.label ?? placeholder ?? (typeof label === "string" ? label : "")
    return prefix === undefined ? chosen : `${prefix} ${chosen}`
}

/**
 * A single choice from a closed list, opened from a field-shaped trigger.
 *
 * Keyboard, typeahead, listbox semantics and focus return are the vendor's. Read-only keeps the
 * trigger focusable and announced but holds the value and never opens the list; the vendor select
 * has no read-only mode of its own.
 */
const SelectControl = ({
    options,
    placeholder,
    prefix,
    icon,
    appearance = "field",
    value,
    defaultValue,
    onValueChange,
    isPending = false,
    ...field
}: Omit<SelectProps, "isLoading">) => {
    const [heldValue] = useState<string | null>(value ?? defaultValue ?? null)
    const { anchor, portalProps } = useGrammarPortal()
    const inSectionFilter = useInSectionFilter()
    const readOnly = field.isReadOnly === true
    const selection = readOnly
        ? { value: value === undefined ? heldValue : value }
        : value === undefined ? defaultValue === undefined ? {} : { defaultValue } : { value }


    return (
        <HeroSelect
            data-tier="branch"
            data-component="Select"
            className="starci-core-select"
            data-grammar-select-appearance={appearance}
            {...(inSectionFilter ? { "data-grammar-in-section-filter": "true" } : {})}
            fullWidth
            {...vendorFieldProps({ ...field, isPending })}
            // The vendor draws its own English "Select an item" when none is given; the Grammar speaks no language of its own, so the default is an empty (but sized) value.
            placeholder={placeholder ?? "\u00a0"}
            {...selection}
            {...(readOnly ? { isOpen: false } : {})}
            onChange={(key: Key | null) => {
                if (!readOnly) {
                    onValueChange?.(toValue(key))
                }
            }}
        >
            {anchor}
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <HeroSelect.Trigger
                className="starci-core-select-trigger"
                data-grammar-field-control="true"
                isPending={isPending}
            >
                {icon === undefined ? null : <span className="starci-core-select-icon" data-grammar-select-icon="true" aria-hidden="true"><Icon source={icon} usage="control" /></span>}
                {prefix === undefined ? null : <span className="starci-core-select-prefix" aria-hidden="true">{prefix}</span>}
                <HeroSelect.Value />
                {isPending
                    ? <HeroSpinner size="sm" color="current" aria-hidden="true" className="starci-core-field-spinner" />
                    : <HeroSelect.Indicator className="starci-core-select-indicator">{inlineGlyph("chevron-down", {}, "text")}</HeroSelect.Indicator>}
            </HeroSelect.Trigger>
            <FieldDescription>{field.description}</FieldDescription>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
            <HeroSelect.Popover className="starci-core-list-popover" data-grammar-popover="Select" {...portalProps}><LoadingScope isLoading={false}>
                <HeroListBox className="starci-core-list">
                    <ListOptions options={options} />
                </HeroListBox>
            </LoadingScope></HeroSelect.Popover>
        </HeroSelect>
    )
}

/**
 * Skeleton parity: `isLoading` draws `FieldSkeletonScope` in place of the control: the label, the control box and the
 * description as inert Skeleton shapes, so the loading field keeps the ready box.
 * Use to keep one known value from a list; not to run a command: `DropdownMenu`; switch a view: `Tabs`; a few names all in view: `RadioGroup`.
 */
export const Select = withRegionLoading(SelectInner)
