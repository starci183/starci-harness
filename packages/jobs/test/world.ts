import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { promisify } from "node:util"
import { Redis } from "ioredis"
import { DataSource } from "typeorm"
import type { EntityManager } from "typeorm"
import { JOBS_MIGRATIONS } from "../src/schema-version.ts"

const run = promisify(execFile)

const POSTGRES_IMAGE = "postgres:17-alpine"
const REDIS_IMAGE = "redis:7-alpine"
const LABEL = "starci-jobs-proof"
/** The role an app connects as. */
export const APP_ROLE = "jobs_app"
const PASSWORD = "proof"

const docker = async (...args: readonly string[]): Promise<string> => (await run("docker", [...args])).stdout.trim()

const isRunning = (pid: number): boolean => {
    try {
        process.kill(pid, 0)
        return true
    } catch {
        return false
    }
}

/** Removes the containers of proofs whose process is gone: a killed run cannot remove its own. */
const sweep = async (): Promise<void> => {
    const lines = (await docker("ps", "--all", "--filter", `label=${LABEL}`, "--format", `{{.ID}} {{.Label "${LABEL}"}}`)).split("\n").filter((line) => line !== "")
    for (const line of lines) {
        const [id = "", pid = ""] = line.split(" ")
        if (!isRunning(Number(pid))) await docker("rm", "--force", "--volumes", id)
    }
}

const start = async (image: string, port: number, flags: readonly string[], command: readonly string[]): Promise<{ readonly id: string; readonly port: number }> => {
    const id = await docker("run", "--detach", "--label", `${LABEL}=${String(process.pid)}`, "--publish", `127.0.0.1::${String(port)}`, ...flags, image, ...command)
    const published = await docker("port", id, String(port))
    return { id, port: Number(published.split("\n")[0]?.split(":").at(-1)) }
}

/** Waits until `ask` answers true; a proof that waits longer than `withinMs` fails with what it waited for. */
export const until = async (what: string, ask: () => Promise<boolean> | boolean, withinMs = 30_000): Promise<void> => {
    const deadline = Date.now() + withinMs
    while (!(await ask())) {
        if (Date.now() > deadline) throw new Error(`waited ${String(withinMs)} ms for: ${what}`)
        await sleep(50)
    }
}

/** One database of the proof, with the schema of the package in it and a connection as the role of the app. */
export interface ProofStore {
    /** The entity manager of the app's connection. */
    readonly manager: EntityManager
    /** The schema. */
    readonly schema: string
    /** The name of the database. */
    readonly database: string
    /** Runs a statement as the owner of the database: what only a migration or an operator does. */
    admin<Row>(sql: string, parameters?: unknown[]): Promise<Row[]>
    /** Closes the connections of the store. */
    close(): Promise<void>
}

/** The Redis of the proof. */
export interface ProofRedis {
    readonly host: string
    readonly port: number
    /** A client of the proof itself. */
    readonly client: Redis
}

/** A real Postgres and a real Redis for one proof file. */
export interface ProofWorld {
    readonly redis: ProofRedis
    /** Makes a database with the schema and, unless `migrated` is false, the migrations of the package. */
    store(options?: { readonly schema?: string; readonly migrated?: boolean }): Promise<ProofStore>
    /** The Redis loses everything it held. */
    loseBroker(): Promise<void>
    /** Stops both servers and removes their containers. */
    stop(): Promise<void>
}

/** One migration of the package as an app copies it: with its schema and its role. */
export const migrationFor = async (file: string, schema: string, appRole: string): Promise<string> =>
    (await readFile(join(import.meta.dirname, "..", "migrations", file), "utf8")).replaceAll("@@schema@@", schema).replaceAll("@@appRole@@", appRole)

/** All of them, in their order. */
export const migrationsFor = async (schema: string, appRole: string): Promise<string> =>
    (await Promise.all(JOBS_MIGRATIONS.map((file) => migrationFor(file, schema, appRole)))).join("\n")

const connect = async (port: number, username: string, database: string): Promise<DataSource> => {
    const source = new DataSource({ type: "postgres", host: "127.0.0.1", port, username, password: PASSWORD, database, entities: [] })
    await source.initialize()
    return source
}

const answers = async (attempt: () => Promise<unknown>): Promise<boolean> => {
    try {
        await attempt()
        return true
    } catch {
        return false
    }
}

/** A Redis of a proof, and how it goes. */
export interface ProofBroker extends ProofRedis {
    /** Stops it and removes its container. */
    stop(): Promise<void>
}

/** Starts the Redis alone, for a proof that needs no database. */
export const startRedis = async (): Promise<ProofBroker> => {
    await sweep()
    const redis = await start(REDIS_IMAGE, 6379, [], ["redis-server", "--save", "", "--appendonly", "yes", "--appendfsync", "everysec"])
    const client = new Redis({ host: "127.0.0.1", port: redis.port, maxRetriesPerRequest: null })
    client.on("error", () => undefined)
    await until("Redis answers", () => answers(() => client.ping()))
    return {
        host: "127.0.0.1",
        port: redis.port,
        client,
        stop: async () => {
            client.disconnect()
            await docker("rm", "--force", "--volumes", redis.id)
        },
    }
}

/** Starts the servers of one proof file. */
export const startWorld = async (): Promise<ProofWorld> => {
    const redis = await startRedis()
    const { client } = redis
    const postgres = await start(POSTGRES_IMAGE, 5432, ["--env", `POSTGRES_PASSWORD=${PASSWORD}`], ["-c", "fsync=off"])
    // The image starts Postgres once to set it up and again to serve: the second start is the one that listens on the port.
    await until("Postgres answers", () => answers(async () => { await (await connect(postgres.port, "postgres", "postgres")).destroy() }), 60_000)
    const root = await connect(postgres.port, "postgres", "postgres")
    for (const role of ["anon", "authenticated"]) await root.query(`create role ${role} nologin`)
    await root.query(`create role ${APP_ROLE} login password '${PASSWORD}'`)
    const stores: ProofStore[] = []
    return {
        redis: { host: "127.0.0.1", port: redis.port, client },
        store: async ({ schema = "app_jobs", migrated = true } = {}) => {
            const database = `proof_${randomBytes(6).toString("hex")}`
            await root.query(`create database ${database}`)
            const owner = await connect(postgres.port, "postgres", database)
            await owner.query(`create schema ${schema}; grant usage on schema ${schema} to ${APP_ROLE}`)
            if (migrated) await owner.query(await migrationsFor(schema, APP_ROLE))
            const app = await connect(postgres.port, APP_ROLE, database)
            const store: ProofStore = {
                database,
                manager: app.manager,
                schema,
                admin: (sql, parameters) => owner.query(sql, parameters),
                close: async () => {
                    if (app.isInitialized) await app.destroy()
                    if (owner.isInitialized) await owner.destroy()
                },
            }
            stores.push(store)
            return store
        },
        loseBroker: async () => { await client.flushall() },
        stop: async () => {
            for (const store of stores) await store.close()
            await root.destroy()
            await redis.stop()
            await docker("rm", "--force", "--volumes", postgres.id)
        },
    }
}

/** Holds when each start came no sooner after the one before than its pause, on the clock of the computer: the broker waits on that one, whatever the clock of the app says. */
export const waited = (at: readonly number[], pauses: readonly number[]): void => {
    const gaps = at.slice(1).map((instant, index) => instant - (at[index] ?? 0))
    assert.ok(gaps.length === pauses.length && gaps.every((gap, index) => gap >= (pauses[index] ?? 0) - 5), `${JSON.stringify(gaps)} ms between the starts, not ${JSON.stringify(pauses)}`)
}
