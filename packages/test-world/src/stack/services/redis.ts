import type { RunRedis } from "../contracts"
import { REDIS_ARGS } from "../naming"
import type { ServiceDefinition } from "./definition"

/**
 * Redis: one shared server per image; each namespace leases one DB index (0..15) from the registry. It keeps the append-only file a deployment keeps (`contexts/code/be/queues/redis.yaml`):
 * the queue relay waits for that file before it marks a row sent.
 */
export const redisService: ServiceDefinition<RunRedis> = {
    name: "redis",
    port: 6379,
    newSecrets: () => ({}),
    spec: () => ({ env: {}, command: ["redis-server", ...REDIS_ARGS] }),
    ready: async (target) => {
        const [reply] = await target.net.redis(target.host, target.port, [["PING"]])
        return reply === "PONG"
    },
    provision: async (target, input) => {
        const db = await input.leaseRedisDb()
        await target.net.redis(target.host, target.port, [["SELECT", String(db)], ["FLUSHDB"]])
        return { run: { db } }
    },
    reset: async (target, run) => {
        await target.net.redis(target.host, target.port, [["SELECT", String(run.db)], ["FLUSHDB"]])
    },
    deprovision: async (target, run, input) => {
        await target.net.redis(target.host, target.port, [["SELECT", String(run.db)], ["FLUSHDB"]])
        await input.releaseRedisDb()
    },
}
