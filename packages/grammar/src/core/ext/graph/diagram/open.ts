/**
 * The first view of a diagram (pure). The fit rule (Next UI audit round 3, 2026-11-25: a tall drawing opened at 100% with its last node cut by the frame
 * and under the controls row; a wide one opened at the readable floor cut on both sides):
 *
 * 1. The whole drawing is always in view at the first view: CONTAIN-FIT, zoom = min(1, roomWidth / width, roomHeight / height), centred in the room. No
 *    node is cut on any side, and the room leaves the controls row (`INSETS.bottom`) clear, so the buttons never stand over the drawing.
 * 2. Height is bought first: the canvas grows to hold the drawing at its WIDTH fit (`canvasHeight`), up to `TALLEST` (45rem) or `TALLEST_ON_PHONE`
 *    (35rem, so a finger still reaches the page past it). A tall drawing therefore shrinks only when even the tallest canvas cannot hold it.
 * 3. Width is bought by the layout: a flowchart or state diagram is laid out top-down on a phone, and elsewhere when that opens it larger than across
 *    (`betterTopDown`).
 * 4. A drawing that needs a zoom under `READABLE_ZOOM` (0.85, caption words under 11px) opens whole and small in a wide frame: the reader zooms in with +,
 *    pinch or a double tap. Reset (0) returns to the first view.
 * 5. A phone opens the drawing fitted to its WIDTH, so nothing is cut on the left or the right; a tall one runs on below. Only a drawing that would need less
 *    than `LEAST_WIDTH_FIT`, or one that is read table by table (`isRead`, an entity diagram), opens at the readable zoom on its start step and is panned. The
 *    controls stand along the top (`insetsFor`) and the legend of kinds stands under the canvas.
 */

export interface Size {
    readonly width: number
    readonly height: number
}

/** A drawing to open: its size, and whether it is read box by box (an entity diagram), so a phone never shrinks it under the readable zoom. */
export interface Drawing extends Size {
    readonly isRead?: boolean
}

export interface Box extends Size {
    readonly x: number
    readonly y: number
}

/** The room round the drawing at the first view: the controls row along the bottom (40 + 2 x 8) stays clear of the drawing. */
export const INSETS = { top: 16, right: 16, bottom: 64, left: 16 } as const

/** The frame width under which the canvas keeps to the phone's tallest and its phone first view. */
const PHONE_FRAME = 480

/** Whether a frame of that width is a phone's. */
export const isPhoneFrame = (frameWidth: number): boolean => frameWidth < PHONE_FRAME

/**
 * The room round the drawing in a frame of that width. Under the phone width the controls stand along the TOP (an app's sticky bottom bar cannot cover them)
 * and the legend of kinds stands under the canvas, so the bottom keeps no row.
 */
export const insetsFor = (frameWidth: number): Insets => (isPhoneFrame(frameWidth) ? { ...INSETS, top: INSETS.bottom, bottom: INSETS.top } : INSETS)

export interface Insets {
    readonly top: number
    readonly right: number
    readonly bottom: number
    readonly left: number
}

/** The least zoom the canvas offers to the reader's zoom out; a first view that needs less (a very large drawing) lowers it to its own zoom. */
export const LEAST_OPEN_ZOOM = 0.2

/** The zoom under which caption-role words (13px) fall under 11px: the readable zoom a layout aims for (a flowchart turned top-down to reach it). */
export const READABLE_ZOOM = 0.85

/** The least zoom a phone fits a drawing's width at; under it even the shapes are lost, so the drawing opens at the readable zoom and is panned. */
const LEAST_WIDTH_FIT = 0.4

/** The tallest the canvas grows to fit a drawing (45rem), and on a phone (35rem: a finger on it pans, so the page must stay in reach past it). */
export const TALLEST = 720
export const TALLEST_ON_PHONE = 560

const roomOf = (frame: Size, insets: Insets = INSETS): Size => ({ width: frame.width - insets.left - insets.right, height: frame.height - insets.top - insets.bottom })

/** The zoom that fits the drawing's width in a frame of that width, at 100% or less. */
const widthFit = (frameWidth: number, drawing: Size): number => Math.min(1, (frameWidth - INSETS.left - INSETS.right) / Math.max(1, drawing.width))

/** The zoom of the first view in a frame: contain-fit, the whole drawing at 100% or less, whatever that zoom is (rule 1). */
export const openZoom = (frame: Size, drawing: Size, insets: Insets = INSETS): number => {
    const room = roomOf(frame, insets)
    return Math.max(0.01, Math.min(1, room.width / Math.max(1, drawing.width), room.height / Math.max(1, drawing.height)))
}

/** The zoom a phone opens a drawing at (rule 5). */
const phoneZoom = (frameWidth: number, drawing: Drawing): number => {
    const fit = widthFit(frameWidth, drawing)
    return fit < LEAST_WIDTH_FIT || drawing.isRead === true ? Math.max(READABLE_ZOOM, fit) : fit
}

/** The canvas height for a frame width: the drawing at its width fit plus the insets, between the reserved box and the tallest (rule 2). */
export const canvasHeight = (frameWidth: number, drawing: Drawing, reserved: number): number => {
    const isPhone = isPhoneFrame(frameWidth)
    const tallest = isPhone ? TALLEST_ON_PHONE : TALLEST
    const insets = insetsFor(frameWidth)
    const zoom = isPhone ? phoneZoom(frameWidth, drawing) : widthFit(frameWidth, drawing)
    // Rounded up: a canvas rounded down would leave the height fit a hair under the width fit.
    return Math.ceil(Math.max(reserved, Math.min(Math.max(reserved, tallest), drawing.height * zoom + insets.top + insets.bottom)))
}

/** The zoom a drawing opens at in a frame of that width, once the canvas has grown for it (rules 1 and 2). */
export const fittedZoom = (frameWidth: number, drawing: Size, reserved = 0): number =>
    openZoom({ width: frameWidth, height: canvasHeight(frameWidth, drawing, reserved) }, drawing)

/**
 * Whether a graph laid out left to right is better laid out top-down for its frame (rule 3): across it would open under the readable zoom, and top-down it
 * opens larger. A phone lays every graph out top-down already.
 */
export const betterTopDown = (frameWidth: number, across: Size, down: Size): boolean => {
    const acrossZoom = fittedZoom(frameWidth, across)
    return acrossZoom < READABLE_ZOOM && fittedZoom(frameWidth, down) > acrossZoom
}

/** Whether a graph laid out left to right needs a top-down layout tried: its width does not fit the room at the readable zoom. */
export const needsTopDown = (frameWidth: number, drawing: Size): boolean => (frameWidth - INSETS.left - INSETS.right) / Math.max(1, drawing.width) < READABLE_ZOOM

/**
 * One axis of the first view: the drawing centred in the room when it fits; else the start step centred, without leaving empty room before the drawing's
 * start or after its end.
 */
const place = (start: number, room: number, drawn: number, anchor: number): number =>
    drawn <= room ? start + (room - drawn) / 2 : Math.min(start, Math.max(start + room - drawn, start + room / 2 - anchor))

/**
 * The first view in a frame: the contain-fit zoom, the drawing centred in the room on both axes. A phone fits the width (rule 5); what is still larger than
 * the frame opens on its start step (`entry`, else its top left) and the reader pans.
 */
export const openView = (frame: Size, drawing: Drawing & { readonly entry?: Box }): { readonly x: number; readonly y: number; readonly zoom: number } => {
    const insets = insetsFor(frame.width)
    const zoom = isPhoneFrame(frame.width) ? phoneZoom(frame.width, drawing) : openZoom(frame, drawing, insets)
    const room = roomOf(frame, insets)
    const { entry } = drawing
    return {
        zoom,
        x: place(insets.left, room.width, drawing.width * zoom, entry === undefined ? 0 : (entry.x + entry.width / 2) * zoom),
        y: place(insets.top, room.height, drawing.height * zoom, entry === undefined ? 0 : (entry.y + entry.height / 2) * zoom),
    }
}
