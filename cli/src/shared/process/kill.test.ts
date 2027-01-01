import assert from "node:assert/strict"
import test from "node:test"
import { Refusal } from "../errors.js"
import { withCore } from "../state/store.js"
import { ownStore } from "./door-fixture.js"
import { killRun } from "./kill.js"
import { ledgerHost, thisProcess } from "./host.js"
import { ledgerOn } from "./ledger.js"

const store = ownStore("starci-kill-")
test.after(store.remove)

const CHILD = 424_242
const CHILD_START = Date.parse("2026-12-24T01:00:00.000Z")
const never = (): boolean => assert.fail("nothing is killed")
const rowOf = (id: string) => withCore((db) => db.prepare("SELECT state, reason FROM runs WHERE id = ?").get(id))
const opened = (): string => {
    const ledger = ledgerOn(ledgerHost())
    const id = ledger.open({ kind: "tsc", label: "spec", cwd: store.dir })
    ledger.start(id, { ...thisProcess(), pid: CHILD, startedAt: new Date(CHILD_START).toISOString() })
    return id
}
const refused = (code: string) => (error: unknown): boolean => error instanceof Refusal && error.code === code

void test("a kill takes only a process proven to be the run's own, the command before its holder, and the row ends stopped", () => {
    const id = opened()
    const given = { execute: true, by: "spec", alive: () => true, kill: never }
    assert.throws(() => killRun(id, { ...given, startOf: () => CHILD_START + 600_000 }), refused("LANE_KILL_REUSED"))
    assert.throws(() => killRun(id, { ...given, startOf: () => null }), refused("LANE_KILL_UNPROVEN"))
    assert.deepEqual([killRun(id, { ...given, execute: false, startOf: () => CHILD_START })?.target, rowOf(id)?.state], [CHILD, "running"])
    const killed: number[] = []
    const done = killRun(id.slice(0, 8), { ...given, startOf: () => CHILD_START, kill: (pid) => killed.push(pid) > 0 })
    assert.deepEqual([done?.id, done?.killed, killed], [id, true, [CHILD]])
    assert.deepEqual({ ...rowOf(id) }, { state: "stopped", reason: "killed" })
    assert.equal(killRun(id, { ...given, startOf: () => CHILD_START }), undefined, "a run that ended has nothing to kill")
})

void test("a run whose processes are gone is only closed, and an id too short or unknown names none", () => {
    const id = opened()
    const given = { execute: true, by: "spec", alive: () => false, startOf: () => null, kill: never }
    assert.equal(killRun(id.slice(0, 7), given), undefined)
    assert.equal(killRun("no-such-run", given), undefined)
    const done = killRun(id, given)
    assert.deepEqual([done?.killed, done?.reclaimedOnly, rowOf(id)?.state], [false, true, "lost"])
})
