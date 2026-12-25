import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { createServer } from "node:net"
import { setTimeout as sleep } from "node:timers/promises"
import { promisify } from "node:util"
import { connect } from "nats"
import { Pool } from "pg"
import type { PoolClient } from "pg"
import { databaseOwedEvents } from "../src/index.ts"
import type { BusOutboxRow, BusStorePort, OwedEvents } from "../src/index.ts"

const run = promisify(execFile)

const POSTGRES_IMAGE = "postgres:17-alpine"
const NATS_IMAGE = "nats:2.15.3-alpine"
const LABEL = "starci-bus-proof"
const PASSWORD = "proof"
/** The role an app connects as: it holds what the migration grants, and nothing else. */
const APP_ROLE = "bus_app"
const SCHEMA = "bus"
const MIGRATION = new URL("../migrations/0001_owed_events.sql", import.meta.url)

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

/** A free port the container keeps over a stop and a start; one that docker picks changes. */
const freePort = (): Promise<number> => new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
        const address = server.address()
        server.close(() => { resolve(typeof address === "object" && address !== null ? address.port : 0) })
    })
})

const start = (image: string, port: string, flags: readonly string[], command: readonly string[]): Promise<string> =>
    docker("run", "--detach", "--label", `${LABEL}=${String(process.pid)}`, "--publish", port, ...flags, image, ...command)

/** Waits until `ask` answers true; a proof that waits longer than `withinMs` fails with what it waited for. */
export const until = async (what: string, ask: () => Promise<boolean> | boolean, withinMs = 30_000): Promise<void> => {
    const deadline = Date.now() + withinMs
    while (!(await ask())) {
        if (Date.now() > deadline) throw new Error(`waited ${String(withinMs)} ms for: ${what}`)
        await sleep(50)
    }
}

const answers = async (attempt: () => Promise<unknown>): Promise<boolean> => {
    try {
        await attempt()
        return true
    } catch {
        return false
    }
}

const TABLES = `
    create table outbox (id text primary key, seq bigint generated always as identity, body jsonb not null, sent boolean not null default false);
    create table inbox (consumer text not null, dedupe_key text not null, primary key (consumer, dedupe_key));
    create table effects (consumer text not null, event_id text not null);`

/** The outbox and the inbox of an app, in its own database. */
export class ProofStore implements BusStorePort {
    readonly pool: Pool
    readonly owed: OwedEvents
    readonly #app: Pool

    constructor(pool: Pool, app: Pool) {
        this.pool = pool
        this.#app = app
        this.owed = databaseOwedEvents({ call: (name, parameters) => this.#call(name, parameters) })
    }

    /** The consumers that are still owed an event, and whether it was set aside. */
    async owing(eventId: string): Promise<readonly { readonly consumer: string; readonly sends: number; readonly parked: boolean }[]> {
        const { rows } = await this.pool.query<{ consumer: string; sends: number; parked: boolean }>(
            `select consumer, sends, parked_at is not null as parked from ${SCHEMA}.owed_events where event_id = $1 order by consumer`, [eventId])
        return rows
    }

    async #call(name: string, parameters: readonly unknown[]): Promise<readonly unknown[]> {
        const places = parameters.map((_, index) => `$${String(index + 1)}`).join(", ")
        const { rows } = await this.#app.query<Record<string, unknown>>(`select * from ${SCHEMA}.${name}(${places})`, [...parameters])
        return rows
    }

    async writeOutbox(_tx: unknown, row: BusOutboxRow): Promise<void> {
        await this.pool.query("insert into outbox (id, body) values ($1, $2)", [row.id, JSON.stringify(row)])
    }

    async readPending(limit: number): Promise<readonly BusOutboxRow[]> {
        const { rows } = await this.pool.query<{ body: BusOutboxRow }>("select body from outbox where not sent order by seq limit $1", [limit])
        return rows.map(({ body }) => body)
    }

    async markSent(ids: readonly string[]): Promise<void> {
        await this.pool.query("update outbox set sent = true where id = any($1)", [ids])
    }

    async claimInbox(tx: unknown, consumer: string, dedupeKey: string): Promise<boolean> {
        const { rowCount } = await (tx as PoolClient).query("insert into inbox (consumer, dedupe_key) values ($1, $2) on conflict do nothing", [consumer, dedupeKey])
        return rowCount === 1
    }

    async withTransaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> {
        const client = await this.pool.connect()
        try {
            await client.query("begin")
            const result = await work(client)
            await client.query("commit")
            return result
        } catch (cause) {
            await client.query("rollback").catch(() => undefined)
            throw cause
        } finally {
            client.release()
        }
    }

    /** The effect of the work of a consumer, in the transaction that claimed the event. */
    async effect(tx: unknown, consumer: string, eventId: string): Promise<void> {
        await (tx as PoolClient).query("insert into effects (consumer, event_id) values ($1, $2)", [consumer, eventId])
    }

    /** The events a consumer has an effect of, one entry for each. */
    async effects(consumer: string): Promise<readonly string[]> {
        const { rows } = await this.pool.query<{ event_id: string }>("select event_id from effects where consumer = $1 order by event_id", [consumer])
        return rows.map((row) => row.event_id)
    }
}

/** A real Postgres and a real NATS with a file store, for one proof file. */
export interface ProofWorld {
    /** Where a client reaches the NATS; the same over a stop, a start and a loss. */
    readonly server: string
    readonly store: ProofStore
    /** Stops the database, or starts it again. */
    database(state: "stop" | "start"): Promise<void>
    /** The NATS comes back without anything it held. */
    loseTransport(): Promise<void>
    /** Stops both servers and removes their containers. */
    stop(): Promise<void>
}

/** Starts the servers of one proof file. */
export const startWorld = async (): Promise<ProofWorld> => {
    await sweep()
    const [postgresPort, natsPort] = [await freePort(), await freePort()]
    const server = `nats://127.0.0.1:${String(natsPort)}`
    const startNats = async (): Promise<string> => {
        const id = await start(NATS_IMAGE, `127.0.0.1:${String(natsPort)}:4222`, [], ["-js", "-sd", "/data"])
        const probe = await connect({ servers: server, waitOnFirstConnect: true, maxReconnectAttempts: 60, reconnectTimeWait: 500 })
        await probe.close()
        return id
    }
    const postgres = await start(POSTGRES_IMAGE, `127.0.0.1:${String(postgresPort)}:5432`, ["--env", `POSTGRES_PASSWORD=${PASSWORD}`], [])
    let nats = await startNats()
    const pool = new Pool({ host: "127.0.0.1", port: postgresPort, user: "postgres", password: PASSWORD, database: "postgres", max: 5, connectionTimeoutMillis: 2_000 })
    // An idle client that loses its server emits on the pool; the next query reports it to whoever asked.
    pool.on("error", () => undefined)
    const databaseAnswers = (): Promise<void> => until("Postgres answers", () => answers(() => pool.query("select 1")), 60_000)
    await databaseAnswers()
    await pool.query(TABLES)
    await pool.query(`create role ${APP_ROLE} login password '${PASSWORD}'; create schema ${SCHEMA}; grant usage on schema ${SCHEMA} to ${APP_ROLE};`)
    await pool.query((await readFile(MIGRATION, "utf8")).replaceAll("@@schema@@", SCHEMA).replaceAll("@@appRole@@", APP_ROLE))
    const app = new Pool({ host: "127.0.0.1", port: postgresPort, user: APP_ROLE, password: PASSWORD, database: "postgres", max: 5, connectionTimeoutMillis: 2_000 })
    app.on("error", () => undefined)
    return {
        server,
        store: new ProofStore(pool, app),
        database: async (state) => {
            await docker(state, postgres)
            if (state === "start") await databaseAnswers()
        },
        loseTransport: async () => {
            await docker("rm", "--force", "--volumes", nats)
            nats = await startNats()
        },
        stop: async () => {
            await pool.end()
            await app.end()
            await docker("rm", "--force", "--volumes", postgres, nats)
        },
    }
}
