import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { AiRouterError } from "../src/errors.ts"
import { followPool } from "../src/follow.ts"
import { createLiveRouter } from "../src/router.ts"
import type { LiveRouter } from "../src/types.ts"
import { controlledSource, flush, keyed } from "./fixtures/live-helpers.ts"

const empty = (): LiveRouter => createLiveRouter({ providers: [] })
const pool = (id: string): { providers: ReturnType<typeof keyed>[] } => ({ providers: [keyed(id, { k1: "sk-secret-value" })] })
const ids = (router: LiveRouter): string[] => router.catalog().providers.map((entry) => entry.id)

describe("followPool", () => {
    test("subscribes before the first read and applies it", async () => {
        const router = empty()
        const control = controlledSource()
        const follow = followPool(router, control.source)
        assert.equal(control.subscribers(), 1)
        control.reads[0]?.resolve(pool("a"))
        await follow.ready
        assert.deepEqual(ids(router), ["a"])
        follow.stop()
        assert.equal(control.subscribers(), 0)
    })

    test("reads never overlap, and changes during a read lead to exactly one more: the last state wins", async () => {
        const router = empty()
        const control = controlledSource()
        const follow = followPool(router, control.source)
        control.changed()
        control.changed()
        await flush()
        assert.equal(control.reads.length, 1)
        control.reads[0]?.resolve(pool("a"))
        await follow.ready
        await flush()
        assert.equal(control.reads.length, 2)
        control.changed()
        control.changed()
        control.changed()
        control.reads[1]?.resolve(pool("b"))
        await flush()
        assert.equal(control.reads.length, 3)
        control.reads[2]?.resolve(pool("c"))
        await flush()
        assert.equal(control.reads.length, 3)
        assert.deepEqual(ids(router), ["c"])
    })

    test("without onError a first read that fails or is invalid rejects ready with that error and unsubscribes", async () => {
        const failing = controlledSource()
        const follow = followPool(empty(), failing.source)
        const cause = new Error("the store is away")
        failing.reads[0]?.reject(cause)
        await assert.rejects(follow.ready, (error) => error === cause)
        assert.equal(failing.subscribers(), 0)
        const invalid = controlledSource()
        const other = followPool(empty(), invalid.source)
        invalid.reads[0]?.resolve({ providers: [keyed("a/b", { k1: "s1" })] })
        await assert.rejects(other.ready, /without "\/"/)
        assert.equal(invalid.subscribers(), 0)
    })

    test("with onError a first read that fails or is invalid goes there, and the next signal reads again", async () => {
        type Read = ReturnType<typeof controlledSource>["reads"][number]
        const failures = [
            (read: Read): void => {
                read.reject(new Error("away"))
            },
            (read: Read): void => {
                read.resolve({ providers: [keyed("a/x", { k1: "s1" })] })
            },
        ]
        for (const fail of failures) {
            const router = empty()
            const control = controlledSource()
            const errors: unknown[] = []
            const follow = followPool(router, control.source, (error) => errors.push(error))
            const [read] = control.reads
            assert.ok(read)
            fail(read)
            await follow.ready
            assert.equal(errors.length, 1)
            assert.deepEqual(ids(router), [])
            control.changed()
            control.reads[1]?.resolve(pool("b"))
            await flush()
            assert.deepEqual(ids(router), ["b"])
            follow.stop()
        }
    })

    test("a later read that fails or is invalid keeps the pool, and the error carries no word of the source", async () => {
        const router = empty()
        const control = controlledSource()
        const errors: unknown[] = []
        const follow = followPool(router, control.source, (error) => errors.push(error))
        control.reads[0]?.resolve(pool("a"))
        await follow.ready
        control.changed()
        control.reads[1]?.reject(new Error("refused sk-secret-value"))
        await flush()
        control.changed()
        control.reads[2]?.resolve({ providers: [keyed("a", { k1: "s1" }), keyed("b/x", { k1: "s1" })] })
        await flush()
        control.changed()
        control.reads[3]?.resolve(undefined as never)
        await flush()
        assert.deepEqual(ids(router), ["a"])
        assert.equal(errors.length, 3)
        for (const error of errors) {
            assert.ok(error instanceof AiRouterError)
            assert.equal(error.errorClass, "config")
            assert.doesNotMatch(`${error.message} ${String(error.stack)} ${String(error.cause)}`, /sk-secret-value/)
        }
    })

    test("no unhandled rejection without onError, or with one that throws or rejects", async () => {
        const unhandled: unknown[] = []
        const note = (reason: unknown): void => {
            unhandled.push(reason)
        }
        process.on("unhandledRejection", note)
        const handlers = [
            undefined,
            (): void => {
                throw new Error("the handler failed")
            },
            (): Promise<void> => Promise.reject(new Error("the async handler failed")),
        ]
        for (const onError of handlers) {
            const router = empty()
            const control = controlledSource()
            const follow = followPool(router, control.source, onError)
            control.reads[0]?.resolve(pool("a"))
            await follow.ready
            control.changed()
            control.reads[1]?.reject(new Error("away"))
            await flush()
            control.changed()
            control.reads[2]?.resolve(pool("b"))
            await flush()
            assert.deepEqual(ids(router), ["b"])
        }
        // A first read that fails while nobody awaits `ready`.
        const control = controlledSource()
        followPool(empty(), control.source)
        control.reads[0]?.reject(new Error("away"))
        await flush()
        await flush()
        process.off("unhandledRejection", note)
        assert.deepEqual(unhandled, [])
    })

    test("a read in flight at stop changes nothing, the first one too", async () => {
        const router = empty()
        const control = controlledSource()
        const follow = followPool(router, control.source)
        control.reads[0]?.resolve(pool("a"))
        await follow.ready
        control.changed()
        follow.stop()
        follow.stop()
        control.reads[1]?.resolve(pool("b"))
        await flush()
        control.changed()
        await flush()
        assert.deepEqual(ids(router), ["a"])
        assert.equal(control.reads.length, 2)

        const early = controlledSource()
        const errors: unknown[] = []
        const stopped = followPool(router, early.source, (error) => errors.push(error))
        stopped.stop()
        early.reads[0]?.reject(new Error("away"))
        await stopped.ready
        assert.deepEqual(errors, [])
    })

    test("a source that answers at once and signals inside subscribe is read once", async () => {
        const router = empty()
        let reads = 0
        const follow = followPool(router, {
            read: () => {
                reads++
                return pool("a")
            },
            subscribe: (changed) => {
                changed()
                return () => undefined
            },
        })
        await follow.ready
        await flush()
        assert.equal(reads, 1)
        assert.deepEqual(ids(router), ["a"])
    })
})
