import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { test } from "node:test"
import { RecordingDatabase, RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { BegunActs, underClaim } from "../jobs/claim.scope.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import { isEffectKey } from "./effect-key.ts"
import type { EffectCall, JobEffectDeclaration } from "./effects.port.ts"
import { EffectsService, isActLostError } from "./effects.service.ts"
import { notMade, outsideCall } from "./not-made.ts"

const KEY = "job:send"
const effect = (settle: JobEffectDeclaration["settle"]): JobEffectDeclaration => ({ name: "smtp", settle })
const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof JobsError && cause.code === code

const world = (begin: object = { state: "new", result: null, sealed: null, round: 0, said: false }, sealing?: string) => {
    const host = new RecordingHost()
    const database = new RecordingDatabase({ job_effect_open: () => [begin], job_effect_keep: () => [{ key: KEY }] })
    const effects = new EffectsService({ manager: database.manager, schema: "app_jobs" }, host, sealing === undefined ? undefined : { reveal: () => sealing })
    const acted: string[] = []
    const act = () => outsideCall(() => { acted.push("act"); return Promise.resolve({ id: 7 }) })
    return { host, database, effects, acted, act, calls: () => database.calls.map(({ name }) => name) }
}

test("an act is announced before and its result kept after it", async () => {
    const { host, database, effects, act, calls } = world()
    assert.deepEqual(await effects.once(KEY, effect("repeatable"), { act }), { id: 7 })
    assert.deepEqual(calls(), ["job_effect_open", "job_effect_keep"])
    assert.deepEqual(database.argsOf("job_effect_keep"), [[KEY, 0, '{"id":7}', null, host.at, null]])
})

test("an act that has its result is not made again", async () => {
    const { effects, act, acted } = world({ state: "settled", result: { id: 1 }, sealed: null, round: 0, said: false })
    assert.deepEqual(await effects.once(KEY, effect("person"), { act }), { id: 1 })
    assert.deepEqual(acted, [])
})

test("a lost outcome is settled as declared: act again, ask, or leave it to a person", async () => {
    const lost = { state: "unknown", result: null, sealed: null, round: 0, said: false }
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
        assert.equal(failed.database.argsOf("job_effect_undo").length, releases, settle)
    }
})

test("a lost answer of an act only a person settles is told as one at once, with what happened", async () => {
    const cause = new Error("timeout")
    const lost = world()
    await assert.rejects(lost.effects.once(KEY, effect("person"), { act: () => Promise.reject(cause) }), (error: unknown) => isActLostError(error) && error instanceof Error && error.cause === cause)
    assert.deepEqual(lost.calls(), ["job_effect_open"])
})

test("an act that leaves outsideCall out does not compile, and one that a read confirms may answer as it is", async () => {
    type Bare = () => Promise<string>
    const compiles: Bare extends EffectCall<string>["act"] ? true : false = false
    assert.equal(compiles, false)
    const { effects, database } = world()
    assert.equal(await effects.once(KEY, { name: "smtp", settle: "confirm" }, { act: () => Promise.resolve("sent"), confirm: () => Promise.resolve(null) }), "sent")
    assert.equal(database.argsOf("job_effect_keep")[0]?.[2], '"sent"')
})

test("an act whose result cannot be written is no act that was not made: a person hears of it at once, any other is settled by the next start", async () => {
    const away = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED", syscall: "connect" })
    for (const settle of ["person", "repeatable", "confirm"] as const) {
        const database = new RecordingDatabase({ job_effect_open: () => [{ state: "new", result: null, sealed: null, round: 0, said: false }], job_effect_keep: () => { throw away } })
        const effects = new EffectsService({ manager: database.manager, schema: "app_jobs" }, new RecordingHost())
        const cause: unknown = await effects.once(KEY, effect(settle), { act: () => outsideCall(() => Promise.resolve("paid")), confirm: () => Promise.resolve(null) }).then(() => undefined, (error: unknown) => error)
        assert.equal(isActLostError(cause), settle === "person")
        assert.equal(cause instanceof Error && settle === "person" ? cause.cause : cause, away)
        assert.deepEqual(database.argsOf("job_effect_undo"), [])
    }
})

test("a secret result is kept sealed under its key, and opened for the same key only", async () => {
    const sealing = randomBytes(32).toString("base64")
    const { database, effects, act } = world(undefined, sealing)
    await effects.once(KEY, effect("repeatable"), { act, secret: true })
    const [, , plain, sealed] = database.argsOf("job_effect_keep")[0] ?? []
    assert.equal(plain, "null")
    assert.ok(typeof sealed === "string" && !Buffer.from(sealed, "base64").toString("latin1").includes("id"))
    const later = world({ state: "settled", result: null, sealed, round: 0, said: false }, sealing)
    assert.deepEqual(await later.effects.once(KEY, effect("repeatable"), { act: later.act, secret: true }), { id: 7 })
    const other = world({ state: "settled", result: null, sealed, round: 0, said: false }, randomBytes(32).toString("base64"))
    await assert.rejects(other.effects.once(KEY, effect("repeatable"), { act: other.act, secret: true }))
})

test("what is wrong with a call is told before anything is written", async () => {
    const { effects, act, calls } = world()
    await assert.rejects(effects.once("nokey", effect("repeatable"), { act }), refusedWith(JOBS_ERROR_CODES.EffectKeyInvalid))
    await assert.rejects(effects.once(KEY, effect("confirm"), { act }), refusedWith(JOBS_ERROR_CODES.EffectConfirmMissing))
    await assert.rejects(effects.once(KEY, effect("repeatable"), { act, secret: true }), refusedWith(JOBS_ERROR_CODES.EffectSealingKey))
    assert.deepEqual(calls(), [])
})

test("the other side is given a key of the round, and the first round has that of the act", async () => {
    const keys: string[] = []
    for (const round of [0, 2]) {
        const { effects, database } = world({ state: "new", result: null, sealed: null, round, said: false })
        await effects.once(KEY, effect("person"), { act: (key) => { keys.push(key); return outsideCall(() => Promise.resolve("sent")) } })
        assert.equal(database.argsOf("job_effect_keep")[0]?.[1], round)
    }
    assert.deepEqual(keys, [KEY, `${KEY}::2`])
    assert.equal(isEffectKey(`${KEY}::2`), false, "no act has such a key itself")
})

test("an act a person says was made is not made, and answers what its call gives for the lost answer, or null", async () => {
    const said = { state: "settled", result: null, sealed: null, round: 0, said: true }
    const { effects, act, acted } = world(said)
    assert.deepEqual(await effects.once(KEY, effect("person"), { act, made: () => ({ id: 0 }) }), { id: 0 })
    assert.equal(await effects.once(KEY, effect("person"), { act }), null)
    assert.deepEqual(acted, [])
})

test("an act is announced under the token its processor works with, and one of a worker that lost the job is not made", async () => {
    const outdated = world({ state: "outdated", result: null, sealed: null, round: null, said: false })
    const once = () => outdated.effects.once(KEY, effect("person"), { act: outdated.act })
    await assert.rejects(underClaim({ jobId: "job", token: 7 }, once), refusedWith(JOBS_ERROR_CODES.FencedOut))
    await assert.rejects(underClaim({ jobId: "another", token: 7 }, once), refusedWith(JOBS_ERROR_CODES.FencedOut))
    await assert.rejects(once(), refusedWith(JOBS_ERROR_CODES.FencedOut))
    assert.deepEqual(outdated.database.argsOf("job_effect_open").map((args) => args[3]), [7, null, null])
    assert.deepEqual(outdated.acted, [])
})

test("an answer that comes after a person's word is not kept, and the worker stops", async () => {
    for (const settle of ["person", "repeatable"] as const) {
        const host = new RecordingHost()
        const database = new RecordingDatabase({ job_effect_open: () => [{ state: "new", result: null, sealed: null, round: 0, said: false }] })
        const effects = new EffectsService({ manager: database.manager, schema: "app_jobs" }, host)
        await assert.rejects(effects.once(KEY, effect(settle), { act: () => outsideCall(() => Promise.resolve("sent")) }), refusedWith(JOBS_ERROR_CODES.FencedOut))
        assert.deepEqual(host.lines.map(({ event }) => event), [JOBS_LOG_EVENTS.ActAnsweredLate])
    }
})

test("an act counts as begun by its start from before its intent, until it is known that this start did not make it", async () => {
    const begunAfter = async (begin: object | undefined, settle: JobEffectDeclaration["settle"], request: () => Promise<number>, confirm?: () => Promise<number | null>): Promise<string | undefined> => {
        const acts = new BegunActs()
        const { effects } = world(begin)
        await underClaim({ jobId: "job", token: 7, acts }, () => effects.once(KEY, effect(settle), { act: () => outsideCall(() => { assert.equal(acts.first, KEY); return request() }), ...(confirm === undefined ? {} : { confirm }) })).catch(() => undefined)
        return acts.first
    }
    const lost = { state: "unknown", result: null, sealed: null, round: 0, said: false }
    const made = (): Promise<number> => Promise.resolve(7)
    const refused = (): Promise<never> => Promise.reject(notMade(new Error("no room")))
    assert.equal(await begunAfter(undefined, "repeatable", made), KEY)
    assert.equal(await begunAfter(undefined, "person", () => Promise.reject(new Error("timeout"))), KEY)
    for (const settle of ["repeatable", "person", "confirm"] as const) assert.equal(await begunAfter(undefined, settle, refused, () => Promise.resolve(null)), undefined, settle)
    assert.equal(await begunAfter({ ...lost, state: "settled", result: 1 }, "person", made), undefined, "it was made before")
    assert.equal(await begunAfter({ ...lost, state: "settled", said: true }, "person", made), undefined, "a person said so")
    assert.equal(await begunAfter(lost, "confirm", made, () => Promise.resolve(1)), undefined, "a read found it")
    assert.equal(await begunAfter(lost, "person", made), KEY, "nobody knows, and the job must not wait over it")
    const acts = new BegunActs()
    acts.begin(KEY)
    acts.begin(KEY)()
    assert.equal(acts.first, KEY, "a second call of the same act takes nothing back")
})

test("a result can be written in the transaction of the caller", async () => {
    const { host, database, effects } = world()
    await effects.settleIn(database.manager, KEY, undefined)
    assert.deepEqual(database.argsOf("job_effect_keep"), [[KEY, null, "null", null, host.at, null]])
    await assert.rejects(effects.settleIn(database.manager, "nokey", 1), refusedWith(JOBS_ERROR_CODES.EffectKeyInvalid))
})

test("both writes hold the claim and a refused inline acknowledgement aborts the caller", async () => {
    const { effects, database, act } = world()
    await underClaim({ jobId: "job", token: 9 }, async () => {
        await effects.once(KEY, effect("repeatable"), { act })
        await effects.settleIn(database.manager, KEY, { id: 7 })
        await assert.rejects(effects.settleIn(new RecordingDatabase({ job_effect_keep: () => [] }).manager, KEY, false), refusedWith(JOBS_ERROR_CODES.FencedOut))
    })
    assert.deepEqual(database.argsOf("job_effect_keep").map((args) => [args[1], args[5]]), [[0, 9], [null, 9]])
})
