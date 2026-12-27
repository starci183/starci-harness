import type { EventStep, RunEvent, RunEventBody } from "../events.ts"
import { linesOf } from "../lines.ts"
import type { Locale, RunJournal, RunScreen, StepClock, StepWords, TextParams } from "../ports.ts"

/** How a run is watched. */
export interface RunView {
    /** Prints one JSON object per event on stdout instead of lines for a person. */
    readonly events: boolean
}

/** Tells everybody what happens in one run, in the order it was told: the log of the run and the screen. */
export interface RunVoice {
    /** Writes the event into the log and shows it. It does not wait, and a log that cannot be written stops nothing: the journal is what a run depends on. */
    tell(event: RunEventBody): void
    /** Ends when all that was told is written. */
    settled(): Promise<void>
}

/** Shows events as they come. */
export type ShowEvent = (event: RunEvent) => void

/** What a voice speaks with. */
export interface VoiceParts {
    readonly journal: RunJournal
    readonly screen: RunScreen
    readonly clock: StepClock
    readonly words: StepWords
    readonly locale: Locale
    readonly program: string
}

/** The body with its version, its time and its run. */
export const dated = (clock: StepClock, run: string | null, body: RunEventBody): RunEvent => ({ v: 1, at: clock.now().toISOString(), run, ...body })

/** Shows events the way this reader wants them. */
export const showerOf = ({ screen, words, locale, program }: VoiceParts, view: RunView): ShowEvent => {
    if (view.events)
        return (event) => {
            screen.print(JSON.stringify(event))
        }
    let steps: readonly EventStep[] = []
    const text = (key: string, params: TextParams = {}): string => words.get(key, { program, ...params }, locale)
    return (event) => {
        if (event.type === "run" && event.state !== "ended") steps = event.steps
        for (const line of linesOf(event, { steps, locale, text })) screen.print(line)
    }
}

/** The voice of one run. A value that is shown once goes to the screen and is left out of the log. */
export const voiceOf = (parts: VoiceParts, run: string, view: RunView): RunVoice => {
    const show = showerOf(parts, view)
    let written: Promise<unknown> = Promise.resolve()
    return {
        tell: (body) => {
            const event = dated(parts.clock, run, body)
            show(event)
            const kept: RunEvent = event.type === "reveal" ? { ...event, value: null } : event
            written = written.then(() => parts.journal.append(run, kept)).catch(() => undefined)
        },
        settled: async () => {
            await written
        },
    }
}
