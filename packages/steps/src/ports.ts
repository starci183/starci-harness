import type { RunEvent } from "./events.ts"
import type { LockHolder, MachineProcess, RunRecord } from "./journal.ts"

/** The languages every text has. */
export type Locale = "vi" | "en"

/** Values that fill the `{{name}}` places of a text. */
export type TextParams = Readonly<Record<string, string | number>>;

/** The texts of the app with those of this package (`STEPS_MESSAGES`) among them. The message catalog of a StarCi back end is one as it stands. */
export interface StepWords {
    /** The text of a key with its places filled; the key itself when there is none. */
    get(key: string, params: TextParams, locale: Locale): string
}

/** Reads the time. */
export interface StepClock {
    /** The current instant. */
    now(): Date
}

/** Waits. */
export interface StepTimer {
    /** Calls back after the delay; the answer calls it off. */
    schedule(callback: () => void, delayMs: number): () => void
}

/** Makes ids. */
export interface StepIds {
    /** A new unique id (a UUID). */
    next(): string
}

/** Where runs are kept. `FileJournal` is the one that ships: one folder for each run, that only its owner opens. */
export interface RunJournal {
    /** Writes the run whole; a cut leaves the version before or this one, never half of one. Rejects with `STEPS_JOURNAL_UNWRITABLE`. */
    write(record: RunRecord): Promise<void>
    /** The run, or null when there is none of this id. One that cannot be read rejects with `STEPS_JOURNAL_UNREADABLE`. */
    read(id: string): Promise<RunRecord | null>
    /** The ids of all runs, the newest first. */
    ids(): Promise<readonly string[]>
    /** Removes a run with all that belongs to it. */
    remove(id: string): Promise<void>
    /** Empties the private folder of a run, makes it anew and answers its path. */
    freshFolder(id: string): Promise<string>
    /** Removes the private folder of a run with all it holds; none is no failure. Rejects with `STEPS_FOLDER_STAYS`. */
    removeFolder(id: string): Promise<void>
    /** Adds one event to the log of the run. */
    append(id: string, event: RunEvent): Promise<void>
    /** The events of the run after the first `skip`; an unfinished last line is left for the next read, and one that a cut left half written is passed over. */
    events(id: string, skip: number): Promise<readonly RunEvent[]>
}

/** Lets go of the machine. */
export type ReleaseLock = () => Promise<void>

/** One run at a time on a machine. */
export interface RunLock {
    /** Takes the machine, or answers null when another program holds it. The system itself lets go of it when the holder dies, however it dies. */
    take(): Promise<ReleaseLock | null>
    /** What the last holder wrote about itself; null when nobody has. It outlives the holder. */
    holder(): LockHolder | null
    /** Writes who holds the machine now, before it returns: a kill right after it finds the word written. */
    describe(holder: LockHolder): void
}

/** The programs of this machine. */
export interface MachineProcesses {
    /** This program. */
    self(): MachineProcess
    /** Names a running program so it can be told from a later one with the same pid. */
    mark(pid: number): MachineProcess
    /** True while that very program runs. */
    alive(process: MachineProcess): boolean
    /** Starts this program again with these arguments, in a session of its own that outlives the terminal. */
    startDetached(args: readonly string[]): Promise<void>
    /**
     * Calls back once when a person (Ctrl+C) or the system (SIGTERM) asks the program to stop; a second time ends it at once. A terminal that is gone stops
     * nothing: the run goes on and `logs` shows it. The answer takes the listener away.
     */
    onStop(callback: () => void): () => void
}

/** The terminal. */
export interface RunScreen {
    /** Prints one line; a terminal that is gone is no failure. */
    print(line: string): void
    /** Asks a person for one line, without showing it when `hidden`; null when nobody is there to answer. */
    ask(question: string, hidden: boolean): Promise<string | null>
}
