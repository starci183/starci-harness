import assert from "node:assert/strict"
import { test } from "node:test"
import { Test } from "@nestjs/testing"
import { hostProvider } from "../host.ts"
import { RecordingDatabase, RecordingFactory } from "../../proof/queue-doubles.ts"
import {
    QUEUE_ERROR_CODES,
    QUEUE_FACTORY,
    QUEUE_OUTBOX,
    QUEUE_REDELIVERY,
    QUEUE_TRANSPORT,
    QUEUE_WORKER_REGISTRY,
    QueueRelay,
    QueueWorkers,
    queueRuntimeProviders,
    queueWriterProviders,
} from "./index.ts"
import { bullmqFactory } from "./bullmq.factory.ts"
import { BullmqTransport } from "./bullmq.transport.ts"
import { QueueOutboxWriter } from "./queue.outbox.ts"

const STORE = { connection: "MANAGER", schema: "app_jobs" }

test("a process that only writes gets the outbox and nothing that opens a connection to Redis", async () => {
    const module = await Test.createTestingModule({ providers: [hostProvider(), ...queueWriterProviders(STORE)] }).compile()
    assert.ok(module.get(QUEUE_OUTBOX) instanceof QueueOutboxWriter)
    assert.throws(() => module.get<unknown>(QUEUE_TRANSPORT))
    assert.equal(QUEUE_ERROR_CODES.JobLost, "QUEUE_JOB_LOST")
})

test("a process that works gets the relay, the workers under both their tokens, and the real broker unless a test replaces it", async () => {
    const providers = [
        hostProvider(),
        { provide: "MANAGER", useValue: new RecordingDatabase().manager },
        ...queueRuntimeProviders({ ...STORE, redisHost: "redis", redisPort: 1, redisDb: 0, prefix: "app", relayIntervalMs: 60_000, relayBatch: 10, concurrency: 1, schedulers: [] }),
    ]
    const module = await Test.createTestingModule({ providers }).overrideProvider(QUEUE_FACTORY).useValue(new RecordingFactory()).compile()
    assert.ok(module.get(QUEUE_TRANSPORT) instanceof BullmqTransport)
    assert.ok(module.get(QueueRelay) instanceof QueueRelay)
    assert.equal(module.get(QUEUE_WORKER_REGISTRY), module.get(QueueWorkers))
    assert.equal(module.get(QUEUE_REDELIVERY), module.get(QueueWorkers))
    await module.init()
    await module.close()
    const real = await Test.createTestingModule({ providers }).compile()
    assert.equal(real.get(QUEUE_FACTORY), bullmqFactory)
})
