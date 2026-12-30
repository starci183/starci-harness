// One shape drawn live: its frame is made when it comes near the window, few at once, and thrown away far from it. Its place keeps its height before it is drawn.
import { Text } from "@starci/grammar/core"
import { useEffect, useRef, useState } from "react"
import type { ReactElement } from "react"
import { fill } from "../labels.ts"
import type { Labels } from "../labels.ts"
import type { Box, FrameMessage } from "../frame/job.ts"
import type { Shape, ShapeWidth } from "../shape.ts"
import { frameQueue, fromMiddle, liveSet } from "./frameQueue.ts"

const HEIGHTS: Readonly<Record<ShapeWidth, number>> = { "1440": 900, "390": 844 }
/** A frame that says nothing for this long is told so. */
const PATIENCE = 40_000
/** A tile shrinks a tall shape no further than this: it shows the upper part and lets its lower edge fade. */
const READABLE = 0.6
/** A scroll holds new frames back for this long. */
const SCROLL_REST = 200

const isPhone = window.innerWidth < 600
// nothing draws before the book itself has painted; the first frame draws alone, then two at a time
let isOpen = false
let hasShown = false
const queue = frameQueue(() => (isOpen ? (hasShown ? 2 : 1) : 0))
const stage = liveSet(() => (isPhone ? 4 : 12), () => window.innerHeight)

requestAnimationFrame(() => {
    setTimeout(() => {
        isOpen = true
        queue.hold(0)
    }, 0)
})

let rest: ReturnType<typeof setTimeout> | undefined
const moved = (): void => {
    queue.hold(SCROLL_REST)
    clearTimeout(rest)
    rest = setTimeout(stage.refresh, SCROLL_REST / 2)
}
window.addEventListener("scroll", moved, { capture: true, passive: true })
window.addEventListener("resize", moved)

interface Drawn {
    readonly box: Box | null
    /** The colour the shape stands on in the app. */
    readonly ground: string
    /** The height the frame's window grew to. */
    readonly grown: number
    readonly why: string | null
}

/** What was drawn before, so a place keeps its size when its frame is made again. */
const known = new Map<string, Drawn>()

/** Whether this place holds a frame now. */
function useLive(node: HTMLElement | null): boolean {
    const [isLive, setLive] = useState(false)
    useEffect(() => {
        if (node === null) return
        return stage.join({
            place: () => (node.clientWidth === 0 ? null : node.getBoundingClientRect()),
            set: setLive,
        })
    }, [node])
    return isLive
}

/** White, in any of the ways a browser writes it: such a tile needs a line to part it from the pane. */
const isWhite = (ground: string): boolean => /^(?:rgb\(255, 255, 255\)|oklch\(1 |oklab\(1 |lab\(100 )/u.test(ground)

export interface FrameProps {
    /** The app whose bundle draws the shape. */
    readonly app: string
    readonly shape: Shape
    readonly width: ShapeWidth
    readonly labels: Labels
    /** The place the shape is fitted whole into, as width to height; none draws it at its own height, pressable. */
    readonly field?: "4:3" | "3:4"
}

export function ShapeFrame({ app, shape, width, labels, field }: FrameProps): ReactElement {
    const key = `${app}/${shape.file}@${width}`
    const [place, setPlace] = useState<HTMLDivElement | null>(null)
    const [space, setSpace] = useState(0)
    const [drawn, setDrawn] = useState<{ readonly key: string; readonly value: Drawn } | null>(null)
    const [turn, setTurn] = useState<string | null>(null)
    const frame = useRef<HTMLIFrameElement>(null)
    const release = useRef<() => void>(() => undefined)
    const isLive = useLive(place)
    const value = drawn?.key === key ? drawn.value : (known.get(key) ?? { box: null, ground: "", grown: HEIGHTS[width], why: shape.broken })
    const pixels = Number(width)

    useEffect(() => {
        if (place === null) return
        const measure = new ResizeObserver(() => { setSpace(place.clientWidth) })
        measure.observe(place)
        return () => { measure.disconnect() }
    }, [place])

    useEffect(() => {
        if (!isLive || place === null || shape.broken !== null) return
        release.current = queue.ask({ distance: () => fromMiddle(place.getBoundingClientRect(), window.innerHeight), start: () => { setTurn(key) } })
        return () => {
            release.current()
            setTurn(null)
        }
    }, [isLive, place, key, shape.broken])

    useEffect(() => {
        if (turn !== key) return
        const keep = (next: Drawn): void => {
            known.set(key, next)
            setDrawn({ key, value: next })
        }
        let grown = known.get(key)?.grown ?? HEIGHTS[width]
        const late = setTimeout(() => {
            keep({ box: null, ground: "", grown, why: `${String(PATIENCE / 1000)} s` })
            release.current()
        }, PATIENCE)
        const hear = (event: MessageEvent<Partial<FrameMessage> | null>): void => {
            if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow || event.data?.t !== "shape") return
            const said = event.data as FrameMessage
            if (said.phase === "size") {
                grown = said.want
                frame.current.style.setProperty("block-size", `${String(grown)}px`)
                return
            }
            hasShown = true
            queue.hold(0)
            if (said.phase === "paint") {
                keep({ box: said.box, ground: said.ground, grown, why: null })
                return
            }
            clearTimeout(late)
            keep(said.ok ? { box: said.box, ground: said.ground, grown, why: null } : { box: null, ground: "", grown, why: said.why })
            release.current()
        }
        window.addEventListener("message", hear)
        return () => {
            clearTimeout(late)
            window.removeEventListener("message", hear)
        }
    }, [turn, key, width])

    const box = value.box ?? { x: 0, y: 0, width: pixels, height: width === "390" ? 640 : 900 }
    const ratio = field === undefined ? null : field === "4:3" ? 3 / 4 : 4 / 3
    const fieldHeight = ratio === null ? 0 : Math.round(space * ratio)
    // in a field: whole where that stays readable, else its upper part; outside one: as wide as there is room for; never larger than it is
    const scale = ratio === null ? Math.min(1, (space || pixels) / box.width) : Math.min(1, space / box.width, Math.max(fieldHeight / box.height, READABLE))
    const tall = Math.round(box.height * scale)
    const isCut = ratio !== null && tall > fieldHeight + 1
    const height = ratio === null ? tall : fieldHeight
    const isDrawn = value.box !== null
    const words = value.why === null ? (isDrawn ? null : labels.shapeDrawing) : fill(labels.shapeNotDrawn, { why: value.why })
    const names = ["sg-live", field === undefined ? "" : "sg-live-field", isCut ? "sg-live-cut" : "", isWhite(value.ground) ? "sg-live-lined" : ""].filter((name) => name !== "")
    return (
        <div ref={setPlace} className={names.join(" ")} style={{ blockSize: value.why === null ? height : undefined, background: value.ground === "" ? undefined : value.ground }} data-shape={shape.file} data-state={value.why !== null ? "failed" : isDrawn ? "ok" : "drawing"}>
            {words === null ? null : (
                <span className="sg-live-words">
                    <Text as="span" role="caption" tone="muted">{words}</Text>
                </span>
            )}
            {turn === key && value.why === null ? (
                <span className="sg-live-window" style={{ inlineSize: Math.round(box.width * scale), blockSize: isCut ? fieldHeight : tall }} aria-hidden={field === undefined ? undefined : true}>
                    <iframe
                        ref={frame}
                        title={shape.title}
                        src={`${import.meta.env.BASE_URL}frames/${app}/shape.html?s=${encodeURIComponent(shape.file)}&w=${width}`}
                        tabIndex={field === undefined ? 0 : -1}
                        style={{ inlineSize: pixels, blockSize: value.grown, transform: `scale(${String(scale)}) translate(${String(-box.x)}px, ${String(-box.y)}px)`, visibility: isDrawn ? "visible" : "hidden", pointerEvents: field === undefined ? "auto" : "none" }}
                    />
                </span>
            ) : null}
        </div>
    )
}
