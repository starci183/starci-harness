import assert from "node:assert/strict"
import { test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { EntityManager } from "typeorm"
import { RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { JobClaimService } from "./jobs.claims.ts"

const refusedWith = (code: string) => (cause: unknown): boolean => cause instanceof JobsError && cause.code === code

const A = { jobId: "a", expectedFencingToken: 3 }
const B = { jobId: "b", expectedFencingToken: 3 }

/** A database that holds job rows as Postgres does, with a lock timeout of 50 ms, and names its savepoints as TypeORM does: by the depth of the connection at that moment. */
class HoldingDatabase {
    /** What the committed transactions wrote. */
    readonly written: string[] = []
    /** The connections that went back to the pool with their transaction open. */
    leaked = 0
    readonly #holders = new Map<string, object>()
    readonly manager = { query: (sql: string, args: readonly unknown[]) => this.#ask({}, [], sql, args), transaction: <T>(work: (tx: EntityManager) => Promise<T>) => this.#connect(work) } as unknown as EntityManager

    async #connect<T>(work: (tx: EntityManager) => Promise<T>): Promise<T> {
        const connection = {}
        const lines: string[] = []
        const savepoints = new Map<number, number>()
        let depth = 0
        let aborted = false
        const ends = (commits: boolean): void => {
            depth -= 1
            if (depth > 0) {
                if (!savepoints.has(depth)) throw new Error("no such savepoint")
                if (!commits) {
                    lines.length = savepoints.get(depth) ?? 0
                    aborted = false
                }
                for (const at of [...savepoints.keys()]) if (at >= depth) savepoints.delete(at)
                return
            }
            if (commits) this.written.push(...lines)
            for (const [row, holder] of this.#holders) if (holder === connection) this.#holders.delete(row)
        }
        const ask = async (sql: string, args: readonly unknown[]): Promise<unknown[]> => {
            if (sql === "fails") aborted = true
            if (aborted) throw new Error("the transaction is aborted")
            // without a transaction a statement commits by itself
            return this.#ask(connection, depth > 0 ? lines : this.written, sql, args)
        }
        const transaction = async <R>(inner: (tx: EntityManager) => Promise<R>): Promise<R> => {
            if (aborted) {
                // the savepoint fails, and TypeORM, which has not counted it yet, sends the ROLLBACK of the outer transaction
                aborted = false
                ends(false)
                throw new Error("the transaction is aborted")
            }
            if (depth > 0) savepoints.set(depth, lines.length)
            depth += 1
            try {
                const answer = await inner(tx)
                ends(true)
                return answer
            } catch (cause) {
                ends(false)
                throw cause
            }
        }
        const tx = { query: ask, transaction } as unknown as EntityManager
        try {
            return await transaction(work)
        } finally {
            if (depth > 0) this.leaked += 1
        }
    }

    async #ask(connection: object, lines: string[], sql: string, args: readonly unknown[]): Promise<unknown[]> {
        await sleep(1)
        const name = /"\."(\w+)"/u.exec(sql)?.[1]
        if (name === undefined) {
            lines.push(sql)
            return []
        }
        const [row, token] = args as [string, number]
        if (token !== 3) return []
        const deadline = Date.now() + 50
        while ((this.#holders.get(row) ?? connection) !== connection) {
            if (Date.now() > deadline) throw new Error("lock timeout")
            await sleep(1)
        }
        this.#holders.set(row, connection)
        if (name !== "job_fence") lines.push(`${name} ${row}`)
        return [{}]
    }
}

const world = (): { readonly claims: JobClaimService; readonly database: HoldingDatabase } => {
    const database = new HoldingDatabase()
    return { database, claims: new JobClaimService({ manager: database.manager, schema: "app_jobs" }, new RecordingHost(), { id: "w", leaseMs: 1000 }) }
}

test("a block inside one of the same job and token joins it by every door, and what fails and is caught goes back alone", async () => {
    const { claims, database } = world()
    await claims.fencedScope(A, () => claims.fenced(async (tx) => {
        await tx.query("outer")
        await claims.fenced((inner) => inner.query("fenced"))
        await claims.fencedOr(database.manager, async (inner) => { await inner.query("fencedOr"); await claims.withFence(A, (last) => last.query("deeper")) })
        await assert.rejects(claims.fenced(async (inner) => { await inner.query("lost"); throw new Error("inner") }), /inner/u)
        assert.deepEqual(database.written, [], "nothing is committed before the outermost block")
    }))
    assert.deepEqual(database.written, ["outer", "fenced", "fencedOr", "deeper"])
})

test("an error of an inner block nobody catches rolls the outer one back", async () => {
    const { claims, database } = world()
    await assert.rejects(claims.withFence(A, async (tx) => { await tx.query("outer"); await claims.withFence(A, () => Promise.reject(new Error("inner"))) }), /inner/u)
    assert.deepEqual([database.written, database.leaked], [[], 0])
})

test("a block of a job joins its own transaction over that of another job, which commits by itself", async () => {
    const { claims, database } = world()
    await assert.rejects(claims.withFence(A, async () => {
        await claims.withFence(B, async (tx) => {
            await tx.query("of b")
            await claims.withFence(A, (inner) => inner.query("of a"))
            await claims.advance({ ...A, step: "two" })
        })
        throw new Error("outer")
    }), /outer/u)
    assert.deepEqual(database.written, ["of b"])
})

test("a block under another token of the job does not join, and is refused at once", async () => {
    const { claims, database } = world()
    const stale = { ...A, expectedFencingToken: 2 }
    await claims.withFence(A, async (tx) => {
        await tx.query("outer")
        await assert.rejects(claims.withFence(stale, (inner) => inner.query("stale")), refusedWith(JOBS_ERROR_CODES.FencedOut))
        await assert.rejects(claims.advance({ ...stale, step: "two" }), refusedWith(JOBS_ERROR_CODES.FencedOut))
    })
    assert.deepEqual(database.written, ["outer"])
})

test("a block that starts after the outer one is over has a transaction of its own, also when the outer one failed", async () => {
    for (const fails of [false, true]) {
        const { claims, database } = world()
        const late: { done?: Promise<unknown> } = {}
        await claims.withFence(A, async (tx) => {
            await tx.query("outer")
            late.done = sleep(20).then(() => claims.withFence(A, (inner) => inner.query("late")))
            if (fails) throw new Error("outer")
        }).catch(() => undefined)
        await late.done
        assert.deepEqual(database.written, fails ? ["late"] : ["outer", "late"])
    }
})

test("blocks beside each other in one block are refused: the failure of one would undo what the other wrote", async () => {
    const { claims, database } = world()
    await claims.withFence(A, async () => {
        const [first, second, step] = await Promise.allSettled([
            claims.withFence(A, async (tx) => { await tx.query("first"); await sleep(5) }),
            claims.withFence(A, async (tx) => { await tx.query("second"); await sleep(10); throw new Error("second") }),
            claims.advance({ ...A, step: "two" }),
        ])
        assert.equal(first.status, "fulfilled")
        for (const beside of [second, step]) assert.ok(beside.status === "rejected" && refusedWith(JOBS_ERROR_CODES.FenceParallel)(beside.reason))
        await claims.withFence(A, (tx) => tx.query("after"))
    })
    assert.deepEqual([database.written, database.leaked], [["first", "after"], 0])
})

test("a block the outer work did not wait for is waited for, and the whole is refused; the outer work's own error stays", async () => {
    for (const fails of [false, true]) {
        const { claims, database } = world()
        const work = claims.withFence(A, async (tx) => {
            await tx.query("outer")
            void claims.withFence(A, async (inner) => { await sleep(10); await inner.query("left") })
            if (fails) throw new Error("outer")
        })
        await assert.rejects(work, fails ? /outer/u : refusedWith(JOBS_ERROR_CODES.FenceParallel))
        assert.deepEqual([database.written, database.leaked], [[], 0])
        await claims.withFence(A, (tx) => tx.query("next"))
        assert.deepEqual(database.written, ["next"])
    }
})

test("the end of a job inside another block of it is one commit with that block", async () => {
    const { claims, database } = world()
    const end = (fails: boolean): Promise<void> => claims.fencedScope(A, () => claims.fenced(async (tx) => {
        await claims.finishScoped((inner) => inner.query("next job"))
        await tx.query("outer")
        if (fails) throw new Error("outer")
    }))
    await assert.rejects(end(true), /outer/u)
    assert.deepEqual(database.written, [])
    await end(false)
    assert.deepEqual(database.written, ["next job", "job_complete a", "outer"])
})

test("a block opened after a failed statement does not end the outer transaction: nothing is written outside of one", async () => {
    const { claims, database } = world()
    await assert.rejects(claims.withFence(A, async (tx) => {
        await tx.query("outer")
        await tx.query("fails").catch(() => undefined)
        await claims.withFence(A, (inner) => inner.query("inner")).catch(() => undefined)
        await tx.query("after")
    }), /aborted/u)
    assert.deepEqual([database.written, database.leaked], [[], 0])
})
