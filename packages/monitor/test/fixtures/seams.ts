import type { MonitorPart, MonitorSeams, PartOutcome } from "../../src/ports.ts"

/** The seams of a spec: a clock it moves, and what was counted and said. */
export interface SpecSeams extends MonitorSeams {
    at: number
    readonly counts: Record<string, number>
    readonly lines: string[]
}

/** Seams that record. */
export const specSeams = (): SpecSeams => {
    const counts: Record<string, number> = {}
    const lines: string[] = []
    const seams: SpecSeams = {
        at: 1_766_000_000_000,
        counts,
        lines,
        now: () => seams.at,
        settled: (part: MonitorPart, outcome: PartOutcome, count) => { counts[`${part}.${outcome}`] = (counts[`${part}.${outcome}`] ?? 0) + count },
        warn: (event) => { lines.push(event) },
        quietly: (work) => work(),
    }
    return seams
}
