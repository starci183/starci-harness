import { CATALOG } from "../metrics/catalog.ts"
import { currentScope } from "../scope.ts"
import type { SeamParts } from "./http-server.ts"

type AnyFunction = (...args: unknown[]) => unknown

/** The part of a node-postgres pool that is read and wrapped. */
export interface MeteredPool {
    connect: AnyFunction
    readonly totalCount: number
    readonly idleCount: number
    readonly waitingCount: number
}

interface MeteredClient {
    query: AnyFunction
}

/** A connection as TypeORM holds it. */
interface Connection {
    readonly name: string
    readonly pools: readonly MeteredPool[]
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null
const isFunction = (value: unknown): value is AnyFunction => typeof value === "function"
const isPromise = (value: unknown): value is Promise<unknown> => isObject(value) && isFunction(Reflect.get(value, "then"))
const isClient = (value: unknown): value is MeteredClient => isObject(value) && isFunction(Reflect.get(value, "query"))

const isPool = (value: unknown): value is MeteredPool =>
    isObject(value) && isFunction(Reflect.get(value, "connect")) && ["totalCount", "idleCount", "waitingCount"].every((key) => typeof Reflect.get(value, key) === "number")

/** The Postgres pools of a TypeORM DataSource, told by its shape: the package does not need TypeORM. */
export const connectionOf = (value: unknown): Connection | undefined => {
    if (!isObject(value) || !isFunction(Reflect.get(value, "createQueryRunner"))) return undefined
    const driver: unknown = Reflect.get(value, "driver")
    if (!isObject(driver)) return undefined
    const slaves: unknown = Reflect.get(driver, "slaves")
    const pools = [Reflect.get(driver, "master"), ...(Array.isArray(slaves) ? slaves as unknown[] : [])].filter(isPool)
    if (pools.length === 0) return undefined
    const options: unknown = Reflect.get(value, "options")
    const name: unknown = isObject(options) ? Reflect.get(options, "name") : undefined
    return { name: typeof name === "string" ? name : "default", pools }
}

const sqlOf = (first: unknown): string => {
    if (typeof first === "string") return first
    const text: unknown = isObject(first) ? Reflect.get(first, "text") : undefined
    return typeof text === "string" ? text : ""
}

/** The kind of a statement: its first keyword. The text itself is not kept anywhere. */
export const operationOf = (sql: string): string => /^[\s(]*([A-Za-z]+)/u.exec(sql)?.[1]?.toLowerCase() ?? ""

/** Pools and clients already wrapped: one client is handed out many times. */
const wrapped = new WeakSet()

const once = (target: object): boolean => {
    if (wrapped.has(target)) return false
    wrapped.add(target)
    return true
}

const meterClient = (client: MeteredClient, db: string, { registry, tracer, log, elapsed }: SeamParts): void => {
    if (!once(client)) return
    const query = client.query.bind(client)
    client.query = (...args) => {
        const started = elapsed()
        const operation = operationOf(sqlOf(args[0]))
        // a statement outside a request or job (a poll of a relay) would be a trace of its own, every second
        const span = currentScope() === undefined ? undefined : tracer.start({ name: `${db} ${operation}`, kind: "client", attributes: { "db.system.name": "postgresql", "db.namespace": db } })
        const settle = (failed: boolean): void => {
            log.guard("database", () => {
                registry.observe(CATALOG.dbDuration.definition.name, { db, operation }, (elapsed() - started) / 1000)
                span?.end(failed)
            })
        }
        const last = args.at(-1)
        if (isFunction(last)) {
            return query(...args.slice(0, -1), (...given: unknown[]) => {
                settle(given[0] !== undefined && given[0] !== null)
                return last(...given)
            })
        }
        const answer = query(...args)
        if (isPromise(answer)) void answer.then(() => { settle(false) }, () => { settle(true) })
        // a cursor or a stream settles by events of its own: it is counted when it is handed back
        else settle(false)
        return answer
    }
}

/** Measures one pool: each client it hands out, and its counts whenever the metrics are asked for. */
export const watchPool = (pool: MeteredPool, db: string, parts: SeamParts): void => {
    if (!once(pool)) return
    const connect = pool.connect.bind(pool)
    pool.connect = (...args) => {
        const [callback] = args
        if (isFunction(callback)) {
            return connect((error: unknown, client: unknown, ...rest: unknown[]) => {
                if (isClient(client)) meterClient(client, db, parts)
                return callback(error, client, ...rest)
            })
        }
        const answer = connect(...args)
        if (!isPromise(answer)) return answer
        return answer.then((client) => {
            if (isClient(client)) meterClient(client, db, parts)
            return client
        })
    }
    const { registry } = parts
    registry.read(CATALOG.dbConnections.definition.name, () => [
        { labels: { db, state: "used" }, value: pool.totalCount - pool.idleCount },
        { labels: { db, state: "idle" }, value: pool.idleCount },
    ])
    registry.read(CATALOG.dbPending.definition.name, () => [{ labels: { db }, value: pool.waitingCount }])
}
