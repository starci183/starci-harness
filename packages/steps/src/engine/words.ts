import { isDomainError } from "@starci/common"
import { STEPS_ERROR_CODES } from "../errors.ts"
import type { EventFault, EventStep, EventText } from "../events.ts"
import type { StepWords, TextParams } from "../ports.ts"
import type { AnyRunPlan, Step } from "../steps.ts"
import type { KnownSecrets } from "./secrets.ts"

/** Turns keys, steps and failures into words in both languages, with every known secret masked. */
export interface Wording {
    /** The text of a key; null when the app has none. */
    find(key: string, params?: TextParams): EventText | null
    /** The text of a key; the key itself when the app has none. */
    of(key: string, params?: TextParams): EventText
    /** A line somebody else wrote, the same in both languages. */
    raw(line: string): EventText
    /** Every step of a plan as events list them, the ways back at the end. */
    steps(plan: AnyRunPlan): readonly EventStep[]
    /** A failure as a person reads it. `next` names the command for a failure that has none of its own; null when there is none to give. */
    fault(error: unknown, next: "resume" | null): EventFault
}

/** The words of one program. */
export const wording = (words: StepWords, secrets: KnownSecrets, program: string): Wording => {
    const both = (vi: string, en: string): EventText => ({ vi: secrets.mask(vi), en: secrets.mask(en) })
    const raw = (line: string): EventText => both(line, line)
    const find = (key: string, params: TextParams = {}): EventText | null => {
        const filled = { program, ...params }
        const vi = words.get(key, filled, "vi")
        const en = words.get(key, filled, "en")
        // the texts answer the key itself for one they do not hold
        return vi === key || en === key ? null : both(vi, en)
    }
    const of = (key: string, params: TextParams = {}): EventText => find(key, params) ?? raw(key)
    const named = (step: Step<object, object>, way: EventStep["way"]): EventStep => ({ id: step.id, title: of(`step.${step.id}.title`), cut: step.onCut, way })
    return {
        find,
        of,
        raw,
        steps: (plan) => [...plan.steps.map((step) => named(step, "forward")), ...(plan.waysBack ?? []).flatMap((way) => way.steps.map((step) => named(step, "back")))],
        fault: (error, next) => {
            const coded = isDomainError(error) ? error : null
            const code = coded?.code ?? STEPS_ERROR_CODES.Unexpected
            const params: TextParams = coded?.params ?? { reason: error instanceof Error ? error.message : String(error) }
            const command = find(`command.${code}`, params) ?? (next === null ? null : of(`steps.command.${next}`))
            return { code, wrong: find(`errors.${code}`, params) ?? raw(code), todo: find(`todo.${code}`, params), command: command?.en ?? null }
        },
    }
}
