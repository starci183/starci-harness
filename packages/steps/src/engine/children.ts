import type { MachineProcess } from "../journal.ts"
import type { MachineProcesses, RunLock } from "../ports.ts"

/** Programs a run has started. A killed run leaves them alive, so the word about the holder names them, and the next run waits until they are gone. */
export interface RunChildren {
    /** A program was started; call the answer when it ended. Neither call ever throws. */
    started(pid: number): () => void
}

/** Keeps the word about the holder of the machine true. */
export interface HolderWord extends RunChildren {
    /** From now on this program holds the machine for this run; null before it has one. */
    hold(run: string | null): void
    /** The machine is about to be let go. */
    letGo(): void
}

/** The word of this program. */
export const holderWord = (lock: RunLock, processes: MachineProcesses): HolderWord => {
    const children = new Map<number, MachineProcess>()
    const held: { run: string | null; holding: boolean } = { run: null, holding: false }
    const write = (): void => {
        // a question such as `plan` starts programs as well, and it holds nothing
        if (held.holding) lock.describe({ self: processes.self(), run: held.run, children: [...children.values()] })
    }
    /**
     * The word that changes while a step runs. A disk that is full must not end a step in the middle, nor hide how the run ended: the journal finds it full
     * before the next step and says so. An ended program that stays in the word is known by its start time and waited for by nobody.
     */
    const attempt = (): void => {
        try {
            write()
        } catch {
            // see above
        }
    }
    return {
        hold: (run) => {
            held.run = run
            held.holding = true
            write()
        },
        letGo: () => {
            held.run = null
            attempt()
            held.holding = false
        },
        started: (pid) => {
            children.set(pid, processes.mark(pid))
            attempt()
            return () => {
                children.delete(pid)
                attempt()
            }
        },
    }
}
