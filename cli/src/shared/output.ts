import type { Refusal } from "./errors.js"
import { redactSecrets } from "./secrets.js"
import type { VerbResult } from "./verb.js"

/** How many trailing lines of a tool's output a check shows and the ledger keeps as its evidence. */
export const EVIDENCE_LINES = 200

/** The last EVIDENCE_LINES lines of a tool's output streams, secrets redacted: what a check shows of a run and keeps as evidence. */
export const evidenceTail = (...streams: readonly string[]): string =>
    redactSecrets(streams.filter((text) => text !== "").join("\n").split("\n").slice(-EVIDENCE_LINES).join("\n"))

/** How a run reports: one json envelope for agents, one human line otherwise. */
export type OutputMode = "json" | "human"

/** The json envelope of a run that answered: `ok` is false when the verb's own verdict is red, as its exit code says, and `data` holds the report either way. */
export interface AnswerEnvelope<T> {
    readonly schema: string
    readonly ok: boolean
    readonly data: T
}

/** The json envelope of a refused run: it has a `code` and no `data`. */
export interface RefusalEnvelope {
    readonly schema: "starci/refusal"
    readonly ok: false
    readonly code: string
    readonly message: string
}

/** The envelope of an answer. */
export const answerEnvelope = <T>(schema: string, result: VerbResult<T>): AnswerEnvelope<T> => ({ schema, ok: (result.exitCode ?? 0) === 0, data: result.data })

const writeLine = (text: string): void => {
    process.stdout.write(`${text}\n`)
}

/** Prints the answer of a verb in the selected mode; an empty human message prints nothing (a verb whose output already streamed). */
export const printResult = <T>(mode: OutputMode, schema: string, result: VerbResult<T>): void => {
    if (mode === "json") {
        writeLine(JSON.stringify(answerEnvelope(schema, result), null, 2))
        return
    }
    if (result.message !== "") writeLine(result.message)
}

/** Prints a refusal in the selected mode; human output goes to stderr so pipes stay clean. */
export const printRefusal = (mode: OutputMode, refusal: Refusal): void => {
    if (mode === "json") {
        const envelope: RefusalEnvelope = { schema: "starci/refusal", ok: false, code: refusal.code, message: refusal.message }
        writeLine(JSON.stringify(envelope, null, 2))
        return
    }
    process.stderr.write(`${refusal.code}: ${refusal.message}\n`)
}

/** Renders rows as an aligned plain-text table for human output. */
export const formatTable = (rows: readonly (readonly string[])[]): string => {
    const widths: number[] = []
    for (const row of rows) {
        row.forEach((cell, index) => {
            widths[index] = Math.max(widths[index] ?? 0, cell.length)
        })
    }
    return rows.map((row) => row.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ").trimEnd()).join("\n")
}

/** A wait in seconds as minutes and hours ("1h45m", "12m", "40s"). */
export const waited = (seconds: number): string => {
    if (seconds < 60) return `${String(seconds)}s`
    const minutes = Math.floor(seconds / 60)
    return minutes < 60 ? `${String(minutes)}m` : `${String(Math.floor(minutes / 60))}h${String(minutes % 60).padStart(2, "0")}m`
}
