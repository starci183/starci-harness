// The log of a run: a secret never reaches the file or the console wherever a chunk ends, a file keeps its size with the end of the output in it, the console
// is plain without a terminal and silent under --json, and a log lives as long as its row.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { Writable } from "node:stream"
import test from "node:test"
import type { TestContext } from "node:test"
import { stripVTControlCharacters } from "node:util"
import { LOG_CAP_BYTES, LineRedactor, cleanText, consoleLine, pruneRunLogs, runLogOn, runLogPath, tidyDue } from "./log.js"

const ID = "9f3a1c7be2d04411"
// Put together here, so that no file of the repository holds the shape of a credential.
const GITHUB = `ghp_${"a1B2".repeat(10)}`
const JWT = ["eyJhbGciOiJIUzI1", "eyJzdWIiOiIxMjM0", "c2lnbmF0dXJlLXZhbHVl"].join(".")
const VALUE = "Zk4mQ9tY7wLp2x"
const KEY_BODY = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC"
const PEM = [["-----BEGIN PRIVATE", "KEY-----"].join(" "), KEY_BODY, KEY_BODY, ["-----END PRIVATE", "KEY-----"].join(" ")].join("\n")

const folder = (t: TestContext): string => {
    const dir = mkdtempSync(join(tmpdir(), "starci-run-log-"))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true })
    })
    return dir
}

const screen = (terminal: boolean): { readonly stream: Writable; readonly text: () => string } => {
    let text = ""
    const stream = new Writable({
        write: (chunk: Buffer, _encoding, done) => {
            text += chunk.toString("utf8")
            done()
        },
    })
    if (terminal) Object.assign(stream, { isTTY: true, getColorDepth: () => 8 })
    return { stream, text: () => text }
}

type Line = Readonly<Record<string, unknown>>
const linesOf = (path: string): Line[] =>
    readFileSync(path, "utf8")
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line) as Line)

void test("events and output are JSON lines of one file, and only the events reach the console", (t) => {
    const dir = folder(t)
    const { stream, text } = screen(false)
    const log = runLogOn({ runtimeDir: dir, silent: false, console: stream }, ID, "tsc")
    assert.equal(log.path, runLogPath(dir, ID))
    log.event("info", "queued", { seconds: 12 })
    log.output(Buffer.from("src/a.ts(1,1): error TS2322\r\n\nFound 1 er"), "stdout")
    log.output(Buffer.from("ror"), "stdout")
    log.close()
    log.event("error", "failed: exit 2", { exitCode: 2 })
    const lines = linesOf(log.path)
    assert.deepEqual(
        lines.map((line) => [line.type, line.level ?? line.stream, line.message ?? line.text]),
        [["event", "info", "queued"], ["output", "stdout", "src/a.ts(1,1): error TS2322"], ["output", "stdout", "Found 1 error"], ["event", "error", "failed: exit 2"]],
    )
    assert.deepEqual([lines[0]?.run, lines[0]?.kind, lines[0]?.fields], [ID, "tsc", { seconds: 12 }])
    const shown = text().trimEnd().split("\n")
    assert.equal(shown.length, 2)
    assert.match(shown[0] ?? "", /^\d\d:\d\d:\d\d {2}INFO {3}tsc {7}9f3a1c7b {2}queued$/u)
    assert.match(shown[1] ?? "", /^\d\d:\d\d:\d\d {2}ERROR {2}tsc {7}9f3a1c7b {2}failed: exit 2$/u)
})

void test("the console shows the time of the host's own zone, the file keeps UTC", (t) => {
    const zone = process.env.TZ
    t.after(() => {
        if (zone === undefined) delete process.env.TZ
        else process.env.TZ = zone
    })
    process.env.TZ = "Asia/Ho_Chi_Minh"
    const at = "2026-12-23T22:48:12.094Z"
    assert.equal(stripVTControlCharacters(consoleLine(at, "info", "tsc", ID, "queued", screen(false).stream)), "05:48:12  INFO   tsc       9f3a1c7b  queued\n")
    const dir = folder(t)
    const log = runLogOn({ runtimeDir: dir, silent: true }, ID, "tsc")
    log.event("info", "queued")
    assert.match(String(linesOf(log.path)[0]?.at), /Z$/u)
})

void test("the console has colour on a terminal only, and says nothing under --json", (t) => {
    const dir = folder(t)
    const { FORCE_COLOR: forced, NO_COLOR: none } = process.env
    delete process.env.FORCE_COLOR
    delete process.env.NO_COLOR
    t.after(() => {
        if (forced !== undefined) process.env.FORCE_COLOR = forced
        if (none !== undefined) process.env.NO_COLOR = none
    })
    const say = (terminal: boolean, silent: boolean): string => {
        const { stream, text } = screen(terminal)
        runLogOn({ runtimeDir: dir, silent, console: stream }, ID, "eslint").event("warn", "waits")
        return text()
    }
    const coloured = say(true, false)
    assert.notEqual(coloured, stripVTControlCharacters(coloured))
    assert.equal(stripVTControlCharacters(coloured).slice(9), say(false, false).slice(9))
    assert.equal(say(true, true), "")
    assert.equal(linesOf(runLogPath(dir, ID)).length, 3, "the file has the event under --json too")
})

void test("a secret is redacted wherever a chunk ends", () => {
    const cases = [`token is ${GITHUB} here`, `auth ${JWT}\nnext`, `db_password="${VALUE}"`, `db_password =\n  "${VALUE}"`, `db_password\n:\n\n"${VALUE}"`, `\u001B[31m${GITHUB.slice(0, 9)}\u001B[0m${GITHUB.slice(9)}`, PEM]
    const secrets = [GITHUB, JWT, VALUE, KEY_BODY]
    for (const text of cases) {
        const bytes = Buffer.from(`first é line\n${text}\nlast line`)
        for (let cut = 1; cut < bytes.length; cut += 1) {
            const redactor = new LineRedactor()
            const lines = [...redactor.push(bytes.subarray(0, cut)), ...redactor.push(bytes.subarray(cut)), ...redactor.flush()]
            const out = lines.join("\n")
            for (const secret of secrets) assert.ok(!out.includes(secret), `${text.slice(0, 12)} cut at ${String(cut)}`)
            assert.match(out, /\[redacted:/u)
            assert.deepEqual([lines[0], lines.at(-1)], ["first é line", "last line"])
        }
    }
})

void test("the two streams of a child never mix inside a line", (t) => {
    const dir = folder(t)
    const log = runLogOn({ runtimeDir: dir, silent: true }, ID, "test")
    log.output(Buffer.from(GITHUB.slice(0, 20)), "stdout")
    log.output(Buffer.from("a warning\n"), "stderr")
    log.output(Buffer.from(`${GITHUB.slice(20)}\n`), "stdout")
    log.close()
    assert.deepEqual(linesOf(log.path).map((line) => line.text), ["a warning", "[redacted:github-token]"])
})

void test("a private key whose end never comes takes a bounded part of the output with it", () => {
    const redactor = new LineRedactor()
    const lines = [...redactor.push(Buffer.from(`${PEM.split("\n").slice(0, 2).join("\n")}\n${"noise\n".repeat(300)}the end\n`)), ...redactor.flush()]
    assert.equal(lines[0], "[redacted:private-key-block]")
    assert.equal(lines.at(-1), "the end")
    assert.ok(!lines.join("").includes(KEY_BODY))
})

void test("a line that never ends is cut before the word the cut falls in", () => {
    const redactor = new LineRedactor()
    const blob = "x".repeat(200_000)
    const lines = [...redactor.push(Buffer.from(`data ${blob}`)), ...redactor.push(Buffer.from(`${GITHUB}\nafter\n`)), ...redactor.flush()]
    assert.deepEqual(lines, ["data [the rest of a long line is left out]", "after"])
})

void test("messages and fields are redacted, a field also by its name", (t) => {
    const dir = folder(t)
    const { stream, text } = screen(false)
    const log = runLogOn({ runtimeDir: dir, silent: false, console: stream }, ID, "build")
    log.event("info", `uses ${GITHUB}\nand \u001B[2Jgoes on`, { api_token: VALUE, pid: 7, url: GITHUB, held: ["a"], none: undefined })
    const [line] = linesOf(log.path)
    assert.equal(line?.message, "uses [redacted:github-token] and goes on")
    assert.deepEqual(line.fields, { api_token: "[redacted]", pid: 7, url: "[redacted:github-token]", held: "[\"a\"]", none: "undefined" })
    assert.ok(!text().includes(GITHUB) && !text().includes("\u001B"))
    assert.equal(cleanText(PEM, 100), "[redacted:private-key-block]")
})

void test("a log keeps its size: the head, a note of what is left out, the end and the last event", (t) => {
    const dir = folder(t)
    const log = runLogOn({ runtimeDir: dir, silent: true }, ID, "test")
    log.event("info", "started")
    for (let block = 0; block < 60; block += 1) log.output(Buffer.from(Array.from({ length: 500 }, (_, line) => `block ${String(block)} line ${String(line)} \u0007${"y".repeat(60)}\n`).join("")), "stdout")
    log.output(Buffer.from("the error is here"), "stdout")
    log.close()
    log.event("error", "failed: exit 1")
    assert.ok(statSync(log.path).size <= LOG_CAP_BYTES)
    const lines = linesOf(log.path)
    const note = lines.findIndex((line) => /^\d+ output lines are left out here/u.test(String(line.message)))
    assert.match(String(lines[1]?.text), /^block 0 line 0 /u)
    assert.ok(note > 1000)
    const outputs = lines.filter((line) => line.type === "output").length
    assert.equal(outputs + Number(/^\d+/u.exec(String(lines[note]?.message))?.[0]), 30_001, "every line is written or counted")
    assert.equal(lines.at(-2)?.text, "the error is here")
    assert.equal(lines.at(-1)?.message, "failed: exit 1")
})

void test("a file that cannot be written is said once and never fails the run", (t) => {
    const dir = folder(t)
    writeFileSync(join(dir, "runs"), "a file stands where the folder goes")
    const { stream, text } = screen(false)
    const log = runLogOn({ runtimeDir: dir, silent: false, console: stream }, ID, "tsc")
    log.event("info", "queued")
    log.output(Buffer.from("line\n"), "stdout")
    log.close()
    log.event("info", "passed")
    assert.equal(text().match(/cannot be written/gu)?.length, 1)
    assert.equal(text().split("\n").length, 4)
})

void test("a log goes when its row went and nothing else in the folder does, and a host is tidied once an hour", (t) => {
    const dir = folder(t)
    const db = new DatabaseSync(":memory:")
    t.after(() => {
        db.close()
    })
    db.exec("CREATE TABLE core_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE runs (id TEXT)")
    const gone = "0000000000000001"
    db.prepare("INSERT INTO runs VALUES (?)").run(ID)
    const transact = <T>(work: (store: DatabaseSync) => T): T => work(db)
    assert.equal(pruneRunLogs(transact, dir), 0, "no folder yet")
    mkdirSync(join(dir, "runs"))
    for (const name of [`${ID}.jsonl`, `${gone}.jsonl`, "notes.txt"]) writeFileSync(join(dir, "runs", name), "")
    assert.equal(pruneRunLogs(transact, dir), 1)
    assert.ok(!existsSync(runLogPath(dir, gone)))
    assert.equal(readdirSync(join(dir, "runs")).length, 2)
    assert.deepEqual([tidyDue(transact), tidyDue(transact)], [true, false])
    db.prepare("UPDATE core_meta SET value = ?").run(String(Date.now() - 3_700_000))
    assert.equal(tidyDue(transact), true)
})
