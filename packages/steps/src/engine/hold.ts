import type { RunRecord } from "../journal.ts"
import type { RunJournal } from "../ports.ts"

/** The newest run; null when there is none. A cut can leave the folder of a run that never got its first word: that is none. */
export const newestRun = async (journal: RunJournal): Promise<RunRecord | null> => {
    for (const id of await journal.ids()) {
        const record = await journal.read(id)
        if (record !== null) return record
    }
    return null
}

/** The run that stood behind this one when it began; an older run always is, so a journal that says otherwise leads nowhere and not in a circle. */
const linkOf = ({ id, behind }: RunRecord): string | null => (behind === null || behind >= id ? null : behind)

/** The run whose change this one left standing; null when there is none, and when this run's own change has taken its place. */
const behindOf = (record: RunRecord): string | null => (record.covered && !record.over ? null : linkOf(record))

const chain = async (journal: RunJournal, record: RunRecord, next: (record: RunRecord) => string | null): Promise<readonly RunRecord[]> => {
    const found: RunRecord[] = []
    for (let id = next(record); id !== null; ) {
        const older = await journal.read(id)
        if (older === null) break
        found.push(older)
        id = next(older)
    }
    return found
}

/** The runs behind this one whose change may stand, the nearest first, whether they are over or not. */
const runsBehind = (journal: RunJournal, record: RunRecord): Promise<readonly RunRecord[]> => chain(journal, record, behindOf)

/** Every run behind this one, the nearest first, also those whose change a later one has replaced for now: they count again when that one is put back. */
export const allBehind = (journal: RunJournal, record: RunRecord): Promise<readonly RunRecord[]> => chain(journal, record, linkOf)

/** The run that `resume` goes on with: the newest one, or the nearest open one behind it when that is over; null when nothing is open. */
export const currentRun = async (journal: RunJournal): Promise<RunRecord | null> => {
    const newest = await newestRun(journal)
    return newest === null ? null : ([newest, ...(await runsBehind(journal, newest))].find((run) => !run.over) ?? null)
}

/** The run that keeps the machine from others while this one is the current one: itself, or the nearest one behind it; null when the machine is free. */
export const holdingRun = async (journal: RunJournal, current: RunRecord): Promise<RunRecord | null> =>
    [current, ...(await runsBehind(journal, current))].find((run) => !run.over && run.held) ?? null
