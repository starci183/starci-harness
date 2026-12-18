/**
 * `@starci/grammar/core/ext/demo`: optional product demonstration choreography extension of the core grammar
 * (`DemoStage`, `DemoStageScene`, `DemoStageSpotlight`, `DemoStagePointer`, `DemoStageBeam`, `DemoStageToast`).
 * The ext imports core's icons and types; core and Common never import it. Import `@starci/grammar/core/ext/demo.css`
 * after the Grammar's styles.
 */
import type { CSSProperties, ReactNode } from "react"
import { HeroCheckCircle } from "../../leaf/Icon/heroicons.js"
import type { NoChildren } from "../../tier.js"

/** A 2D point in logical `DemoStage` coordinates. */
export type DemoStagePoint = {
    readonly x: number
    readonly y: number
}

/** A rectangular target region in logical `DemoStage` coordinates. */
export type DemoStageRect = {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

/** Camera focal point and zoom factor inside `DemoStage`. */
export type DemoStageCamera = {
    readonly x: number
    readonly y: number
    readonly zoom: number
}

/** Motion fact for a `DemoStageScene` layer. */
export type DemoStageMotion = "none" | "fade" | "rise" | "float"

/** Semantic tone for a `DemoStageToast` overlay. */
export type DemoStageToastTone = "neutral" | "success" | "info"

export type DemoStageProps = {
    /** Logical width of the stage coordinate space (e.g. 1200). */
    readonly width: number
    /** Logical height of the stage coordinate space (e.g. 750). */
    readonly height: number
    /** Accessible name for the product demonstration stage. */
    readonly label: string
    /** Optional camera focus and zoom in stage coordinates. */
    readonly camera?: DemoStageCamera
    /** Optional normalized visibility progress (0 to 1, default 1) for stage cross-fades. */
    readonly presence?: number
    /** Whether the stage applies subtle ambient float motion (cancelled under reduced motion). */
    readonly isAmbientFloat?: boolean
    /** Stage layers and choreography overlays. */
    readonly children: ReactNode
}

export type DemoStageSceneProps = {
    /** Normalized visibility progress (0 to 1, default 1) for cross-fade or entrance choreography. */
    readonly presence?: number
    /** How this layer enters or moves (`none`, `fade`, `rise`, `float`); cancelled under reduced motion. */
    readonly motion?: DemoStageMotion
    /** Whether this scene is currently active; inactive scenes are hidden from assistive technology and inert. */
    readonly isActive?: boolean
    /** Scene content. */
    readonly children: ReactNode
}

export type DemoStageSpotlightProps = NoChildren & {
    /** Target control or row rectangle in stage coordinates. */
    readonly target: DemoStageRect
    /** Normalized reveal and dim progress (0 to 1); `<= 0` renders nothing. */
    readonly progress: number
    /** Optional completion emphasis pulse on the highlighted region. */
    readonly isCelebrating?: boolean
}

export type DemoStagePointerProps = NoChildren & {
    /** Current cursor position in stage coordinates. */
    readonly target: DemoStagePoint
    /** Normalized visibility progress (0 to 1); `<= 0` renders nothing. */
    readonly progress: number
    /** Whether the pointer is currently pressing down. */
    readonly isPressed?: boolean
    /** Normalized press-ring ripple progress (0 to 1); draws expanding ring when between 0 and 1. */
    readonly pressProgress?: number
    /** Whether the press represents a confirmed approval action (renders success confirmation cue). */
    readonly isConfirmed?: boolean
}

export type DemoStageBeamProps = NoChildren & {
    /** Origin point in stage coordinates. */
    readonly from: DemoStagePoint
    /** Destination point in stage coordinates. */
    readonly to: DemoStagePoint
    /** Logical width of the stage coordinate space. */
    readonly stageWidth: number
    /** Logical height of the stage coordinate space. */
    readonly stageHeight: number
    /** Normalized beam visibility and travel progress (0 to 1); `<= 0` renders nothing. */
    readonly progress: number
    /** Optional normalized arrival pulse progress (0 to 1) at the destination. */
    readonly arrivalProgress?: number
}

export type DemoStageToastProps = NoChildren & {
    /** Status or confirmation message shown over the stage. */
    readonly message: string
    /** Normalized visibility and rise progress (0 to 1); `<= 0` renders nothing. */
    readonly progress: number
    /** Optional horizontal anchor in stage pixels; omitted centres the toast horizontally. */
    readonly x?: number
    /** Meaning tone of the toast (`neutral`, `success`, `info`). Default `neutral`. */
    readonly tone?: DemoStageToastTone
}

type StageVars = CSSProperties & Readonly<Record<`--grammar-demo-stage-${string}`, string>>

const clamp01 = (value: number): number => {
    if (!Number.isFinite(value)) return 0
    return Math.min(1, Math.max(0, value))
}

const positive = (value: number, fallback: number): number => (Number.isFinite(value) && value > 0 ? value : fallback)

/**
 * Bounded coordinate-space frame for choreographed product demonstrations (Remotion reels and interactive walkthroughs),
 * hosting camera framing, scene cross-fades, spotlights, pointers, connector beams and stage toasts without raw app styles.
 */
export const DemoStage = ({
    width,
    height,
    label,
    camera,
    presence = 1,
    isAmbientFloat = false,
    children,
}: DemoStageProps) => {
    const safeW = positive(width, 1200)
    const safeH = positive(height, 750)
    const safePresence = clamp01(presence)
    const zoom = camera !== undefined && Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1
    const cx = camera !== undefined && Number.isFinite(camera.x) ? camera.x : safeW / 2
    const cy = camera !== undefined && Number.isFinite(camera.y) ? camera.y : safeH / 2
    const tx = safeW / 2 - cx * zoom
    const ty = safeH / 2 - cy * zoom

    const vars: StageVars = {
        "--grammar-demo-stage-width": `${String(safeW)}px`,
        "--grammar-demo-stage-height": `${String(safeH)}px`,
        "--grammar-demo-stage-presence": String(safePresence),
        "--grammar-demo-stage-tx": `${String(tx)}px`,
        "--grammar-demo-stage-ty": `${String(ty)}px`,
        "--grammar-demo-stage-zoom": String(zoom),
    }

    return (
        <div
            data-tier="frame"
            data-component="DemoStage"
            data-contract="MOTION-1 MOTION-2 MOTION-3"
            className="starci-core-demo-stage"
            data-grammar-demo-stage-float={isAmbientFloat ? "true" : undefined}
            role="region"
            aria-label={label}
            style={vars}
        >
            <div className="starci-core-demo-stage-canvas">{children}</div>
        </div>
    )
}

/** One layer or scene inside a `DemoStage`, owning cross-fade, entrance rise or ambient float motion. */
export const DemoStageScene = ({
    presence = 1,
    motion = "none",
    isActive = true,
    children,
}: DemoStageSceneProps) => {
    const safePresence = clamp01(presence)
    const vars: StageVars = {
        "--grammar-demo-stage-presence": String(safePresence),
    }
    return (
        <div
            data-tier="frame"
            data-component="DemoStageScene"
            data-contract="MOTION-1 MOTION-2 MOTION-3"
            className="starci-core-demo-stage-scene"
            data-grammar-demo-stage-motion={motion}
            data-active={isActive ? "true" : "false"}
            aria-hidden={isActive ? undefined : "true"}
            inert={isActive ? undefined : true}
            style={vars}
        >
            {children}
        </div>
    )
}

/** Dimmed surround with a lit highlight ring around a target rectangle inside a `DemoStage`. */
export const DemoStageSpotlight = ({ target, progress, isCelebrating = false }: DemoStageSpotlightProps) => {
    const k = clamp01(progress)
    if (k <= 0) return null
    const vars: StageVars = {
        "--grammar-demo-stage-x": `${String(target.x)}px`,
        "--grammar-demo-stage-y": `${String(target.y)}px`,
        "--grammar-demo-stage-target-width": `${String(Math.max(0, target.width))}px`,
        "--grammar-demo-stage-target-height": `${String(Math.max(0, target.height))}px`,
        "--grammar-demo-stage-progress": String(k),
    }
    return (
        <div
            data-tier="frame"
            data-component="DemoStageSpotlight"
            data-contract="MOTION-2 MOTION-3"
            className="starci-core-demo-stage-spotlight"
            data-grammar-demo-stage-celebrating={isCelebrating ? "true" : undefined}
            aria-hidden="true"
            style={vars}
        />
    )
}

/** Choreographed pointer cursor with press state and expanding ripple inside a `DemoStage`. */
export const DemoStagePointer = ({
    target,
    progress,
    isPressed = false,
    pressProgress = 0,
    isConfirmed = false,
}: DemoStagePointerProps) => {
    const k = clamp01(progress)
    if (k <= 0) return null
    const ring = clamp01(pressProgress)
    const vars: StageVars = {
        "--grammar-demo-stage-x": `${String(target.x)}px`,
        "--grammar-demo-stage-y": `${String(target.y)}px`,
        "--grammar-demo-stage-progress": String(k),
        "--grammar-demo-stage-ring": String(ring),
    }
    return (
        <span
            data-tier="frame"
            data-component="DemoStagePointer"
            data-contract="MOTION-2 MOTION-3"
            className="starci-core-demo-stage-pointer"
            data-grammar-demo-stage-pressed={isPressed ? "true" : undefined}
            data-grammar-demo-stage-confirmed={isConfirmed ? "true" : undefined}
            aria-hidden="true"
            style={vars}
        >
            {ring > 0 && ring < 1 ? <span className="starci-core-demo-stage-pointer-ring" /> : null}
            <svg className="starci-core-demo-stage-pointer-glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path
                    d="M5 3l14 7.5-6.2 1.7L10 18.5z"
                    fill="var(--foreground)"
                    stroke="var(--background)"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                />
            </svg>
        </span>
    )
}

/** Curved connector beam with traveling pulse between two stage coordinates inside a `DemoStage`. */
export const DemoStageBeam = ({
    from,
    to,
    stageWidth,
    stageHeight,
    progress,
    arrivalProgress = 0,
}: DemoStageBeamProps) => {
    const k = clamp01(progress)
    if (k <= 0) return null
    const safeW = positive(stageWidth, 1200)
    const safeH = positive(stageHeight, 750)
    const land = clamp01(arrivalProgress)
    const bend = (from.x + to.x) / 2
    const path = `M${String(from.x)} ${String(from.y)} C ${String(bend)} ${String(from.y)}, ${String(bend)} ${String(to.y)}, ${String(to.x)} ${String(to.y)}`
    const travelX = from.x + (to.x - from.x) * k
    const travelY = from.y + (to.y - from.y) * k
    const vars: StageVars = {
        "--grammar-demo-stage-progress": String(k),
    }
    return (
        <svg
            data-tier="frame"
            data-component="DemoStageBeam"
            data-contract="MOTION-2 MOTION-3"
            className="starci-core-demo-stage-beam"
            viewBox={`0 0 ${String(safeW)} ${String(safeH)}`}
            aria-hidden="true"
            focusable="false"
            style={vars}
        >
            <path className="starci-core-demo-stage-beam-glow" d={path} />
            <path className="starci-core-demo-stage-beam-line" d={path} />
            <circle className="starci-core-demo-stage-beam-anchor" cx={from.x} cy={from.y} r={5} />
            {k > 0 && k < 1 ? <circle className="starci-core-demo-stage-beam-pulse" cx={travelX} cy={travelY} r={7} /> : null}
            {land > 0 && land < 1 ? (
                <circle className="starci-core-demo-stage-beam-arrival" cx={to.x} cy={to.y} r={8 + land * 36} opacity={1 - land} />
            ) : null}
        </svg>
    )
}

/** Floating confirmation or status pill anchored over a `DemoStage`. */
export const DemoStageToast = ({ message, progress, x, tone = "neutral" }: DemoStageToastProps) => {
    const k = clamp01(progress)
    if (k <= 0) return null
    const vars: StageVars = {
        "--grammar-demo-stage-progress": String(k),
        ...(x === undefined ? {} : { "--grammar-demo-stage-toast-x": `${String(x)}px` }),
    }
    return (
        <div
            data-tier="frame"
            data-component="DemoStageToast"
            data-contract="MOTION-2 MOTION-3"
            className="starci-core-demo-stage-toast"
            data-grammar-demo-stage-tone={tone}
            role="status"
            aria-live="polite"
            style={vars}
        >
            {tone === "success" ? <HeroCheckCircle className="starci-core-demo-stage-toast-icon" aria-hidden="true" /> : null}
            <span className="starci-core-demo-stage-toast-text">{message}</span>
        </div>
    )
}
