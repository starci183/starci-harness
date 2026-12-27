import type { StepsParts, StepsSettings } from "../src/create.ts"
import type { RunEvent, StepEvent } from "../src/events.ts"
import type { LockHolder, MachineProcess, RunRecord } from "../src/journal.ts"
import { STEPS_MESSAGES } from "../src/messages.ts"
import type { MachineProcesses, RunJournal, RunLock, RunScreen, StepWords } from "../src/ports.ts"

/** The texts of a spec's own steps: the title of a step is its id in capitals. */
const ownText = (key: string): string | undefined => {
    const [kind, id = "", part] = key.split(".")
    if (kind === "step") return part === "title" ? id.toUpperCase() : `about ${id}`
    if (kind === "verb") return `verb ${id}`
    if (kind === "reveal") return `the ${id}`
    const others: Readonly<Record<string, string>> = {
        "errors.SHOP_CLOSED": "The shop {{name}} is closed.",
        "todo.SHOP_CLOSED": "Open the shop.",
        "command.SHOP_CLOSED": "open {{name}}",
        "note.hello": "Hello {{name}}",
        "ask.passphrase": "Passphrase: ",
        "ask.passphrase.name": "The passphrase",
        "ask.sure": "Type {{word}}: ",
    }
    return others[key]
}

/** Texts of the package and of the specs, filled the way a catalog fills them. */
export const words: StepWords = {
    get: (key, params, locale) =>
        (STEPS_MESSAGES[locale][key] ?? ownText(key) ?? key).replaceAll(/\{\{(\w+)\}\}/gu, (place, name: string) => {
            const value = params[name]
            return value === undefined ? place : value.toString()
        }),
}

/** A journal in memory; `full` makes every write fail the way a full disk does. */
export class MemoryJournal implements RunJournal {
    readonly records = new Map<string, RunRecord>()
    readonly logs = new Map<string, RunEvent[]>()
    /** Every record that was written, in order. */
    readonly written: RunRecord[] = []
    readonly folders: string[] = []
    /** Asked before each write; an error it answers is thrown. */
    refuse: (record: RunRecord) => Error | null = () => null

    write(record: RunRecord): Promise<void> {
        const refusal = this.refuse(record)
        if (refusal !== null) return Promise.reject(refusal)
        this.records.set(record.id, record)
        this.written.push(record)
        return Promise.resolve()
    }

    read(id: string): Promise<RunRecord | null> {
        return Promise.resolve(this.records.get(id) ?? null)
    }

    ids(): Promise<readonly string[]> {
        return Promise.resolve([...this.records.keys()].sort().reverse())
    }

    remove(id: string): Promise<void> {
        this.records.delete(id)
        return Promise.resolve()
    }

    freshFolder(id: string): Promise<string> {
        this.folders.push(`fresh ${id}`)
        return Promise.resolve(`/work/${id}`)
    }

    removeFolder(id: string): Promise<void> {
        this.folders.push(`gone ${id}`)
        return Promise.resolve()
    }

    append(id: string, event: RunEvent): Promise<void> {
        this.logs.set(id, [...(this.logs.get(id) ?? []), event])
        return Promise.resolve()
    }

    events(id: string, skip: number): Promise<readonly RunEvent[]> {
        return Promise.resolve((this.logs.get(id) ?? []).slice(skip))
    }

    /** The newest run. */
    last(): RunRecord {
        const record = [...this.records.values()].at(-1)
        if (record === undefined) throw new Error("no run")
        return record
    }

    /** What the log of the newest run says of its steps, as `<id> <state>`. */
    said(): readonly string[] {
        return (this.logs.get(this.last().id) ?? []).filter((event): event is RunEvent & StepEvent => event.type === "step").map((event) => `${event.step} ${event.state}`)
    }
}

/** A lock that another program can hold. */
export class MemoryLock implements RunLock {
    taken = false
    word: LockHolder | null = null

    take(): Promise<(() => Promise<void>) | null> {
        if (this.taken) return Promise.resolve(null)
        this.taken = true
        return Promise.resolve(() => {
            this.taken = false
            return Promise.resolve()
        })
    }

    holder(): LockHolder | null {
        return this.word
    }

    describe(holder: LockHolder): void {
        this.word = holder
    }
}

/** The programs of a machine that lives in a set of pids. */
export class MemoryProcesses implements MachineProcesses {
    readonly running = new Set<number>([1])
    readonly detached: (readonly string[])[] = []
    /** Stops the run that listens. */
    stop: () => void = () => undefined

    self(): MachineProcess {
        return this.mark(1)
    }

    mark(pid: number): MachineProcess {
        return { pid, mark: null }
    }

    alive({ pid }: MachineProcess): boolean {
        return this.running.has(pid)
    }

    startDetached(args: readonly string[]): Promise<void> {
        this.detached.push(args)
        return Promise.resolve()
    }

    onStop(callback: () => void): () => void {
        this.stop = callback
        return () => {
            this.stop = () => undefined
        }
    }
}

/** A screen that keeps its lines and answers questions from a list. */
export class MemoryScreen implements RunScreen {
    readonly lines: string[] = []
    readonly asked: { readonly question: string; readonly hidden: boolean }[] = []
    answers: (string | null)[] = []

    print(line: string): void {
        this.lines.push(line)
    }

    ask(question: string, hidden: boolean): Promise<string | null> {
        this.asked.push({ question, hidden })
        return Promise.resolve(this.answers.shift() ?? null)
    }

    /** The events a screen with `events: true` was given. */
    events(): readonly RunEvent[] {
        return this.lines.map((line) => JSON.parse(line) as RunEvent)
    }
}

/** One machine of a spec: every wait is over at once and moves the clock by its length. */
export class Machine {
    readonly journal = new MemoryJournal()
    readonly lock = new MemoryLock()
    readonly processes = new MemoryProcesses()
    readonly screen = new MemoryScreen()
    readonly waits: number[] = []
    /** Called in every wait before it is over. */
    inWait: () => void = () => undefined
    private time = Date.parse("2026-01-02T03:04:05.000Z")
    private made = 0

    readonly parts: StepsParts = {
        journal: this.journal,
        lock: this.lock,
        processes: this.processes,
        screen: this.screen,
        clock: { now: () => new Date(this.time) },
        ids: { next: () => `${(++this.made).toString().padStart(4, "0")}-id` },
        timer: {
            schedule: (callback, delayMs) => {
                const open = { still: true }
                this.waits.push(delayMs)
                queueMicrotask(() => {
                    this.inWait()
                    this.time += delayMs
                    if (open.still) callback()
                })
                return () => {
                    open.still = false
                }
            },
        },
    }

    /** Lets time go by, so the next run has a later id. */
    later(ms = 60_000): void {
        this.time += ms
    }

    settings(changes: Partial<StepsSettings> = {}): StepsSettings {
        return { folder: "/nowhere", program: "shop", version: "1.0.0", lockName: "shop", locale: "en", restart: ["shop"], words, environment: () => undefined, ...changes }
    }
}
