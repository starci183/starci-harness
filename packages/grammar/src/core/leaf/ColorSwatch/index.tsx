"use client"

import { useRef, useState, type CSSProperties } from "react"
import { withRegionLoading } from "../../regionScope.js"
import { ColorSwatch as HeroColorSwatch, type ColorSwatchProps as HeroColorSwatchProps } from "@heroui/react"
import { SkeletonPlaceholder } from "../Skeleton/index.js"
import type { NoChildren } from "../../tier.js"

/** A CSS custom property reference registered by a theme or brand stylesheet (never a raw hex literal). */
export type ColorSwatchToken = `--${string}`

type ColorSwatchShared = NoChildren & {
    /** App-owned name of the color and its purpose. Keep the value visible in accompanying copy. */
    readonly label: string
    /** Optional short role description shown under the label on a token swatch card. */
    readonly description?: string
    /** When provided, pressing the swatch copies its painted colour and displays `<copiedLabel> <value>`. */
    readonly copiedLabel?: string
    readonly isLoading?: boolean
}

export type ColorSwatchLiteralProps = ColorSwatchShared & {
    /** The literal color being reported as content, never a theme or status tone. */
    readonly color: NonNullable<HeroColorSwatchProps["color"]>
    readonly token?: never
}

export type ColorSwatchTokenProps = ColorSwatchShared & {
    /** The registered CSS custom property name whose painted value this swatch presents (e.g. `"--accent"`). */
    readonly token: ColorSwatchToken
    readonly color?: never
}

export type ColorSwatchProps = ColorSwatchLiteralProps | ColorSwatchTokenProps

/**
 * LEAF - `ColorSwatch`: a named preview of a color value. Accepts either a literal color reported as content
 * (the HeroUI swatch) or a registered CSS design token (`token="--accent"`) painted directly from the active theme,
 * optionally pressable to copy its computed value when `copiedLabel` is supplied.
 */
const ColorSwatchInner = (props: ColorSwatchProps) => {
    const { label, description, copiedLabel, isLoading = false } = props
    const fieldRef = useRef<HTMLSpanElement | null>(null)
    const [copiedValue, setCopiedValue] = useState<string | null>(null)

    if (props.token === undefined) {
        const swatch = (
            <HeroColorSwatch
                aria-label={label}
                colorName={label}
                color={props.color}
                shape="square"
                size="sm"
                data-component="ColorSwatch"
                data-tier="leaf"
            />
        )
        return isLoading ? <SkeletonPlaceholder shape="block">{swatch}</SkeletonPlaceholder> : swatch
    }

    const tokenStyle = { "--_swatch-fill": `var(${props.token})` } as CSSProperties
    const copy = () => {
        const field = fieldRef.current
        const value = field === null ? "" : getComputedStyle(field).backgroundColor
        setCopiedValue(value)
        if (value !== "") void navigator.clipboard?.writeText(value)
    }

    const body = (
        <>
            <span ref={fieldRef} className="starci-core-color-swatch-field" style={tokenStyle}>
                {copiedLabel !== undefined && copiedValue !== null ? (
                    <span className="starci-core-color-swatch-copied" role="status" aria-live="polite">
                        {`${copiedLabel} ${copiedValue}`}
                    </span>
                ) : null}
            </span>
            <span className="starci-core-color-swatch-words">
                <span className="starci-core-color-swatch-name">{label}</span>
                {description === undefined ? null : (
                    <span className="starci-core-color-swatch-description">{description}</span>
                )}
            </span>
        </>
    )

    const tokenSwatch =
        copiedLabel === undefined ? (
            <div
                className="starci-core-color-swatch"
                data-component="ColorSwatch"
                data-grammar-swatch-mode="token"
                data-tier="leaf"
                role="img"
                aria-label={description === undefined ? label : `${label}: ${description}`}
            >
                {body}
            </div>
        ) : (
            <button
                type="button"
                className="starci-core-color-swatch"
                data-component="ColorSwatch"
                data-grammar-swatch-mode="token"
                data-grammar-swatch-copyable="true"
                data-tier="leaf"
                onClick={copy}
            >
                {body}
            </button>
        )

    return isLoading ? <SkeletonPlaceholder shape="block">{tokenSwatch}</SkeletonPlaceholder> : tokenSwatch
}

/**
 * A named preview of an actual color value or a registered CSS design token, optionally copyable on press.
 * Use when the colour is itself the fact (a brand or theme colour), its name and value in words beside it; not for a state: `Badge`; to choose one: `RadioGroup` or `ColorPicker`.
 */
export const ColorSwatch = withRegionLoading(ColorSwatchInner)
