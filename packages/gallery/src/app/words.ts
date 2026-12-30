// What the book says of one thing, the same on a cover, a head and in the notes.
import type { BadgeTone } from "@starci/grammar/core"
import { fill } from "../labels.ts"
import type { Labels } from "../labels.ts"
import { openFindings } from "../shape.ts"
import type { LoadedShapes, ShapeStatus } from "../shape.ts"

export const STATUS_TONE: Readonly<Record<ShapeStatus, BadgeTone>> = { none: "neutral", waiting: "neutral", owner: "danger", open: "danger", stale: "warning", reviewed: "success" }

export const statusWords = (thing: LoadedShapes, labels: Labels): string => (thing.status === "open" ? fill(labels.shapeOpenCount, { n: openFindings(thing.review).length }) : labels.shapeStatuses[thing.status])

/** Where one shape stands, with the number of its own open findings. */
export const stateWords = (thing: LoadedShapes, shape: string, labels: Labels): { readonly label: string; readonly tone: BadgeTone } => {
    const state = thing.states[shape] ?? "none"
    const open = openFindings(thing.review).filter((finding) => finding.shape === shape).length
    return { label: state === "open" ? fill(labels.shapeOpenCount, { n: open }) : labels.shapeStatuses[state], tone: STATUS_TONE[state] }
}

/** A day as `22/12`, with the hour before it when asked, in the app's locale. */
export const day = (at: number | string, locale: string, withHour = false): string => {
    const date = new Date(at)
    if (Number.isNaN(date.getTime())) return String(at)
    const two = (n: number): string => String(n).padStart(2, "0")
    // Intl writes a Vietnamese day and month with a hyphen; the gallery writes the slash its people write
    const written = locale.startsWith("vi") ? `${two(date.getDate())}/${two(date.getMonth() + 1)}` : new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(date)
    return withHour ? `${two(date.getHours())}:${two(date.getMinutes())}, ${written}` : written
}
