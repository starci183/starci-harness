import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost } from "../../proof/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobEffectDeclaration } from "./effects.port.ts"
import { EffectsService, isActLostError } from "./effects.service.ts"

const KEY = "job:send"
const effect = (settle: JobEffectDeclaration["settle"]): JobEffectDeclaration => ({ name: "smtp", settle })
const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof JobsError && cause.code === code

const world = (begin: object = { state: "new", tries: 1, result: null, sealed: null }, sealing?: string) => {
    const host = new RecordingHost()
    const database = new RecordingDatabase({ job_effect_begin: () => [begin] })
    const effects = new EffectsService({ manager: database.manager, schema: "app_jobs" }, host, sealing === undefined ? undefined : { reveal: () => sealing })
    const acted: string[] = []
    const act = (): Promise<{ readonly id: number }> => { acted.push("act"); return Promise.resolve({ id: 7 }) }
    return { host, database, effects, acted, act, calls: () => database.calls.map(({ name }) => name) }
}

test("an act is announced before and its result kept after it", async () => {
    const { host, database, effects, act, calls } = world()
    assert.deepEqual(await effects.once(KEY, effect("repeatable"), { act }), { id: 7 })
    assert.deepEqual(calls(), ["job_effect_begin", "job_effect_settle"])
    assert.deepEqual(database.argsOf("job_effect_settle"), [[KEY, '{"id":7}', null, host.at]])
})

test("an act that has its result is not made again", async () => {
    const { effects, act, acted } = world({ state: "settled", result: { id: 1 }, sealed: null })
    assert.deepEqual(await effects.once(KEY, effect("person"), { act }), { id: 1 })
    assert.deepEqual(acted, [])
})

test("a lost outcome is settled as declared: act again, ask, or leave it to a person", async () => {
    const lost = { state: "unknown", result: null, sealed: null }
    const again = world(lost)
    await again.effects.once(KEY, effect("repeatable"), { act: again.act })
    assert.deepEqual(again.acted, ["act"])
    const found = world(lost)
    assert.deepEqual(await found.effects.once(KEY, effect("confirm"), { act: found.act, confirm: () => Promise.resolve({ id: 2 }) }), { id: 2 })
    assert.deepEqual(found.acted, [])
    const missing = world(lost)
    await missing.effects.once(KEY, effect("confirm"), { act: missing.act, confirm: () => Promise.resolve(null) })
    assert.deepEqual(missing.acted, ["act"])
    const person = world(lost)
    await assert.rejects(person.effects.once(KEY, effect("person"), { act: person.act }), isActLostError)
    assert.deepEqual(person.acted, [])
    assert.equal(isActLostError(new Error("other")), false)
})

test("an act that failed takes its intent back, unless it does not know whether it happened", async () => {
    const failed = world()
    await assert.rejects(failed.effects.once(KEY, effect("person"), { act: () => Promise.reject(new Error("refused")) }), /refused/u)
    assert.deepEqual(failed.calls(), ["job_effect_begin", "job_effect_release"])
    const later = world({ state: "unknown", tries: 3, result: null, sealed: null })
    await assert.rejects(later.effects.once(KEY, effect("repeatable"), { act: () => Promise.reject(new Error("refused")) }), /refused/u)
    assert.deepEqual(later.database.argsOf("job_effect_release"), [[KEY, 3]], "only the intent of this try")
    const unknown = world()
    await assert.rejects(unknown.effects.once(KEY, effect("person"), { act: () => Promise.reject(Object.assign(new Error("timeout"), { outcomeUnknown: true })) }), /timeout/u)
    assert.deepEqual(unknown.calls(), ["job_effect_begin"])
})

test("a secret result is kept sealed under its key, and opened for the same key only", async () => {
    const sealing = randomBytes(32).toString("base64")
    const { database, effects, act } = world(undefined, sealing)
    await effects.once(KEY, effect("repeatable"), { act, secret: true })
    const [, plain, sealed] = database.argsOf("job_effect_settle")[0] ?? []
    assert.equal(plain, "null")
    assert.ok(typeof sealed === "string" && !Buffer.from(sealed, "base64").toString("latin1").includes("id"))
    const later = world({ state: "settled", result: null, sealed }, sealing)
    assert.deepEqual(await later.effects.once(KEY, effect("repeatable"), { act: later.act, secret: true }), { id: 7 })
    const other = world({ state: "settled", result: null, sealed }, randomBytes(32).toString("base64"))
    await assert.rejects(other.effects.once(KEY, effect("repeatable"), { act: other.act, secret: true }))
})

test("what is wrong with a call is told before anything is written", async () => {
    const { effects, act, calls } = world()
    await assert.rejects(effects.once("nokey", effect("repeatable"), { act }), refusedWith(JOBS_ERROR_CODES.EffectKeyInvalid))
    await assert.rejects(effects.once(KEY, effect("confirm"), { act }), refusedWith(JOBS_ERROR_CODES.EffectConfirmMissing))
    await assert.rejects(effects.once(KEY, effect("repeatable"), { act, secret: true }), refusedWith(JOBS_ERROR_CODES.EffectSealingKey))
    assert.deepEqual(calls(), [])
})

test("a result can be written in the transaction of the caller", async () => {
    const { host, database, effects } = world()
    await effects.settleIn(database.manager, KEY, undefined)
    assert.deepEqual(database.argsOf("job_effect_settle"), [[KEY, "null", null, host.at]])
    await assert.rejects(effects.settleIn(database.manager, "nokey", 1), refusedWith(JOBS_ERROR_CODES.EffectKeyInvalid))
})
