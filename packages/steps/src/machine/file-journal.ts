import type { FileHandle } from "node:fs/promises"
import { chmod, mkdir, open, readFile, readdir, rename, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { STEPS_ERROR_CODES, StepsError, systemCodeOf } from "../errors.ts"
import type { RunEvent } from "../events.ts"
import type { RunRecord } from "../journal.ts"
import type { RunJournal } from "../ports.ts"

const RUN_ID = /^[0-9]{8}-[0-9]{9}-[0-9a-z]{1,8}$/u
const PRIVATE_FOLDER = 0o700
const PRIVATE_FILE = 0o600

const isMissing = (error: unknown): boolean => systemCodeOf(error) === "ENOENT"

const reasonOf = (error: unknown): string => systemCodeOf(error) ?? String(error)

const isRecord = (value: unknown): value is RunRecord =>
    typeof value === "object" && value !== null && "v" in value && value.v === 1 && "id" in value && typeof value.id === "string" && "steps" in value && Array.isArray(value.steps)

/** Makes a rename last: without this a power cut can bring the old name back. Windows has no such call and is not where runs are kept for real. */
const syncFolder = async (folder: string): Promise<void> => {
    if (process.platform === "win32") return
    const handle = await open(folder, "r")
    try {
        await handle.sync()
    } finally {
        await handle.close()
    }
}

const ownFolder = async (folder: string): Promise<void> => {
    const first = await mkdir(folder, { recursive: true, mode: PRIVATE_FOLDER })
    await chmod(folder, PRIVATE_FOLDER)
    if (first === undefined) return
    // a new folder lasts only once the one it stands in is on the disk
    for (let made = folder; ; made = dirname(made)) {
        await syncFolder(dirname(made))
        if (made === first || made === dirname(made)) return
    }
}

/** The event of a line; null for one that a cut left half written. */
const eventOf = (line: string): RunEvent | null => {
    try {
        return JSON.parse(line) as RunEvent
    } catch {
        return null
    }
}

const LINE_END = 10

/** True when the next line would be glued to one that a cut or a full disk left half written. */
const endsInLine = async (handle: FileHandle): Promise<boolean> => {
    const { size } = await handle.stat()
    if (size === 0) return false
    const { buffer } = await handle.read(Buffer.alloc(1), 0, 1, size - 1)
    return buffer[0] !== LINE_END
}

/**
 * Runs as files, a folder for each: `run.json` (the journal), `events.jsonl` (the log) and `work/` (the private folder). A write goes to a new file, reaches the
 * disk and only then takes the name, so a cut leaves the version before or the new one.
 */
export class FileJournal implements RunJournal {
    private readonly folder: string

    /** `folder` holds the runs; it is made, and opened by its owner alone. */
    constructor(folder: string) {
        this.folder = folder
    }

    async write(record: RunRecord): Promise<void> {
        const folder = this.of(record.id)
        const path = join(folder, "run.json")
        const next = `${path}.next`
        try {
            await ownFolder(this.folder)
            await ownFolder(folder)
            const handle = await open(next, "w", PRIVATE_FILE)
            try {
                await handle.writeFile(JSON.stringify(record))
                await handle.sync()
            } finally {
                await handle.close()
            }
            await rename(next, path)
            await syncFolder(folder)
        } catch (cause) {
            throw new StepsError({ code: STEPS_ERROR_CODES.JournalUnwritable, params: { path, reason: reasonOf(cause) }, cause })
        }
    }

    async read(id: string): Promise<RunRecord | null> {
        // the id may have been typed: only the form this package gives one becomes a path
        if (!RUN_ID.test(id)) return null
        const path = join(this.of(id), "run.json")
        try {
            const value: unknown = JSON.parse(await readFile(path, "utf8"))
            // the id is a path further on, so a record that says it is another run is not believed
            if (isRecord(value) && value.id === id) return value
        } catch (cause) {
            if (isMissing(cause)) return null
            throw new StepsError({ code: STEPS_ERROR_CODES.JournalUnreadable, params: { path }, cause })
        }
        throw new StepsError({ code: STEPS_ERROR_CODES.JournalUnreadable, params: { path } })
    }

    async ids(): Promise<readonly string[]> {
        try {
            const names = await readdir(this.folder)
            return names
                .filter((name) => RUN_ID.test(name))
                .sort()
                .reverse()
        } catch (cause) {
            if (isMissing(cause)) return []
            throw new StepsError({ code: STEPS_ERROR_CODES.JournalUnreadable, params: { path: this.folder }, cause })
        }
    }

    async remove(id: string): Promise<void> {
        await rm(this.of(id), { recursive: true, force: true })
    }

    async freshFolder(id: string): Promise<string> {
        const folder = join(this.of(id), "work")
        try {
            await rm(folder, { recursive: true, force: true })
            await ownFolder(folder)
            return folder
        } catch (cause) {
            throw new StepsError({ code: STEPS_ERROR_CODES.JournalUnwritable, params: { path: folder, reason: reasonOf(cause) }, cause })
        }
    }

    async removeFolder(id: string): Promise<void> {
        const path = join(this.of(id), "work")
        try {
            await rm(path, { recursive: true, force: true })
        } catch (cause) {
            throw new StepsError({ code: STEPS_ERROR_CODES.FolderStays, params: { path, reason: reasonOf(cause) }, cause })
        }
    }

    async append(id: string, event: RunEvent): Promise<void> {
        const handle = await open(join(this.of(id), "events.jsonl"), "a+", PRIVATE_FILE)
        try {
            await handle.writeFile(`${(await endsInLine(handle)) ? "\n" : ""}${JSON.stringify(event)}\n`)
        } finally {
            await handle.close()
        }
    }

    async events(id: string, skip: number): Promise<readonly RunEvent[]> {
        try {
            const text = await readFile(join(this.of(id), "events.jsonl"), "utf8")
            // what stands after the last line end is still being written, or was cut
            const lines = text.split("\n").slice(0, -1)
            return lines
                .map(eventOf)
                .filter((event) => event !== null)
                .slice(skip)
        } catch (cause) {
            if (isMissing(cause)) return []
            throw new StepsError({ code: STEPS_ERROR_CODES.JournalUnreadable, params: { path: join(this.of(id), "events.jsonl") }, cause })
        }
    }

    private of(id: string): string {
        return join(this.folder, id)
    }
}
