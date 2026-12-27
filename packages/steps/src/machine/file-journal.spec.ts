import assert from "node:assert/strict"
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, it } from "node:test"
import { STEPS_ERROR_CODES } from "../errors.ts"
import type { RunEvent } from "../events.ts"
import type { RunRecord } from "../journal.ts"
import { FileJournal } from "./file-journal.ts"

const record = (id = "20260102-030405000-ab12", verb = "open"): RunRecord => ({
    v: 1,
    id,
    verb,
    version: "1.0.0",
    input: {},
    values: {},
    startedAt: "2026-01-02T03:04:05.000Z",
    endedAt: null,
    outcome: null,
    over: false,
    held: false,
    behind: null,
    covered: false,
    way: null,
    steps: [],
})

const said = (text: string): RunEvent => ({ v: 1, at: "2026-01-02T03:04:05.000Z", run: "x", type: "line", level: "say", text: { vi: text, en: text } })

const fresh = (): { readonly folder: string; readonly journal: FileJournal } => {
    const folder = join(mkdtempSync(join(tmpdir(), "steps-")), "runs")
    return { folder, journal: new FileJournal(folder) }
}

describe("FileJournal", () => {
    it("answers what was written last, and nothing for a run there is not", async () => {
        const { journal } = fresh()
        assert.deepEqual(await journal.ids(), [])
        assert.equal(await journal.read(record().id), null)

        await journal.write(record())
        await journal.write({ ...record(), verb: "close" })
        await journal.write(record("20260103-030405000-0001"))

        assert.equal((await journal.read(record().id))?.verb, "close")
        assert.deepEqual(await journal.ids(), ["20260103-030405000-0001", record().id])
    })

    it("opens for its owner alone", { skip: process.platform === "win32" }, async () => {
        const { folder, journal } = fresh()
        await journal.write(record())
        await journal.append(record().id, said("x"))
        const work = await journal.freshFolder(record().id)
        const mode = (path: string): number => statSync(path).mode & 0o777

        assert.deepEqual([folder, join(folder, record().id), work].map(mode), [0o700, 0o700, 0o700])
        assert.deepEqual([join(folder, record().id, "run.json"), join(folder, record().id, "events.jsonl")].map(mode), [0o600, 0o600])
    })

    it("reads the version before when a cut left the next one half written", async () => {
        const { folder, journal } = fresh()
        await journal.write(record())
        writeFileSync(join(folder, record().id, "run.json.next"), '{"v":1,"id":"2026')

        assert.deepEqual(await journal.read(record().id), record())
        await journal.write({ ...record(), verb: "close" })
        assert.equal((await journal.read(record().id))?.verb, "close")
    })

    it("does not believe a record that says it is another run: its id would be a path", async () => {
        const { folder, journal } = fresh()
        await journal.write(record())
        const path = join(folder, record().id, "run.json")
        for (const id of ["../../elsewhere", "20260103-030405000-0001"]) {
            writeFileSync(path, JSON.stringify({ ...record(), id }))
            await assert.rejects(journal.read(record().id), { code: STEPS_ERROR_CODES.JournalUnreadable, params: { path } })
        }
    })

    it("says which file it cannot read, and takes none for a run that is not one", async () => {
        const { folder, journal } = fresh()
        await journal.write(record())
        const path = join(folder, record().id, "run.json")
        for (const text of ["{", "[]", '{"v":2,"id":"x","steps":[]}']) {
            writeFileSync(path, text)
            await assert.rejects(journal.read(record().id), { code: STEPS_ERROR_CODES.JournalUnreadable, params: { path } })
        }
    })

    it("never makes a path of an id that is not of its own form", async () => {
        const { folder, journal } = fresh()
        mkdirSync(join(folder, "..", "other"), { recursive: true })
        writeFileSync(join(folder, "..", "other", "run.json"), JSON.stringify(record()))

        assert.equal(await journal.read("../other"), null)
    })

    it("says why it cannot write", async () => {
        const { folder, journal } = fresh()
        writeFileSync(folder, "a file stands where the folder should")

        await assert.rejects(journal.write(record()), { code: STEPS_ERROR_CODES.JournalUnwritable })
    })

    it("adds events, and leaves a line that is still being written for the next look", async () => {
        const { folder, journal } = fresh()
        await journal.write(record())
        assert.deepEqual(await journal.events(record().id, 0), [])
        await journal.append(record().id, said("one"))
        await journal.append(record().id, said("two"))
        appendFileSync(join(folder, record().id, "events.jsonl"), '{"v":1,"at"')

        assert.deepEqual(await journal.events(record().id, 0), [said("one"), said("two")])
        assert.deepEqual(await journal.events(record().id, 1), [said("two")])
        assert.deepEqual(await journal.events(record().id, 2), [])
    })

    it("begins a new line after one a cut left half written, and passes over that one", async () => {
        const { folder, journal } = fresh()
        await journal.write(record())
        await journal.append(record().id, said("one"))
        appendFileSync(join(folder, record().id, "events.jsonl"), '{"v":1,"at"')

        await journal.append(record().id, said("two"))
        await journal.append(record().id, said("three"))

        assert.deepEqual(await journal.events(record().id, 0), [said("one"), said("two"), said("three")])
        assert.deepEqual(await journal.events(record().id, 2), [said("three")])
    })

    it("says in a coded error that the private folder cannot be made", async () => {
        const { folder, journal } = fresh()
        writeFileSync(folder, "a file stands where the folder should")

        await assert.rejects(journal.freshFolder(record().id), { code: STEPS_ERROR_CODES.JournalUnwritable })
    })

    it("empties the private folder each time it is asked for, and removes it and the run", async () => {
        const { folder, journal } = fresh()
        await journal.write(record())
        const work = await journal.freshFolder(record().id)
        writeFileSync(join(work, "secret"), "x")

        await journal.freshFolder(record().id)
        assert.deepEqual(readdirSync(work), [])
        await journal.removeFolder(record().id)
        assert.deepEqual(readdirSync(join(folder, record().id)), ["run.json"])
        assert.match(readFileSync(join(folder, record().id, "run.json"), "utf8"), /"verb":"open"/u)
        await journal.remove(record().id)
        assert.deepEqual(await journal.ids(), [])
    })
})
