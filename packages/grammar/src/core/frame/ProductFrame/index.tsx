"use client"

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { SurfaceNesting } from "../../surfaceContext.js"

export type ProductFrameProps = {
    /** The framed product screen rendered at its design viewport size (`width` × `height`). */
    readonly children: ReactNode
    /** Design viewport width of the framed screen in CSS pixels (positive finite number, e.g. `1000` or `1240`). */
    readonly width: number
    /** Design viewport height of the framed screen in CSS pixels (positive finite number, e.g. `690` or `855`). */
    readonly height: number
    /** Accessible name of the framed screen region (`role="region"` and `aria-label` when provided). */
    readonly label?: string
    /** Optional window title bar label above the viewport (e.g. `"app.nivo.vn · Lead"`). */
    readonly title?: string
    /** Optional trailing controls in the title bar (e.g. a replay `Button` or status `Badge`). */
    readonly actions?: ReactNode
    /** Optional footer band below the framed viewport (e.g. a caption or step note). */
    readonly footer?: ReactNode
    /** Optional DOM `id` placed on the outer frame. */
    readonly id?: string
    /** Optional test identifier placed on the outer frame. */
    readonly "data-testid"?: string
}

const POSITIVE_FALLBACK = 1
const SCALE_EPSILON = 0.0005

const positiveDimension = (value: number): number => (Number.isFinite(value) && value > 0 ? value : POSITIVE_FALLBACK)

const scaleFor = (measuredWidth: number, designWidth: number): number =>
    measuredWidth > 0 ? Math.min(1, measuredWidth / designWidth) : 1

/**
 * Use when a live screen of our own product is scaled into a slot; not for another company's screen: `Fragment`.
 *
 * FRAME - `ProductFrame`: holds a product screen at its design viewport size (`width` × `height`) and scales the whole block
 * proportionally to fit its container via `ResizeObserver`, with Grammar's own border edge, surface corner radius, elevation
 * shadow and clipping. The framed screen runs inside its own surface nesting scope so real Grammar compositions (pages, cards,
 * boards, dialogs) render cleanly inside demos and product showcases.
 */
export const ProductFrame = ({
    children,
    width,
    height,
    label,
    title,
    actions,
    footer,
    id,
    "data-testid": testId,
}: ProductFrameProps) => {
    const designWidth = positiveDimension(width)
    const designHeight = positiveDimension(height)
    const viewportRef = useRef<HTMLDivElement>(null)
    const [scale, setScale] = useState<number>(1)

    useEffect(() => {
        const node = viewportRef.current
        if (node === null) return undefined

        const update = (measuredWidth: number): void => {
            const next = scaleFor(measuredWidth, designWidth)
            setScale((previous) => (Math.abs(next - previous) > SCALE_EPSILON ? next : previous))
        }

        update(node.getBoundingClientRect().width)

        if (typeof ResizeObserver === "undefined") return undefined
        const observer = new ResizeObserver((entries) => {
            const entry = entries[0]
            if (entry === undefined) return
            const inlineSize = entry.contentBoxSize?.[0]?.inlineSize
            const measured = typeof inlineSize === "number" && inlineSize > 0 ? inlineSize : entry.contentRect.width
            update(measured)
        })
        observer.observe(node)
        return () => {
            observer.disconnect()
        }
    }, [designWidth])

    const hasBar = title !== undefined || actions !== undefined
    const frameVars = {
        "--_product-frame-width": `${String(designWidth)}px`,
        "--_product-frame-height": `${String(designHeight)}px`,
        "--_product-frame-aspect": `${String(designWidth)} / ${String(designHeight)}`,
        "--_product-frame-scale": String(scale),
    } as CSSProperties

    return (
        <div
            id={id}
            data-testid={testId}
            {...(label === undefined ? {} : { role: "region", "aria-label": label })}
            className="starci-core-product-frame"
            style={frameVars}
            data-tier="frame"
            data-component="ProductFrame"
            data-grammar-product-frame-width={String(designWidth)}
            data-grammar-product-frame-height={String(designHeight)}
            data-grammar-product-frame-scaled={scale < 1 ? "true" : "false"}
        >
            {hasBar ? (
                <div className="starci-core-product-frame-bar" data-grammar-product-frame-bar="true">
                    <span className="starci-core-product-frame-dots" aria-hidden="true">
                        <span className="starci-core-product-frame-dot" />
                        <span className="starci-core-product-frame-dot" />
                        <span className="starci-core-product-frame-dot" />
                    </span>
                    {title === undefined ? null : <span className="starci-core-product-frame-title">{title}</span>}
                    {actions === undefined ? null : <span className="starci-core-product-frame-actions">{actions}</span>}
                </div>
            ) : null}
            <div ref={viewportRef} className="starci-core-product-frame-viewport" data-grammar-product-frame-viewport="true">
                <div className="starci-core-product-frame-stage" data-grammar-product-frame-stage="true">
                    <SurfaceNesting host="chrome">{children}</SurfaceNesting>
                </div>
            </div>
            {footer === undefined ? null : (
                <div className="starci-core-product-frame-footer" data-grammar-product-frame-footer="true">
                    {footer}
                </div>
            )}
        </div>
    )
}
