import { cn } from "@heroui/react"
import type { CSSProperties, ReactNode } from "react"

export type BarTrackSize = "sm" | "md" | "lg"
export type BarTrackKind = "continuous" | "segments" | "range"
export type BarFillTone = "accent" | "info" | "success" | "warning" | "danger" | "neutral" | "foreground" | "ink" | "muted"

export type BarTrackProps = {
    readonly className?: string | undefined
    readonly size?: BarTrackSize | undefined
    readonly kind?: BarTrackKind | undefined
    readonly style?: CSSProperties | undefined
    readonly children?: ReactNode
}

/**
 * Shared internal measure track for Progress, Meter, ProportionBar, SegmentBar, FunnelChart and IntervalChart.
 * Draws the one measure track height (`--grammar-bar-{sm,md,lg}`), corner (`--grammar-bar-radius-{sm,md,lg}`) and
 * empty ground (`--grammar-bar-track`), and declares the component-private `--_bar-fill` default (`--accent`, Decision 9).
 */
export const BarTrack = ({ className, size = "md", kind = "continuous", style, children }: BarTrackProps) => (
    <span
        aria-hidden="true"
        className={cn("starci-core-bar-track", className)}
        data-grammar-bar-track="true"
        data-grammar-bar-size={size}
        data-grammar-bar-kind={kind}
        style={style}
    >
        {children}
    </span>
)

export type BarFillProps = {
    readonly className?: string | undefined
    readonly tone?: BarFillTone | string | undefined
    readonly kind?: "solid" | "range" | undefined
    readonly isSkeleton?: boolean | undefined
    readonly style?: CSSProperties | undefined
    readonly children?: ReactNode
}

/** Shared internal filled bar or segment reading `--_bar-fill` (default `--accent` for measure fills, Decision 9). */
export const BarFill = ({ className, tone, kind = "solid", isSkeleton = false, style, children }: BarFillProps) => (
    <span
        className={cn("starci-core-bar-fill", className)}
        data-grammar-bar-fill="true"
        data-grammar-bar-fill-kind={kind}
        {...(tone === undefined || isSkeleton ? {} : { "data-grammar-tone": tone })}
        {...(isSkeleton ? { "data-grammar-skeleton": "true" } : {})}
        style={style}
    >
        {children}
    </span>
)

export type BarSegmentProps = {
    readonly className?: string
    readonly isFilled: boolean
    readonly dataAttrs?: Readonly<Record<string, string>>
}

/** Shared internal discrete segment for stepped Progress and segmented Meter. */
export const BarSegment = ({ className, isFilled, dataAttrs }: BarSegmentProps) => (
    <span
        aria-hidden="true"
        className={cn("starci-core-bar-segment", className)}
        data-grammar-bar-segment={isFilled ? "filled" : "empty"}
        {...dataAttrs}
    />
)
