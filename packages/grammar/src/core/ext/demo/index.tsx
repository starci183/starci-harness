/**
 * `@starci/grammar/core/ext/demo`: optional product demonstration choreography extension of the core grammar
 * (`DemoStage`, `DemoStageScene`, `DemoStageSpotlight`, `DemoStagePointer`, `DemoStageBeam`, `DemoStageToast`,
 * `DemoStageTiles`, `DemoStageCarry`).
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

/** One tile of a `DemoStageTiles` field: where it rests on the stage, how it leans, and what it shows. */
export type DemoStageTile = {
    readonly id: string
    /** Left edge of the resting tile in stage coordinates. */
    readonly x: number
    /** Top edge of the resting tile in stage coordinates. */
    readonly y: number
    /** Resting lean in degrees (a small tilt, e.g. -3 to 3). Default 0. */
    readonly turn?: number
    /** The tile's picture (a tool's logo), drawn decoratively beside its name. */
    readonly image?: { readonly src: string; readonly alt: string }
    readonly name: string
    /** One quiet line under the name (what became of the tool). */
    readonly note?: string
}

/** How the field resolves: the tiles are drawn into the centre and fuse in an accent flash, or they fly apart outward. */
export type DemoStageTilesOutcome = "fuse" | "scatter"

export type DemoStageTilesProps = NoChildren & {
    /** Names the picture the field draws (e.g. "Six tools, each with its own login"). */
    readonly label: string
    readonly tiles: ReadonlyArray<DemoStageTile>
    /** The frame of the reel since the field began (a Remotion frame or a timer tick); every movement is derived from it. */
    readonly frame: number
    /** Logical width of the stage coordinate space. */
    readonly stageWidth: number
    /** Logical height of the stage coordinate space. */
    readonly stageHeight: number
    /** Dashed connector paths that tangle the tiles, as SVG path data in stage coordinates; their dash runs with the frame. */
    readonly tangle?: ReadonlyArray<string>
    /** How the field resolves once `resolveAt` is reached. */
    readonly outcome: DemoStageTilesOutcome
    /** The frame at which the resolution begins; omitted, the tiles keep bobbing in place. */
    readonly resolveAt?: number
}

export type DemoStageCarryProps = NoChildren & {
    /** The card being carried, drawn as a picture (a `BoardCardGhost` of the row the Board marks `carriedId`). */
    readonly card: ReactNode
    /** The card's rectangle where it was picked up, in stage coordinates. */
    readonly from: DemoStageRect
    /** The card's rectangle where it is put down, in stage coordinates. */
    readonly to: DemoStageRect
    /** Normalized travel from `from` to `to` (0 to 1); eased by the stage. */
    readonly progress: number
    /** Normalized lift of the card off the board (0 to 1); `<= 0` renders nothing, the card is back in its column. */
    readonly lift: number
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

/** The choreography of `DemoStageTiles`, in frames of the caller's clock: each tile enters `TILE_ENTER_STEP` after the one before it and takes `TILE_ENTER_SPAN`; a bob turns once every `TILE_BOB_PERIOD`; a resolution takes `TILE_RESOLVE_SPAN`, the fuse flash `TILE_FLASH_SPAN` from `TILE_FLASH_AT`. */
const TILE_ENTER_STEP = 5
const TILE_ENTER_SPAN = 14
const TILE_BOB_PERIOD = 14
const TILE_BOB_PHASE = 11
const TILE_RESOLVE_SPAN = 26
const TILE_FADE_AT = 16
const TILE_FLASH_AT = 14
const TILE_FLASH_SPAN = 20
const TANGLE_IN_SPAN = 24
const TANGLE_OUT_LEAD = 6

/** Where the pointer holds a carried card, as a share of its width and height. */
const CARRY_HOLD = { x: 0.55, y: 0.45 } as const

/** Where `frame` stands between `from` and `to`, clamped to 0..1. */
const between = (frame: number, from: number, to: number): number => (to <= from ? (frame >= to ? 1 : 0) : clamp01((frame - from) / (to - from)))

/** Smooth in and out. */
const ease = (t: number): number => t * t * (3 - 2 * t)

/**
 * A frame-driven field of tiles on a `DemoStage` (a soup of tools): the tiles enter one after another, lean and bob where they rest, may be tangled by dashed
 * paths whose dash runs with the frame, then resolve by the `outcome` fact: `fuse` draws them into the centre, spins and shrinks them into an accent flash;
 * `scatter` flings them outward, spinning. Every number comes from `frame`; lengths and turns are the stage's tokens. Under reduced motion the tiles rest,
 * fully drawn, with no movement and no resolution. The field is one picture (`role="img"` named by `label`).
 */
export const DemoStageTiles = ({ label, tiles, frame, stageWidth, stageHeight, tangle, outcome, resolveAt }: DemoStageTilesProps) => {
    const safeW = positive(stageWidth, 1200)
    const safeH = positive(stageHeight, 750)
    const f = Number.isFinite(frame) ? frame : 0
    const resolve = resolveAt === undefined ? 0 : between(f, resolveAt, resolveAt + TILE_RESOLVE_SPAN)
    const pull = ease(resolve)
    const flash = outcome === "fuse" && resolveAt !== undefined ? between(f, resolveAt + TILE_FLASH_AT, resolveAt + TILE_FLASH_AT + TILE_FLASH_SPAN) : 0
    const tangleShown = between(f, 0, TANGLE_IN_SPAN) * (resolveAt === undefined ? 1 : 1 - between(f, resolveAt - TANGLE_OUT_LEAD, resolveAt))
    const fieldVars: StageVars = {
        "--grammar-demo-stage-dash-run": String(-f),
        "--grammar-demo-stage-progress": String(tangleShown),
        "--grammar-demo-stage-flash": String(flash),
    }
    return (
        <div
            data-tier="frame"
            data-component="DemoStageTiles"
            data-contract="MOTION-1 MOTION-2 MOTION-3"
            className="starci-core-demo-stage-tiles"
            data-grammar-demo-stage-outcome={outcome}
            data-grammar-demo-stage-resolving={resolve > 0 ? "true" : undefined}
            role="img"
            aria-label={label}
            style={fieldVars}
        >
            {tangle !== undefined && tangle.length > 0 ? (
                <svg className="starci-core-demo-stage-tangle" viewBox={`0 0 ${String(safeW)} ${String(safeH)}`} aria-hidden="true" focusable="false">
                    {tangle.map((path) => <path key={path} className="starci-core-demo-stage-tangle-line" d={path} />)}
                </svg>
            ) : null}
            {tiles.map((tile, index) => {
                const enter = between(f, index * TILE_ENTER_STEP, index * TILE_ENTER_STEP + TILE_ENTER_SPAN)
                const bob = Math.sin((f + index * TILE_BOB_PHASE) / TILE_BOB_PERIOD) * (1 - pull)
                const dx = tile.x - safeW / 2
                const dy = tile.y - safeH / 2
                const length = Math.max(1, Math.hypot(dx, dy))
                const fade = outcome === "fuse" && resolveAt !== undefined ? 1 - between(f, resolveAt + TILE_FADE_AT, resolveAt + TILE_RESOLVE_SPAN) : 1 - resolve
                const vars: StageVars = {
                    "--grammar-demo-stage-x": `${String(tile.x)}px`,
                    "--grammar-demo-stage-y": `${String(tile.y)}px`,
                    "--grammar-demo-stage-turn": String(Number.isFinite(tile.turn) ? tile.turn : 0),
                    "--grammar-demo-stage-enter": String(enter),
                    "--grammar-demo-stage-bob": String(bob),
                    "--grammar-demo-stage-pull": String(outcome === "fuse" ? pull : 0),
                    "--grammar-demo-stage-fling": String(outcome === "scatter" ? resolve * resolve : 0),
                    "--grammar-demo-stage-dir-x": String(dx / length),
                    "--grammar-demo-stage-dir-y": String(dy / length),
                    "--grammar-demo-stage-side": index % 2 === 0 ? "-1" : "1",
                    "--grammar-demo-stage-presence": String(enter * fade),
                }
                return (
                    <div key={tile.id} className="starci-core-demo-stage-tile" data-grammar-demo-stage-tile={tile.id} aria-hidden="true" style={vars}>
                        {tile.image === undefined ? null : <img className="starci-core-demo-stage-tile-image" src={tile.image.src} alt="" />}
                        <span className="starci-core-demo-stage-tile-copy">
                            <span className="starci-core-demo-stage-tile-name">{tile.name}</span>
                            {tile.note === undefined || tile.note === "" ? null : <span className="starci-core-demo-stage-tile-note">{tile.note}</span>}
                        </span>
                    </div>
                )
            })}
            {flash > 0 && flash < 1 ? <span className="starci-core-demo-stage-flash" aria-hidden="true" /> : null}
        </div>
    )
}

/**
 * A card carried across a `DemoStage` by the pointer (a Board card moved to its next column in a reel): the card picture rides from its `from` rectangle to
 * its `to` rectangle as `progress` runs, lifted off the board by `lift` (it rises, leans, grows a little and casts a deeper shadow, all by the stage's tokens),
 * with the stage's pointer holding it. The card in the column stays the Board's: the Board hides it while its row is `carriedId`. Decorative: `aria-hidden`.
 */
export const DemoStageCarry = ({ card, from, to, progress, lift }: DemoStageCarryProps) => {
    const k = clamp01(lift)
    if (k <= 0) return null
    const t = ease(clamp01(progress))
    const at = {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
        width: Math.max(0, from.width + (to.width - from.width) * t),
        height: Math.max(0, from.height + (to.height - from.height) * t),
    }
    const vars: StageVars = {
        "--grammar-demo-stage-x": `${String(at.x)}px`,
        "--grammar-demo-stage-y": `${String(at.y)}px`,
        "--grammar-demo-stage-target-width": `${String(at.width)}px`,
        "--grammar-demo-stage-target-height": `${String(at.height)}px`,
        "--grammar-demo-stage-lift": String(k),
    }
    return (
        <div data-tier="frame" data-component="DemoStageCarry" data-contract="MOTION-2 MOTION-3" className="starci-core-demo-stage-carry" aria-hidden="true" inert style={vars}>
            <div className="starci-core-demo-stage-carry-card">{card}</div>
            <DemoStagePointer target={{ x: at.x + at.width * CARRY_HOLD.x, y: at.y + at.height * CARRY_HOLD.y }} progress={1} isPressed />
        </div>
    )
}
