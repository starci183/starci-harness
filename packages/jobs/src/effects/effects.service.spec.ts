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

const world = (begin: object = { state: "new", result: null, sealed: null }, sealing?: string) => {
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

test("only an act a person settles takes its intent back, and only when its failure proves that it was not made", async () => {
    const refused = (): Promise<never> => Promise.reject(Object.assign(new Error("refused"), { status: 422 }))
    const failed = world()
    await assert.rejects(failed.effects.once(KEY, effect("person"), { act: refused }), /refused/u)
    assert.deepEqual(failed.database.argsOf("job_effect_release"), [[KEY]])
    // the next start repeats the one and asks for the other: a refusal may be that of a later call than the one that got through
    for (const settle of ["repeatable", "confirm"] as const) {
        for (const act of [refused, (): Promise<never> => Promise.reject(new Error("timeout"))]) {
            const lost = world()
            await assert.rejects(lost.effects.once(KEY, effect(settle), { act, confirm: () => Promise.resolve(null) }), /refused|timeout/u)
            assert.deepEqual(lost.calls(), ["job_effect_begin"])
        }
    }
})

test("a lost answer of an act only a person settles is told as one at once, with what happened", async () => {
    const cause = new Error("timeout")
    const lost = world()
    await assert.rejects(lost.effects.once(KEY, effect("person"), { act: () => Promise.reject(cause) }), (error: unknown) => isActLostError(error) && error instanceof Error && error.cause === cause)
    assert.deepEqual(lost.calls(), ["job_effect_begin"])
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
