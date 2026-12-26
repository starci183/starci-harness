import type { DataSource, EntityManager, EntitySubscriberInterface, QueryRunner } from "typeorm"
import type { JobsQueryRunner } from "../database.ts"
import type { JobsHost } from "../host.ts"
import type { JobFrameHub } from "./live.contracts.ts"
import { JobFramePublisher } from "./live.publisher.ts"
import type { AddressedFrame } from "./live.publisher.ts"
import { frameOf } from "./live.topic.ts"
import type { JobLive } from "./live.topic.ts"

/** What a function of the package that changes where a job stands answers beside its own answer. */
export interface LiveRow {
    readonly live?: JobLive | null
}

/** Where every write of the package leaves what it changed. */
export interface JobFrames {
    /** Takes what the statements of `manager` answered; it goes out when what they wrote is committed, and never when it is rolled back. */
    changed(manager: JobsQueryRunner, rows: readonly LiveRow[]): void
}

/** The frames of a process without a hub: none. */
export const NO_FRAMES: JobFrames = { changed: () => undefined }

/** How deep a transaction is nested: 1 for the outer one, one more for each savepoint. TypeORM keeps it for itself and offers no other way to tell a savepoint from a transaction. */
const depthOf = (runner: QueryRunner): number => {
    const depth: unknown = Reflect.get(runner, "transactionDepth")
    return typeof depth === "number" && depth > 0 ? depth : 1
}

/** Holds the frames of open transactions, one layer for each savepoint, as TypeORM says what becomes of them. */
class HeldFrames implements EntitySubscriberInterface {
    readonly #layers = new WeakMap<QueryRunner, AddressedFrame[][]>()
    readonly #send: (frames: readonly AddressedFrame[]) => void

    constructor(send: (frames: readonly AddressedFrame[]) => void) {
        this.#send = send
    }

    hold(runner: QueryRunner, frames: readonly AddressedFrame[]): void {
        const depth = depthOf(runner)
        const layers = this.#layers.get(runner) ?? []
        // the savepoints opened before the first frame of this transaction
        while (layers.length < depth) layers.push([])
        this.#layers.set(runner, layers)
        layers.at(-1)?.push(...frames)
    }

    afterTransactionStart({ queryRunner }: { readonly queryRunner: QueryRunner }): void {
        // a transaction whose connection broke tells nobody that it is over
        if (depthOf(queryRunner) === 1) this.#layers.delete(queryRunner)
        else this.#layers.get(queryRunner)?.push([])
    }

    afterTransactionCommit({ queryRunner }: { readonly queryRunner: QueryRunner }): void {
        const layers = this.#layers.get(queryRunner)
        if (layers === undefined) return
        if (queryRunner.isTransactionActive) {
            const released = layers.pop() ?? []
            if (layers.length === 0) layers.push([])
            layers.at(-1)?.push(...released)
            return
        }
        this.#layers.delete(queryRunner)
        this.#send(layers.flat())
    }

    afterTransactionRollback({ queryRunner }: { readonly queryRunner: QueryRunner }): void {
        if (queryRunner.isTransactionActive) this.#layers.get(queryRunner)?.pop()
        else this.#layers.delete(queryRunner)
    }
}

const isManager = (manager: JobsQueryRunner): manager is EntityManager => "connection" in manager

/** Sends what changed to the hub once it is committed. Nothing here can fail or hold up a write. */
export class HubFrames implements JobFrames {
    readonly #line: JobFramePublisher
    readonly #held: HeldFrames
    readonly #watched = new Set<DataSource>()

    constructor(hub: JobFrameHub, host: Pick<JobsHost, "logger" | "timer">) {
        this.#line = new JobFramePublisher(hub, host)
        this.#held = new HeldFrames((frames) => { this.#line.offer(frames) })
    }

    changed(manager: JobsQueryRunner, rows: readonly LiveRow[]): void {
        const frames = rows.flatMap(({ live }) => (live === undefined || live === null ? [] : [{ topic: { principalId: live.principalId, root: live.root }, frame: frameOf(live) }]))
        if (frames.length === 0) return
        const runner = isManager(manager) ? manager.queryRunner : undefined
        if (runner?.isTransactionActive !== true) {
            this.#line.offer(frames)
            return
        }
        this.#watch(runner.connection)
        this.#held.hold(runner, frames)
    }

    /** The end of the module, which Nest waits for: the last states of a process that stops go out. */
    async onApplicationShutdown(): Promise<void> {
        await this.#line.stop()
        for (const { subscribers } of this.#watched) {
            const at = subscribers.indexOf(this.#held)
            if (at >= 0) subscribers.splice(at, 1)
        }
    }

    /** The connection a transaction runs on tells of its end; TypeORM makes the list anew when it connects. */
    #watch(connection: DataSource): void {
        this.#watched.add(connection)
        if (!connection.subscribers.includes(this.#held)) connection.subscribers.push(this.#held)
    }
}
