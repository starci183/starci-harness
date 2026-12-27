import type { EventFault, EventStep, RunEvent, StepEvent } from "./events.ts"
import type { Locale } from "./ports.ts"

/** Reads a text of this program's own screen, such as "done" or "try 2 of 5". */
export type ScreenText = (key: string, params?: Readonly<Record<string, string | number>>) => string

/** What a screen has to remember between two events to write whole lines. */
export interface ScreenMemory {
    /** The steps of the run, as its first event listed them. */
    readonly steps: readonly EventStep[]
    /** The language of the lines. */
    readonly locale: Locale
    /** The texts of the screen. */
    readonly text: ScreenText
}

const INDENT = "        "

const faultLines = (fault: EventFault, { locale, text }: ScreenMemory): readonly string[] => [
    `${INDENT}${text("steps.screen.wrong", { text: fault.wrong[locale] })}`,
    ...(fault.todo === null ? [] : [`${INDENT}${text("steps.screen.todo", { text: fault.todo[locale] })}`]),
    ...(fault.command === null ? [] : [`${INDENT}${text("steps.screen.command", { text: fault.command })}`]),
]

const stepLines = (event: StepEvent, at: string, memory: ScreenMemory): readonly string[] => {
    const { steps, locale, text } = memory
    const place = steps.findIndex((step) => step.id === event.step)
    const own = steps[place]
    if (event.state === "running") {
        // a second try has its own line already, the one that said it was coming
        if (event.try > 1) return []
        const sameWay = steps.filter((step) => step.way === own?.way)
        const number = sameWay.findIndex((step) => step.id === event.step) + 1
        return [`[${number.toString()}/${sameWay.length.toString()}] ${own?.title[locale] ?? event.step}`]
    }
    if (event.state === "retrying") {
        const seconds = event.nextAt === null ? 0 : Math.max(0, Math.round((new Date(event.nextAt).getTime() - new Date(at).getTime()) / 1_000))
        const wrong = event.fault === null ? "" : event.fault.wrong[locale]
        return [`${INDENT}${text("steps.screen.retrying", { wrong, next: event.try + 1, of: event.of, seconds })}`]
    }
    const said = `${INDENT}${text(`steps.screen.${event.state}`)}`
    return event.fault === null ? [said] : [said, ...faultLines(event.fault, memory)]
}

/** The lines a person reads for one event; empty for an event that says nothing new to a person. */
export const linesOf = (event: RunEvent, memory: ScreenMemory): readonly string[] => {
    const { locale, text } = memory
    switch (event.type) {
        case "step":
            return stepLines(event, event.at, memory)
        case "line":
            return [event.level === "warn" ? `${INDENT}${text("steps.screen.warn", { text: event.text[locale] })}` : `${INDENT}${event.text[locale]}`]
        case "reveal":
            return event.value === null ? [] : [`${INDENT}${text(`reveal.${event.key}`)}: ${event.value}`]
        case "refused":
            return [event.fault.wrong[locale], ...faultLines(event.fault, memory).slice(1)]
        case "back":
            return [text("steps.screen.back")]
        case "plan":
            return event.steps.flatMap((step) => [`[${text(`steps.plan.${step.state}`)}] ${step.id}: ${step.title[locale]}`, `${INDENT}${step.about[locale]}`, `${INDENT}${text(`steps.cut.${step.cut}`)}`])
        case "earlier":
            return [
                `${event.run ?? ""}  ${event.verb}  ${text(`steps.outcome.${event.outcome ?? "running"}`)}`,
                ...event.steps.map((step) => `${INDENT}${step.id}: ${text(`steps.ended.${step.state}`)}${step.tries > 1 ? ` (${text("steps.screen.tries", { tries: step.tries })})` : ""}`),
            ]
        case "run":
            return event.state === "ended"
                ? [text(`steps.outcome.${event.outcome}`)]
                : [text(`steps.screen.${event.state}`, { verb: text(`verb.${event.verb}.title`), run: event.run ?? "" })]
    }
}
