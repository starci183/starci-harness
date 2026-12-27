import { randomUUID } from "node:crypto"
import { join } from "node:path"
import type { SecretAsker } from "./engine/asker.ts"
import { secretAsker } from "./engine/asker.ts"
import type { RunChildren } from "./engine/children.ts"
import { holderWord } from "./engine/children.ts"
import type { RunReports } from "./engine/reports.ts"
import { runReports } from "./engine/reports.ts"
import type { RunParts, StepRuns } from "./engine/runs.ts"
import { stepRuns } from "./engine/runs.ts"
import type { KnownSecrets } from "./engine/secrets.ts"
import { knownSecrets } from "./engine/secrets.ts"
import { wording } from "./engine/words.ts"
import { FileJournal } from "./machine/file-journal.ts"
import { SystemProcesses } from "./machine/processes.ts"
import { SocketLock } from "./machine/socket-lock.ts"
import { Terminal } from "./machine/terminal.ts"
import type { Locale, MachineProcesses, RunJournal, RunLock, RunScreen, StepClock, StepIds, StepTimer, StepWords } from "./ports.ts"

/** The settings of a program that runs plans. */
export interface StepsSettings {
    /** The folder that holds the runs; it is made, and only its owner opens it. */
    readonly folder: string
    /** What a person types to start this program, for the commands they are told. */
    readonly program: string
    /** The version of this program. It stands in the journal, so a run whose steps a later version no longer has names the one that can end it. */
    readonly version: string
    /** The name of the lock on this machine: programs with the same name keep out of each other's way. */
    readonly lockName: string
    /** The language of the lines for a person; events hold both. */
    readonly locale: Locale
    /** How this program is started again for a run that goes on by itself: its file, and the script when that file is Node itself. */
    readonly restart: readonly string[]
    /** The texts of the app, with `STEPS_MESSAGES` among them. */
    readonly words: StepWords
    /** Reads one variable of the environment, for a secret a person need not type. */
    readonly environment: (name: string) => string | undefined
    /** How many runs are kept; the oldest go when a new one starts. 50 when absent. */
    readonly keepRuns?: number
    /** How long a run waits for a program that a killed one left behind before it refuses. Ten minutes when absent. */
    readonly childWaitMs?: number
}

/** Parts an app or a spec puts in place of those that ship. */
export interface StepsParts {
    readonly journal?: RunJournal
    readonly lock?: RunLock
    readonly processes?: MachineProcesses
    readonly screen?: RunScreen
    readonly clock?: StepClock
    readonly timer?: StepTimer
    readonly ids?: StepIds
}

/** What a program that runs plans has in hand. */
export interface Steps {
    /** Runs plans. */
    readonly runs: StepRuns
    /** Answers what can be asked without running anything. */
    readonly reports: RunReports
    /** Takes the programs a step starts. */
    readonly children: RunChildren
    /** Takes the secrets a step reads. */
    readonly secrets: KnownSecrets
    /** Asks for a secret or a typed word. */
    readonly asker: SecretAsker
}

const KEEP_RUNS = 50
const CHILD_WAIT_MS = 600_000

const systemTimer: StepTimer = {
    schedule: (callback, delayMs) => {
        const handle = setTimeout(callback, delayMs)
        return () => {
            clearTimeout(handle)
        }
    },
}

/** Puts a program that runs plans together, over the files and the system of this machine unless a part is given. */
export const createSteps = (settings: StepsSettings, parts: StepsParts = {}): Steps => {
    const { folder, program, locale, words, environment } = settings
    const secrets = knownSecrets()
    const lock = parts.lock ?? new SocketLock(folder, settings.lockName)
    const processes = parts.processes ?? new SystemProcesses(settings.restart)
    const screen = parts.screen ?? new Terminal()
    const holder = holderWord(lock, processes)
    const all: RunParts = {
        journal: parts.journal ?? new FileJournal(join(folder, "runs")),
        lock,
        processes,
        screen,
        clock: parts.clock ?? { now: () => new Date() },
        timer: parts.timer ?? systemTimer,
        ids: parts.ids ?? { next: () => randomUUID() },
        words,
        locale,
        program,
        secrets,
        wording: wording(words, secrets, program),
        holder,
        version: settings.version,
        keepRuns: settings.keepRuns ?? KEEP_RUNS,
        childWaitMs: settings.childWaitMs ?? CHILD_WAIT_MS,
    }
    return { runs: stepRuns(all), reports: runReports(all), children: holder, secrets, asker: secretAsker({ screen, secrets, words, locale, environment }) }
}
