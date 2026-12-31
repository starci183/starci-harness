"use client"

import type { CSSProperties } from "react"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { useRegionOwnsBusy, withRegionLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** One layer of a `LayerStack`: a picture of one tier of a system (an isometric slab), drawn decoratively inside the stack's one picture. */
export type LayerStackLayer = {
    readonly id: string
    /** The layer's picture. The stack is one picture named by its `label`, so the layer's own image carries no text alternative. */
    readonly src: string
}

export type LayerStackProps = NoChildren & {
    /** Names the whole picture for assistive technology (e.g. "NIVO OS: business, flows and the engine"). */
    readonly label: string
    /** The layers from the top of the stack down: the first is drawn above the others. Two or more. */
    readonly layers: readonly [LayerStackLayer, LayerStackLayer, ...LayerStackLayer[]]
    /** How far the layers have opened from packed (0, close together) to spread (1, apart with the light between them). Default 1. */
    readonly spread?: number
    /** The layer being explained now: it slides out and grows a little with a halo while the others fade. Omit when no layer is singled out. */
    readonly activeId?: string
    /** Skeleton parity: the stack keeps its box and draws one shimmer in it, no layer; `aria-busy` unless the region carries it. */
    readonly isLoading?: boolean
}

type LayerVars = CSSProperties & Readonly<Record<`--grammar-layer-stack-${string}`, string>>

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1)

/**
 * COMPOSITE - `LayerStack` (0.64.112, A21): the layers of a system drawn as stacked slabs, the first on top, one picture (`role="img"`). `spread` opens
 * them from packed to apart (a scroll story drives it from its step, inside `ScrollStage`); `activeId` singles one out: it slides out with a halo and the
 * others fade to the faded opacity; spread with none singled out, a beam of light joins them. Each layer floats gently while motion is allowed. Under reduced
 * motion the stack is still and complete: spread, every layer at full opacity, no float, no slide. Positions, distances and timing are the Grammar's tokens.
 */
const LayerStackInner = ({ label, layers, spread = 1, activeId, isLoading = false }: LayerStackProps) => {
    const ownsBusy = useRegionOwnsBusy()
    const open = clamp01(spread)
    const last = Math.max(1, layers.length - 1)
    const hasActive = activeId !== undefined && layers.some((layer) => layer.id === activeId)
    const vars: LayerVars = { "--grammar-layer-stack-spread": String(open) }
    if (isLoading) {
        return (
            <div
                className="starci-core-layer-stack"
                data-component="LayerStack"
                data-tier="composite"
                data-loading="true"
                role="img"
                aria-label={label}
                {...(ownsBusy ? {} : { "aria-busy": true })}
            >
                <span className="starci-core-layer-stack-skeleton" aria-hidden="true"><Skeleton shape="box" width="100%" height="100%" /></span>
            </div>
        )
    }
    return (
        <div
            className="starci-core-layer-stack"
            data-component="LayerStack"
            data-tier="composite"
            data-grammar-layer-stack-spread={open >= 1 ? "full" : open <= 0 ? "packed" : "moving"}
            data-grammar-layer-stack-active={hasActive ? "true" : undefined}
            role="img"
            aria-label={label}
            style={vars}
        >
            {/* Painted bottom first, so the first layer, given last in the DOM, stands on top with no z-index of its own. */}
            {[...layers].reverse().map((layer) => {
                const position = layers.indexOf(layer)
                const isActive = hasActive && layer.id === activeId
                const layerVars: LayerVars = {
                    "--grammar-layer-stack-position": String(position / last),
                    "--grammar-layer-stack-side": position % 2 === 0 ? "1" : "-1",
                }
                return (
                    <div
                        key={layer.id}
                        className="starci-core-layer-stack-layer"
                        data-grammar-layer-stack-position={String(position)}
                        data-active={isActive ? "true" : undefined}
                        aria-hidden="true"
                        style={layerVars}
                    >
                        {isActive ? <span className="starci-core-layer-stack-halo" /> : null}
                        <img className="starci-core-layer-stack-picture" src={layer.src} alt="" />
                    </div>
                )
            })}
            {open >= 1 && !hasActive ? <span className="starci-core-layer-stack-beam" aria-hidden="true" /> : null}
        </div>
    )
}

/** Use when one system is drawn as stacked layers that open on scroll, inside a `ScrollStage`; not when each step has its own picture: `StickyStory`. */
export const LayerStack = withRegionLoading(LayerStackInner)
