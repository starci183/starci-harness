import { STEPS_ERROR_CODES, StepsError } from "../errors.ts"
import type { RunRecord, StepRecord } from "../journal.ts"
import type { RunJournal, TextParams } from "../ports.ts"
import { settled, withStep } from "../record.ts"
import type { AnyRunPlan, StepContext } from "../steps.ts"
import { holdsBytes, type KnownSecrets } from "./secrets.ts"
import type { RunVoice } from "./voice.ts"
import type { Wording } from "./words.ts"

/** The run this program is at. */
export interface OpenRun {
    /** Fires when the run is stopped. */
    readonly signal: AbortSignal
    /** The run as the journal holds it now. */
    record(): RunRecord
    /** Writes the record with these changes. */
    change(changes: Partial<RunRecord>): Promise<void>
    /** Writes the record of a step. */
    setStep(step: StepRecord): Promise<void>
    /** What a step gets on this try. */
    context(attempt: number): StepContext<object, object>
    /** True once when a person said to have looked at the machine: it counts for the first step that needs it, not for a later one. */
    takeChecked(): boolean
}

/** What a run is opened with. */
export interface OpenRunParams {
    readonly plan: AnyRunPlan
    readonly record: RunRecord
    readonly folder: string
    readonly signal: AbortSignal
    readonly checked: boolean
    readonly voice: RunVoice
    readonly journal: RunJournal
    readonly secrets: KnownSecrets
    readonly words: Wording
}

const refuseSecrets = (secrets: KnownSecrets, values: object): void => {
    for (const [key, value] of Object.entries(values)) {
        if (holdsBytes(value)) throw new StepsError({ code: STEPS_ERROR_CODES.ValueBytes, params: { key } })
        if (secrets.holds(value)) throw new StepsError({ code: STEPS_ERROR_CODES.ValueSecret, params: { key } })
    }
}

const contextOf = (params: OpenRunParams, run: OpenRun, attempt: number): StepContext<object, object> => {
    const { voice, words, secrets, plan } = params
    const line = (level: "say" | "warn", key: string, filled: TextParams = {}): void => {
        voice.tell({ type: "line", level, text: words.of(key, filled) })
    }
    const values = (): Readonly<Record<string, unknown>> => ({ ...run.record().values })
    return {
        input: run.record().input,
        get values() {
            return run.record().values
        },
        signal: params.signal,
        folder: params.folder,
        run: run.record().id,
        attempt,
        need: (key: string) => {
            const value = values()[key]
            if (value === undefined) throw new StepsError({ code: STEPS_ERROR_CODES.ValueMissing, params: { key } })
            return value as never
        },
        keep: async (kept: object) => {
            refuseSecrets(secrets, kept)
            await run.change({ values: { ...values(), ...kept } })
        },
        say: (key, filled) => {
            line("say", key, filled)
        },
        warn: (key, filled) => {
            line("warn", key, filled)
        },
        output: (text) => {
            voice.tell({ type: "line", level: "output", text: words.raw(text) })
        },
        reveal: async (key) => {
            voice.tell({ type: "reveal", key, value: (await plan.revealed?.(key)) ?? null })
        },
    }
}

/** Opens a run: from here on its record changes only through the answer. */
export const openRun = (params: OpenRunParams): OpenRun => {
    const { plan, journal, signal } = params
    const held = { record: params.record, checked: params.checked }
    const change = async (changes: Partial<RunRecord>): Promise<void> => {
        const record = settled(plan, { ...held.record, ...changes })
        await journal.write(record)
        // only what the journal holds is true for the steps that follow
        held.record = record
    }
    const run: OpenRun = {
        signal,
        record: () => held.record,
        change,
        setStep: (step) => change({ steps: withStep(held.record, step).steps }),
        context: (attempt) => contextOf(params, run, attempt),
        takeChecked: () => {
            const { checked } = held
            held.checked = false
            return checked
        },
    }
    return run
}
