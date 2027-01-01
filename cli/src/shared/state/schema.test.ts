// A store has the shape its file's name says: another shape is another file, which starts empty, and the one before it is never touched, only deleted once unused.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import test from "node:test"
import type { TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { connect, openCore } from "./ledger.js"
import { HOST_FILE, HOST_SCHEMA, PROJECT_FILE, PROJECT_SCHEMA, dropUnusedStores, fingerprintOf, logsOf } from "./schema.js"

const DAY = 24 * 60 * 60 * 1000

const folderOf = (t: TestContext): string => {
    const dir = mkdtempSync(join(tmpdir(), "stores-"))
    t.after(() => { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) })
    return dir
}

/** A store of another shape in `dir`, with the log of one run beside it, last written `days` ago. */
const olderStore = (dir: string, name: string, days: number): string => {
    const file = join(dir, name)
    const db = connect(file)
    db.exec("CREATE TABLE runs (id TEXT PRIMARY KEY); INSERT INTO runs VALUES ('theirs')")
    db.close()
    mkdirSync(join(logsOf(file), "runs"), { recursive: true })
    writeFileSync(join(logsOf(file), "runs", "theirs.jsonl"), "{}")
    age(file, days)
    return file
}

const age = (file: string, days: number): void => {
    const at = new Date(Date.now() - days * DAY)
    for (const path of [file, `${file}-wal`]) if (existsSync(path)) utimesSync(path, at, at)
}

void test("the core.sqlite of another CLI copy stays byte for byte beside the new store, which starts empty, and so does any file that is no store of this kind", (t) => {
    const dir = folderOf(t)
    const old = join(dir, "core.sqlite")
    const db = connect(old)
    db.exec("CREATE TABLE lane_slots (kind TEXT, n INTEGER); INSERT INTO lane_slots VALUES ('gate', 1); CREATE TABLE heavy_slots (id TEXT PRIMARY KEY, cores INTEGER); INSERT INTO heavy_slots VALUES ('row', 2)")
    db.close()
    for (const name of [PROJECT_FILE, "host-notes.sqlite", "host-0123456789.sqlite", "machine.sqlite"]) writeFileSync(join(dir, name), "theirs")
    for (const name of readdirSync(dir)) age(join(dir, name), 400)
    const before = new Map(readdirSync(dir).map((name) => [name, readFileSync(join(dir, name))]))
    const store = openCore(join(dir, HOST_FILE))
    try {
        const tables = store.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => String(row.name))
        for (const table of ["runs", "lane_locks"]) assert.equal(store.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, 0, table)
        for (const table of ["lane_slots", "heavy_slots"]) assert.ok(!tables.includes(table), table)
        assert.deepEqual(dropUnusedStores(dir, HOST_FILE), [])
        for (const [name, bytes] of before) assert.deepEqual(readFileSync(join(dir, name)), bytes, name)
    } finally {
        store.close()
    }
})

void test("a schema that says something else has another file, white space aside, and two shapes in one folder both work", (t) => {
    const dir = folderOf(t)
    assert.equal(fingerprintOf(HOST_SCHEMA), fingerprintOf(`\n${HOST_SCHEMA.replaceAll("\n", "\n    ")} `))
    const other = `${HOST_SCHEMA}\nCREATE TABLE IF NOT EXISTS later (id TEXT);`
    const theirs = `host-${fingerprintOf(other)}.sqlite`
    assert.match(HOST_FILE, /^host-[0-9a-f]{8}\.sqlite$/u)
    assert.notEqual(theirs, HOST_FILE)
    const mine = openCore(join(dir, HOST_FILE))
    const later = connect(join(dir, theirs))
    try {
        later.exec(other)
        const event = "INSERT INTO host_events (at, kind, subject, data_json) VALUES ('now', 'probe', ?, '{}')"
        mine.prepare(event).run("mine")
        later.prepare(event).run("theirs")
        for (const [db, subject] of [[mine, "mine"], [later, "theirs"]] as const) assert.deepEqual(db.prepare("SELECT subject FROM host_events").all().map((row) => row.subject), [subject])
    } finally {
        mine.close()
        later.close()
    }
})

void test("a store of another schema goes with its log folder once nothing wrote it for seven days; one written since, one that is open and the own one stay", (t) => {
    const dir = folderOf(t)
    const [unused, recent, open] = [olderStore(dir, "host-00000001.sqlite", 8), olderStore(dir, "host-00000002.sqlite", 6), olderStore(dir, "host-00000003.sqlite", 8)]
    // One who only looks at a store writes nothing to it, though SQLite leaves an empty log with the time of the look.
    const reader = new DatabaseSync(unused, { readOnly: true })
    assert.equal(reader.prepare("SELECT id FROM runs").get()?.id, "theirs")
    reader.close()
    const holder = new DatabaseSync(open)
    try {
        assert.equal(holder.prepare("SELECT id FROM runs").get()?.id, "theirs")
        age(open, 8)
        openCore(join(dir, HOST_FILE)).close()
        assert.ok(!readdirSync(dir).some((name) => name.startsWith("host-00000001")), "file, -wal, -shm and folder")
        assert.ok(!existsSync(unused))
        for (const file of [recent, open]) assert.ok(existsSync(join(logsOf(file), "runs", "theirs.jsonl")) && existsSync(file), file)
        assert.equal(holder.prepare("SELECT id FROM runs").get()?.id, "theirs")
    } finally {
        holder.close()
    }
    age(open, 8)
    age(join(dir, HOST_FILE), 400)
    assert.deepEqual(dropUnusedStores(dir, HOST_FILE), ["host-00000003.sqlite"], "it goes once it is closed")
    assert.ok(existsSync(join(dir, HOST_FILE)))
})

void test("every statement the CLI writes out is one a store of this schema understands", () => {
    const stores = [HOST_SCHEMA, PROJECT_SCHEMA].map((schema) => {
        const db = new DatabaseSync(":memory:")
        db.exec(schema)
        return db
    })
    const refusalOf = (db: DatabaseSync, sql: string): string | undefined => {
        try {
            db.prepare(sql)
            return undefined
        } catch (error: unknown) {
            return String(error)
        }
    }
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
    const sources = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".js") && !file.endsWith(".test.js"))
    // Only texts without a hole: what a template puts in is not known here.
    const statements = sources.flatMap((file) => [...readFileSync(join(root, file), "utf8").matchAll(/(["`])((?:SELECT|INSERT|UPDATE|DELETE FROM) [^"`$]+)\1/gu)].map((found) => ({ file, sql: found[2] ?? "" })))
    assert.ok(statements.length > 40, String(statements.length))
    const refused = statements.map(({ file, sql }) => ({ file, sql, why: stores.map((db) => refusalOf(db, sql)) })).filter(({ why }) => !why.includes(undefined))
    for (const db of stores) db.close()
    assert.deepEqual(refused, [])
})
