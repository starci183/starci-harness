import assert from "node:assert/strict"
import { test } from "node:test"
import type { EntityManager, EntitySubscriberInterface } from "typeorm"
import { liveOf, MemoryHub, settled } from "../../test/live-doubles.ts"
import { RecordingHost } from "../../test/queue-doubles.ts"
import { HubFrames, NO_FRAMES } from "./live.frames.ts"

/** A connection whose transactions tell their subscribers what TypeORM tells them. */
class NestedTransactions {
    readonly connection: { subscribers: EntitySubscriberInterface[] } = { subscribers: [] }
    readonly runner = { isTransactionActive: false, transactionDepth: 0, connection: this.connection }
    readonly manager = { connection: this.connection, queryRunner: this.runner } as unknown as EntityManager

    start(): void {
        this.runner.isTransactionActive = true
        this.runner.transactionDepth += 1
        this.#tell("afterTransactionStart")
    }

    commit(): void { this.#end("afterTransactionCommit") }

    rollback(): void { this.#end("afterTransactionRollback") }

    #end(event: "afterTransactionCommit" | "afterTransactionRollback"): void {
        this.runner.transactionDepth -= 1
        this.runner.isTransactionActive = this.runner.transactionDepth > 0
        this.#tell(event)
    }

    #tell(event: "afterTransactionStart" | "afterTransactionCommit" | "afterTransactionRollback"): void {
        for (const subscriber of [...this.connection.subscribers]) void subscriber[event]?.({ queryRunner: this.runner } as never)
    }
}

const world = () => {
    const hub = new MemoryHub()
    const frames = new HubFrames(hub, new RecordingHost())
    const db = new NestedTransactions()
    const write = (jobId: string): void => { frames.changed(db.manager, [{ live: liveOf({ jobId }) }]) }
    const sent = async (): Promise<readonly string[]> => {
        await settled()
        return hub.published.map(({ frame }) => frame.jobId)
    }
    return { hub, frames, db, write, sent }
}

test("outside a transaction a change goes out at once; what nobody follows never", async () => {
    const { frames, db, write, sent } = world()
    write("a")
    frames.changed(db.manager, [{ live: null }, {}])
    frames.changed({ query: () => Promise.resolve([]) } as unknown as EntityManager, [{ live: liveOf({ jobId: "b" }) }])
    assert.deepEqual(await sent(), ["a", "b"])
    assert.equal(db.connection.subscribers.length, 0)
    NO_FRAMES.changed(db.manager, [{ live: liveOf() }])
})

test("inside a transaction it goes out with the commit, and never after a rollback", async () => {
    const { db, write, sent } = world()
    db.start()
    write("lost")
    db.rollback()
    db.start()
    write("a")
    write("b")
    assert.deepEqual(await sent(), [])
    db.commit()
    assert.deepEqual(await sent(), ["a", "b"])
})

test("a savepoint that is rolled back takes its own changes with it and no others", async () => {
    const { db, write, sent } = world()
    db.start()
    db.start()
    write("inner, kept: the first frame of the transaction is that of a savepoint")
    db.commit()
    db.start()
    write("inner, lost")
    db.start()
    write("innermost, released into the one that is lost")
    db.commit()
    db.rollback()
    write("outer")
    db.start()
    db.rollback()
    db.commit()
    assert.deepEqual(await sent(), ["inner, kept: the first frame of the transaction is that of a savepoint", "outer"])
})

test("a transaction whose connection broke leaves nothing for the next one on it", async () => {
    const { db, write, sent } = world()
    db.start()
    write("of the broken one")
    // its rollback failed, and TypeORM told nobody
    db.runner.transactionDepth = 0
    db.start()
    write("a")
    db.commit()
    assert.deepEqual(await sent(), ["a"])
})

test("a stop sends what is left and watches the connection no more", async () => {
    const { frames, db, write, sent } = world()
    db.start()
    write("a")
    db.commit()
    assert.equal(db.connection.subscribers.length, 1)
    await frames.onApplicationShutdown()
    assert.deepEqual(await sent(), ["a"])
    assert.equal(db.connection.subscribers.length, 0)
})
