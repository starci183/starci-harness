import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { EffectCall, JobEffectDeclaration } from "./effects.port.ts"
import { EffectsService, isActLostError } from "./effects.service.ts"
import { notMade, outsideCall } from "./not-made.ts"

const KEY = "job:send"
const effect = (settle: JobEffectDeclaration["settle"]): JobEffectDeclaration => ({ name: "smtp", settle })
const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof JobsError && cause.code === code

const world = (begin: object = { state: "new", result: null, sealed: null }, sealing?: string) => {
    const host = new RecordingHost()
    const database = new RecordingDatabase({ job_effect_begin: () => [begin] })
    const effects = new EffectsService({ manager: database.manager, schema: "app_jobs" }, host, sealing === undefined ? undefined : { reveal: () => sealing })
    const acted: string[] = []
    const act = () => outsideCall(() => { acted.push("act"); return Promise.resolve({ id: 7 }) })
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

test("an act takes its intent back only when its failure says that it was not made, and never where a read can tell", async () => {
    const refused = (): Promise<never> => Promise.reject(notMade(new Error("refused")))
    const bare = (): Promise<never> => Promise.reject(Object.assign(new Error("refused by whom?"), { status: 422, code: "ECONNREFUSED" }))
    const lost = (): Promise<never> => Promise.reject(new Error("timeout"))
    for (const [settle, act, releases] of [["person", refused, 1], ["repeatable", refused, 1], ["repeatable", lost, 0], ["repeatable", bare, 0], ["confirm", refused, 0], ["confirm", lost, 0]] as const) {
        const failed = world()
        await assert.rejects(failed.effects.once(KEY, effect(settle), { act, confirm: () => Promise.resolve(null) }), /refused|timeout/u)
        assert.equal(failed.database.argsOf("job_effect_release").length, releases, settle)
    }
})

test("a lost answer of an act only a person settles is told as one at once, with what happened", async () => {
    const cause = new Error("timeout")
    const lost = world()
    await assert.rejects(lost.effects.once(KEY, effect("person"), { act: () => Promise.reject(cause) }), (error: unknown) => isActLostError(error) && error instanceof Error && error.cause === cause)
    assert.deepEqual(lost.calls(), ["job_effect_begin"])
})

test("an act that leaves outsideCall out does not compile, and one that a read confirms may answer as it is", async () => {
    type Bare = () => Promise<string>
    const compiles: Bare extends EffectCall<string>["act"] ? true : false = false
    assert.equal(compiles, false)
    const { effects, database } = world()
    assert.equal(await effects.once(KEY, { name: "smtp", settle: "confirm" }, { act: () => Promise.resolve("sent"), confirm: () => Promise.resolve(null) }), "sent")
    assert.equal(database.argsOf("job_effect_settle")[0]?.[1], '"sent"')
})

test("an act whose result cannot be written is no act that was not made: a person hears of it at once, any other is settled by the next start", async () => {
    const away = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED", syscall: "connect" })
    for (const settle of ["person", "repeatable", "confirm"] as const) {
        const database = new RecordingDatabase({ job_effect_begin: () => [{ state: "new", result: null, sealed: null }], job_effect_settle: () => { throw away } })
        const effects = new EffectsService({ manager: database.manager, schema: "app_jobs" }, new RecordingHost())
        const cause: unknown = await effects.once(KEY, effect(settle), { act: () => outsideCall(() => Promise.resolve("paid")), confirm: () => Promise.resolve(null) }).then(() => undefined, (error: unknown) => error)
        assert.equal(isActLostError(cause), settle === "person")
        assert.equal(cause instanceof Error && settle === "person" ? cause.cause : cause, away)
        assert.deepEqual(database.argsOf("job_effect_release"), [])
    }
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
