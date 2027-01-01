import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, unlinkSync, writeSync } from "node:fs"
import { dirname, join } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { StringDecoder } from "node:string_decoder"
import { inspect, stripVTControlCharacters, styleText } from "node:util"
import { redactSecrets } from "../secrets.js"
import type { CoordinatorKind, Kind, PlannedStep, RunLog } from "./types.js"

/**
 * The log of a run: one JSON-lines file per run, `<runtime>/runs/<id>.jsonl`, and the same events on the console. A line is an event of the harness
 * (`{"at","type":"event","level","kind","run","message","fields"}`), the steps an orchestrator named (`{"at","type":"plan","run","steps"}`), or one line of the child's output (`{"at","type":"output","stream","text"}`); the
 * output goes to the file only. CONTRIBUTING.md is the contract of its readers.
 *
 * Every text is redacted (shared/secrets.ts `redactSecrets`) before it is written, and the output on whole lines (`LineRedactor`), because a chunk may
 * end inside a secret. A log is a record: a file that cannot be written is said once on the console and never fails the run.
 *
 * Writes are synchronous, so a killed process loses at most the line it held back. That, one file per run, a cap that keeps the head and the end, and the
 * redaction across chunks are why this is not winston, whose file transport buffers in a stream that `process.exit` drops and rotates instead of capping.
 */

/** The most one log takes on disk. Past `HEAD_BYTES` the output is held in memory, its newest `TAIL_BYTES` written at the close: an error is at the end. */
export const LOG_CAP_BYTES = 1_048_576
const TAIL_BYTES = 196_608
/** Room only events may use once the output reached its limit, so how the run ended is always there. */
const EVENT_BYTES = 65_536
const HEAD_BYTES = LOG_CAP_BYTES - TAIL_BYTES - EVENT_BYTES
/** The limit of an event while the output still runs: past it is the room of the held output and of the events after the close. */
const OPEN_BYTES = LOG_CAP_BYTES - TAIL_BYTES - EVENT_BYTES / 2
/** The most characters of one output line, and how much of a line that never ends is held before it is cut. */
const LINE_CHARS = 8192
const PENDING_CHARS = 65_536
const MESSAGE_CHARS = 2000
const FIELD_CHARS = 500
/** How many lines after the start of a private key are dropped while its end does not come. */
const KEY_LINES = 200
/** How often the rows and the logs of a host are tidied. */
const TIDY_EVERY_MS = 3_600_000
const TIDIED_KEY = "runs.tidied_at"

/** The file of a run's log. */
export const runLogPath = (runtimeDir: string, id: string): string => join(runtimeDir, "runs", `${id}.jsonl`)

const KEY_BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/
const KEY_END = /-----END [A-Z ]*PRIVATE KEY-----/
const KEY_MARK = "[redacted:private-key-block]"

/** Drops the lines of private keys: the harness's redactor marks the first line only, since it reads line by line. Keeps its place between calls. */
class KeyFilter {
    private left = 0

    public lines(lines: readonly string[]): string[] {
        return lines.flatMap((line) => {
            let rest = line
            let out = ""
            let marked = false
            while (rest !== "") {
                if (this.left > 0) {
                    const end = KEY_END.exec(rest)
                    if (end === null) {
                        this.left -= 1
                        break
                    }
                    this.left = 0
                    rest = rest.slice(end.index + end[0].length)
                    continue
                }
                const begin = KEY_BEGIN.exec(rest)
                if (begin === null) {
                    out += rest
                    break
                }
                out += rest.slice(0, begin.index) + KEY_MARK
                marked = true
                this.left = KEY_LINES
                rest = rest.slice(begin.index + begin[0].length)
            }
            return out !== "" || marked ? [out] : []
        })
    }
}

/** One short text for a row, an event or the console: control sequences out, secrets redacted, on one line, at most `chars` long. */
export const cleanText = (text: string, chars: number): string => {
    const lines = stripVTControlCharacters(text).split(/\r\n|\r|\n/)
    const flat = redactSecrets(new KeyFilter().lines(lines).join("\n")).replaceAll(/\p{Cc}+/gu, " ").trim()
    return flat.length > chars ? `${flat.slice(0, chars - 1)}…` : flat
}

/** A value no rule takes for a stand-in, for asking the redactor whether a text is the start of a secret whose value would follow. */
const PROBE = "Q7w9Zk2LmX4pRt"
const startsSecret = (text: string): boolean => {
    const end = text.slice(-FIELD_CHARS)
    return [`${end}"${PROBE}"`, `${end}="${PROBE}"`].some((probe) => !redactSecrets(probe).includes(PROBE))
}

/**
 * Turns the chunks of one stream into whole redacted lines. A line is held until its end arrives, and with it every line that could be the start of a secret
 * which goes on in the next one (`token =` at the end of a line). A line that never ends is cut before the word the cut falls in, and its rest dropped.
 */
export class LineRedactor {
    private readonly decoder = new StringDecoder("utf8")
    private readonly keys = new KeyFilter()
    private partial = ""
    private held: string[] = []
    private skipping = false

    public push(chunk: Buffer): string[] {
        return this.take(this.decoder.write(chunk))
    }

    /** The lines still held, at the end of the stream. */
    public flush(): string[] {
        const lines = this.take(`${this.decoder.end()}\n`)
        return [...lines, ...this.release(this.held.length)]
    }

    private take(text: string): string[] {
        const parts = (this.partial + text).split(/\r\n|\r|\n/)
        this.partial = parts.pop() ?? ""
        for (const part of parts) {
            if (!this.skipping) this.held.push(stripVTControlCharacters(part))
            this.skipping = false
        }
        if (this.skipping) this.partial = ""
        else if (this.partial.length > PENDING_CHARS) {
            // Up to its last whole word: what a cut through a word leaves could be the half of a secret nothing recognises.
            const head = stripVTControlCharacters(this.partial.slice(0, LINE_CHARS))
            let end = head.length
            while (end > 0 && head.charAt(end - 1).trim() !== "") end -= 1
            const kept = head.slice(0, end)
            this.held.push(`${kept}[the rest of a long line is left out]`)
            this.partial = ""
            this.skipping = true
        }
        let ready = this.held.length
        while (ready > 0 && startsSecret(this.held.slice(Math.max(0, ready - 5), ready).join("\n").trimEnd())) ready -= 1
        if (ready === 0 && this.held.reduce((sum, line) => sum + line.length, 0) > PENDING_CHARS) {
            this.held = ["[output left out: no place to cut it without the risk of splitting a secret]"]
            ready = 1
        }
        return this.release(ready)
    }

    private release(count: number): string[] {
        const lines = this.keys.lines(this.held.splice(0, count))
        if (lines.length === 0) return []
        return redactSecrets(lines.join("\n"))
            .split("\n")
            .filter((line) => line.trim() !== "")
            .map((line) => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}… [the rest of a long line is left out]` : line))
    }
}

type Level = Parameters<RunLog["event"]>[0]
type Fields = Parameters<RunLog["event"]>[2]

/** Where events are shown; a terminal gets colour, anything else plain text. */
export type LogConsole = NodeJS.WritableStream

const LEVEL_COLOUR = { info: "cyan", warn: "yellow", error: "red" } as const

/** The time of day where this host is, for a person who reads the line as it appears; the file and the store keep UTC. */
const localTime = (at: string): string => {
    const time = new Date(at)
    return [time.getHours(), time.getMinutes(), time.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":")
}

/** One event as a console line: the local time, the level, the kind, the first eight characters of the run's id, the message. */
export const consoleLine = (at: string, level: Level, kind: string, id: string, message: string, stream: LogConsole): string => {
    const paint = (colour: "cyan" | "yellow" | "red" | "dim", text: string): string => styleText(colour, text, { stream })
    return `${paint("dim", localTime(at))}  ${paint(LEVEL_COLOUR[level], level.toUpperCase().padEnd(5))}  ${kind.padEnd(8)}  ${paint("dim", id.slice(0, 8))}  ${message}\n`
}

/** A value that is no plain one as the text a field holds. */
const textOf = (value: unknown): string => {
    if (typeof value === "string") return value
    return typeof value === "object" ? JSON.stringify(value) : inspect(value)
}

/** A field of an event: a text is redacted as the value of its name too, so `{api_token: "..."}` is caught where the text alone says nothing. */
const fieldOf = (name: string, value: unknown): unknown => {
    if (value === null || typeof value === "number" || typeof value === "boolean") return value
    const text = cleanText(textOf(value), FIELD_CHARS)
    const assigned = `_${name}="${text}"`
    return redactSecrets(assigned) === assigned ? text : "[redacted]"
}

/** What the logs of a process share. */
export interface RunLogHost {
    readonly runtimeDir: string
    /** Under `--json`: the console says nothing. */
    readonly silent: boolean
    /** The process's stderr when absent, so its stdout stays the verb's result. */
    readonly console?: LogConsole
}

const reasonOf = (error: unknown): string => (error instanceof Error && "code" in error ? String(error.code) : String(error))

/** Opens the log of run `id`. Its file is made at the first line. */
export const runLogOn = (host: RunLogHost, id: string, kind: Kind | CoordinatorKind): RunLog => {
    const path = runLogPath(host.runtimeDir, id)
    const shown = host.console ?? process.stderr
    const redactors = { stdout: new LineRedactor(), stderr: new LineRedactor() }
    let file: number | undefined
    let size = 0
    let broken = false
    let tail: string[] = []
    let tailBytes = 0
    let full = false
    let left = 0
    let closed = false

    const print = (at: string, level: Level, message: string): void => {
        if (!host.silent) shown.write(consoleLine(at, level, kind, id, message, shown))
    }
    const now = (): string => new Date().toISOString()
    const eventLine = (at: string, level: Level, message: string, fields?: Fields): string =>
        `${JSON.stringify({ at, type: "event", level, kind, run: id, message, ...(fields === undefined ? {} : { fields: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, fieldOf(name, value)])) }) })}\n`

    /** Appends whole lines, if the file stays within `limit`; false when it would not. */
    const append = (text: string, limit: number): boolean => {
        if (broken) return true
        try {
            if (file === undefined) {
                mkdirSync(dirname(path), { recursive: true })
                file = openSync(path, "a", 0o600)
                size = fstatSync(file).size
            }
            const bytes = Buffer.from(text)
            if (size + bytes.length > limit) return false
            for (let done = 0; done < bytes.length;) done += writeSync(file, bytes, done)
            size += bytes.length
        } catch (error: unknown) {
            broken = true
            print(now(), "warn", `the log file cannot be written (${reasonOf(error)}); the run goes on without it`)
        }
        return true
    }

    const keep = (stream: "stdout" | "stderr", lines: readonly string[]): void => {
        if (lines.length === 0 || broken) return
        const at = now()
        const records = lines.map((text) => `${JSON.stringify({ at, type: "output", stream, text })}\n`)
        if (!full && append(records.join(""), HEAD_BYTES)) return
        for (const record of records) {
            if (!full && append(record, HEAD_BYTES)) continue
            full = true
            tail.push(record)
            tailBytes += Buffer.byteLength(record)
        }
        let drop = 0
        while (tailBytes > TAIL_BYTES) {
            tailBytes -= Buffer.byteLength(tail[drop] ?? "")
            drop += 1
        }
        tail.splice(0, drop)
        left += drop
    }

    return {
        path,
        event: (level, message, fields) => {
            const at = now()
            const text = cleanText(message, MESSAGE_CHARS)
            append(eventLine(at, level, text, fields), closed ? LOG_CAP_BYTES : OPEN_BYTES)
            print(at, level, text)
        },
        plan: (steps: readonly PlannedStep[]) => {
            const named = steps.map((step) => ({ id: cleanText(step.id, FIELD_CHARS), label: cleanText(step.label, FIELD_CHARS), ...(step.kind === undefined ? {} : { kind: step.kind }) }))
            append(`${JSON.stringify({ at: now(), type: "plan", run: id, steps: named })}\n`, OPEN_BYTES)
        },
        output: (chunk, stream) => {
            keep(stream, redactors[stream].push(chunk))
        },
        close: () => {
            keep("stdout", redactors.stdout.flush())
            keep("stderr", redactors.stderr.flush())
            if (left > 0) append(eventLine(now(), "warn", `${String(left)} output lines are left out here: the log reached its size limit`), LOG_CAP_BYTES)
            if (tail.length > 0) append(tail.join(""), LOG_CAP_BYTES)
            tail = []
            tailBytes = 0
            left = 0
            closed = true
            if (file !== undefined) {
                try {
                    closeSync(file)
                } catch {
                    // the lines are written; a handle that does not close ends with the process
                }
            }
            file = undefined
        },
    }
}

type Transact = <T>(work: (db: DatabaseSync) => T) => T

/** Whether nobody tidied the runs of this host within the hour; whoever is told so does it, and no other until the next hour. */
export const tidyDue = (transact: Transact): boolean =>
    transact((db) => {
        const last = Number(db.prepare("SELECT value FROM core_meta WHERE key = ?").get(TIDIED_KEY)?.value ?? 0)
        const nowMs = Date.now()
        // A mark in the future (the clock went back) counts as none.
        if (last <= nowMs && nowMs - last < TIDY_EVERY_MS) return false
        db.prepare("INSERT INTO core_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(TIDIED_KEY, String(nowMs))
        return true
    })

/**
 * Deletes the logs whose row retention removed, so a log lives exactly as long as its row; returns how many went. The folder is listed before the rows are
 * read, so the log of a run that opens in between is never taken for one without a row.
 */
export const pruneRunLogs = (transact: Transact, runtimeDir: string): number => {
    const folder = dirname(runLogPath(runtimeDir, "any"))
    let names: string[]
    try {
        names = readdirSync(folder)
    } catch {
        return 0
    }
    const logs = names.flatMap((name) => /^([0-9a-f]{16})\.jsonl$/.exec(name)?.[1] ?? [])
    const kept = new Set(transact((db) => db.prepare("SELECT id FROM runs").all().map((row) => String(row.id))))
    return logs.filter((id) => {
        if (kept.has(id)) return false
        try {
            unlinkSync(runLogPath(runtimeDir, id))
            return true
        } catch {
            // open in another process (Windows): the next clean-up takes it
            return false
        }
    }).length
}
