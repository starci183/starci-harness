import { JOBS_TEST_ERROR_CODES, JobsTestError } from "./testing.errors.ts"
import type { BrokerLoss, TestBroker } from "./testing.contracts.ts"

/** An address read into what a client needs. */
export interface BrokerTarget {
    readonly host: string
    readonly port: number
    readonly db: number
    readonly username?: string
    readonly password?: string
    readonly tls: boolean
}

const DATABASE_PATH = /^(?:\/(\d{1,6})?)?$/u

/** Reads the address of a broker. A query is refused: a client would read a second database number from it. */
export const targetOf = ({ redisUrl, prefix }: TestBroker): BrokerTarget => {
    const url = URL.canParse(redisUrl) ? new URL(redisUrl) : undefined
    const path = url === undefined ? null : DATABASE_PATH.exec(url.pathname)
    if (url === undefined || path === null || (url.protocol !== "redis:" && url.protocol !== "rediss:") || url.hostname === "" || url.search !== "" || prefix.trim() === "") {
        throw new JobsTestError({ code: JOBS_TEST_ERROR_CODES.AddressInvalid })
    }
    return {
        host: url.hostname.replace(/^\[(.*)\]$/u, "$1"),
        port: url.port === "" ? 6379 : Number(url.port),
        db: Number(path[1] ?? 0),
        tls: url.protocol === "rediss:",
        ...(url.username === "" ? {} : { username: decodeURIComponent(url.username) }),
        ...(url.password === "" ? {} : { password: decodeURIComponent(url.password) }),
    }
}

/** The pattern of the keys under a prefix, with every character SCAN would read as a wildcard taken literally. */
export const keysUnder = (prefix: string): string => `${prefix.replace(/[\\*?[\]]/gu, "\\$&")}:*`

const refused = (reason: string): JobsTestError => new JobsTestError({ code: JOBS_TEST_ERROR_CODES.LossRefused, params: { reason } })

/** What a loss deletes: the keys that match, or (without a pattern) the whole database. Throws unless the loss names exactly what the broker says. */
export const lossOf = (broker: TestBroker, loss: BrokerLoss): { readonly target: BrokerTarget; readonly match?: string } => {
    const target = targetOf(broker)
    // a caller without types can give anything, or nothing
    const { prefix, database } = (loss as { readonly prefix?: unknown; readonly database?: unknown } | null | undefined) ?? {}
    if (prefix !== undefined && database !== undefined) throw refused("both a prefix and a database are named")
    if (prefix !== undefined) {
        if (prefix !== broker.prefix) throw refused("the prefix named is not the prefix of the broker")
        return { target, match: keysUnder(broker.prefix) }
    }
    if (database === undefined) throw refused("neither a prefix nor a database is named")
    if (database !== target.db) throw refused("the database named is not the database of the address")
    return { target }
}

/** True for the id of a scheduled tick: the one BullMQ gave it, or the encoded one of a tick that was handed back. */
export const isTickId = (id: string): boolean => id.startsWith("repeat:") || id.startsWith("repeat%3A")

/** The highest score of a delayed delivery due at the moment: BullMQ scores a delivery as its instant times 4096 plus a counter. */
export const scoreUpTo = (upTo: Date): number => upTo.getTime() * 4096 + 4095

/** The deliveries to promote: the ticks among those whose score is past, and those of all delayed ones that the caller calls due. */
export const idsToPromote = (past: readonly string[], delayed: readonly string[], due: ReadonlySet<string>): readonly string[] => [
    ...new Set([...past.filter(isTickId), ...delayed.filter((id) => due.has(id))]),
]
