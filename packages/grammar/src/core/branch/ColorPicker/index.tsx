"use client"

import { useMemo } from "react"
import {
    ColorArea as HeroColorArea,
    ColorField as HeroColorField,
    ColorPicker as HeroColorPicker,
    ColorSlider as HeroColorSlider,
    ColorSwatch as HeroColorSwatch,
    ColorSwatchPicker as HeroColorSwatchPicker,
} from "@heroui/react"
import type { Color } from "react-aria-components"
import { BRAND_FALLBACK, parseBrandHex } from "../../../common/brand.js"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    FieldSkeletonScope,
    useGrammarPortal,
    vendorFieldProps,
    type FieldControlProps,
} from "../../leaf/Field/index.js"
import { withRegionLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** A preset the app offers under the colour area: its value and its accessible name ("Hồng NIVO"). */
export type ColorPickerPreset = {
    /** `#RGB` or `#RRGGBB`; a value that is no colour is skipped. */
    readonly value: string
    /** The swatch's accessible name, shown nowhere else. */
    readonly label: string
}

export type ColorPickerProps = NoChildren & FieldControlProps & {
    /** The colour as `#RRGGBB` (controlled). A value that is no colour is ignored, so a half-typed stored value never throws. */
    readonly value?: string
    /** The starting colour (uncontrolled); `#000000` when neither is given. */
    readonly defaultValue?: string
    /** Every committed change, as canonical `#RRGGBB` in capitals: a drag in the area or the hue slider, a typed hex on Enter or blur, a preset. */
    readonly onValueChange?: (hex: string) => void
    /** Quick picks drawn in the popover under the hue slider (a brand's curated swatches). */
    readonly presets?: readonly ColorPickerPreset[]
    /** The accessible name of the swatch button that opens the popover. Defaults to the label when the label is a string. */
    readonly openLabel?: string
    /** The accessible name of the preset list. Defaults to the open label. */
    readonly presetsLabel?: string
    /** Unresolved (knowledge STATE-8): the ready anatomy as geometry, inert and `aria-busy`, label and description kept. */
    readonly isLoading?: boolean
}

/** The fallback colour of an uncontrolled picker with no default. */
const FALLBACK = BRAND_FALLBACK

/** A vendor colour to the canonical hex the app stores. */
const toHex = (color: Color): string => parseBrandHex(color.toString("hex")) ?? FALLBACK

/*
 * Consumer hooks: `starci-core-color-picker` (the root), `starci-core-color-group` (the 40 field box), `starci-core-color-trigger` (the swatch
 * button at its start), `starci-core-color-input` (the hex text), `starci-core-color-popover` (the dialog). components-forms.css draws the box
 * with the one single-line field anatomy; the popover, area, slider and swatches stay the vendor's.
 */

/**
 * A colour typed as hex or picked (0.64.56, owner 2026-12-03: "màu chính dùng input color của heroui nữa nhé thích màu gì thì màu").
 * ONE 40 field (DNA-COMMON-ONE-CONTROL-SIZE): the current colour as a swatch button at its start and the hex as editable text. The swatch
 * opens a popover with HeroUI's colour area (saturation and brightness), its hue slider and the app's presets. Built on HeroUI v3's
 * `ColorPicker`, `ColorField`, `ColorArea`, `ColorSlider`, `ColorSwatch` and `ColorSwatchPicker`: the vendor owns parsing, keyboard
 * stepping on the area and the slider, the localized channel names and the dialog's focus trap and return.
 */
const ColorPickerControl = ({
    value,
    defaultValue,
    onValueChange,
    presets,
    openLabel,
    presetsLabel,
    ...field
}: Omit<ColorPickerProps, "isLoading">) => {
    const { anchor, portalProps } = useGrammarPortal()
    const controlled = parseBrandHex(value)
    const initial = parseBrandHex(defaultValue) ?? FALLBACK
    const swatches = useMemo(
        () => (presets ?? []).flatMap((preset) => {
            const hex = parseBrandHex(preset.value)
            return hex === undefined ? [] : [{ hex, label: preset.label }]
        }),
        [presets],
    )
    const triggerName = openLabel ?? (typeof field.label === "string" ? field.label : undefined)
    const isLocked = field.isDisabled === true || field.isReadOnly === true
    const listName = presetsLabel ?? triggerName
    return (
        <HeroColorPicker
            {...(controlled === undefined ? { defaultValue: initial } : { value: controlled })}
            {...(onValueChange === undefined ? {} : { onChange: (color: Color) => onValueChange(toHex(color)) })}
            className="starci-core-color-picker"
        >
            <HeroColorField
                data-tier="branch"
                data-component="ColorPicker"
                data-contract="A11Y-1 FEEDBACK-1 STATE-1"
                className="starci-core-field starci-core-color-field"
                fullWidth
                {...vendorFieldProps(field)}
                isReadOnly={field.isReadOnly === true}
            >
                {anchor}
                <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
                <HeroColorField.Group className="starci-core-color-group" data-grammar-field-control="true" fullWidth>
                    <HeroColorField.Prefix className="starci-core-color-prefix">
                        <HeroColorPicker.Trigger
                            className="starci-core-color-trigger"
                            isDisabled={isLocked}
                            {...(triggerName === undefined ? {} : { "aria-label": triggerName })}
                        >
                            <HeroColorSwatch className="starci-core-color-trigger-swatch" shape="square" size="sm" />
                        </HeroColorPicker.Trigger>
                    </HeroColorField.Prefix>
                    <HeroColorField.Input className="starci-core-color-input" spellCheck={false} autoComplete="off" />
                </HeroColorField.Group>
                <FieldDescription>{field.description}</FieldDescription>
                <FieldErrorText>{field.errorMessage}</FieldErrorText>
            </HeroColorField>
            <HeroColorPicker.Popover className="starci-core-color-popover" data-grammar-popover="ColorPicker" data-contract="LAYOUT-4 FOCUS-3" {...portalProps}>
                <HeroColorArea className="starci-core-color-area" colorSpace="hsb" xChannel="saturation" yChannel="brightness">
                    <HeroColorArea.Thumb />
                </HeroColorArea>
                <HeroColorSlider className="starci-core-color-hue" channel="hue" colorSpace="hsb">
                    <HeroColorSlider.Track>
                        <HeroColorSlider.Thumb />
                    </HeroColorSlider.Track>
                </HeroColorSlider>
                {swatches.length === 0 ? null : (
                    <HeroColorSwatchPicker
                        className="starci-core-color-presets"
                        {...(listName === undefined ? {} : { "aria-label": listName })}
                    >
                        {swatches.map((swatch) => (
                            <HeroColorSwatchPicker.Item key={swatch.hex} color={swatch.hex} aria-label={swatch.label}>
                                <HeroColorSwatchPicker.Swatch />
                            </HeroColorSwatchPicker.Item>
                        ))}
                    </HeroColorSwatchPicker>
                )}
            </HeroColorPicker.Popover>
        </HeroColorPicker>
    )
}

/**
 * Skeleton parity (knowledge STATE-8): `isLoading` renders the ready anatomy at the same props inside `FieldSkeletonScope` (inert,
 * `aria-busy`, the control box painted as a Skeleton), so the loading field keeps the ready box.
 */
const ColorPickerRegion = ({ isLoading = false, ...props }: ColorPickerProps) => isLoading
    ? <FieldSkeletonScope component="ColorPicker" field={props} control={{ kind: "field" }} />
    : <ColorPickerControl {...props} />

/** A colour typed as hex or picked from HeroUI's area, hue slider and the app's presets, in one 40 field. */
export const ColorPicker = withRegionLoading(ColorPickerRegion)
