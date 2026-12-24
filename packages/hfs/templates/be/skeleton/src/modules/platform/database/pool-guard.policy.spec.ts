import { Test } from "@nestjs/testing"
import { guardPool } from "./pool-guard.policy"

const POOL_GUARD_POLICY: unique symbol = Symbol("database.pool-guard")

/** The policy under test, resolved through a testing module as the unit spec standard asks. */
interface PoolGuardPolicy {
    readonly guardPool: typeof guardPool
}

const policy = async (): Promise<PoolGuardPolicy> => {
    const moduleRef = await Test.createTestingModule({
        providers: [{ provide: POOL_GUARD_POLICY, useFactory: (): PoolGuardPolicy => ({ guardPool }) }],
    }).compile()
    return moduleRef.get<PoolGuardPolicy>(POOL_GUARD_POLICY)
}

/** A pool whose callback-form `connect` answers with the given error and client. */
const callbackPool = (error: unknown, client: unknown) => ({
    connect: (...args: Array<unknown>): unknown => {
        const [callback] = args
        return typeof callback === "function"
            ? Reflect.apply(callback, undefined, [error, client, "release"])
            : undefined
    },
})

/** A pool whose promise-form `connect` answers with the given outcome. */
const promisePool = (outcome: () => Promise<unknown>) => ({ connect: (..._args: Array<unknown>): unknown => outcome() })

const failureClassOf = (error: unknown): unknown =>
    error instanceof Error ? Reflect.get(error, "failureClass") : undefined

describe("guardPool", () => {
    let subject: PoolGuardPolicy

    beforeEach(async () => {
        subject = await policy()
    })

    it("leaves a value that is no pool alone", () => {
        const notPool = { connect: "nope" }

        subject.guardPool(notPool)
        subject.guardPool(null)

        expect(notPool.connect).toBe("nope")
    })

    it("marks the error of the callback form as transient and passes the client through", () => {
        const failure = new Error("connection terminated")
        const pool = callbackPool(failure, "client-1")
        subject.guardPool(pool)
        const seen: Array<Array<unknown>> = []

        const returned = pool.connect((...answer: Array<unknown>) => {
            seen.push(answer)
            return "handled"
        })

        expect(returned).toBe("handled")
        expect(seen).toEqual([[failure, "client-1", "release"]])
        expect(failureClassOf(failure)).toBe("transient")
    })

    it("hands on an answer without an error untouched, and keeps the class an error already says", () => {
        const classified = new Error("bad sql")
        Object.defineProperty(classified, "failureClass", { value: "code" })
        const errors: Array<unknown> = []

        for (const error of [null, undefined, classified, "no error object"]) {
            const pool = callbackPool(error, "client-2")
            subject.guardPool(pool)
            pool.connect((answered: unknown) => errors.push(answered))
        }

        expect(errors).toEqual([null, undefined, classified, "no error object"])
        expect(failureClassOf(classified)).toBe("code")
    })

    it("marks what the promise form rejects with as transient and rejects with that same error", async () => {
        const failure = new Error("timeout exceeded when trying to connect")
        const outcome: jest.MockedFunction<() => Promise<unknown>> = jest.fn()
        outcome.mockRejectedValue(failure)
        const pool = promisePool(outcome)
        subject.guardPool(pool)

        await expect(pool.connect()).rejects.toBe(failure)
        expect(failureClassOf(failure)).toBe("transient")
    })

    it("resolves the promise form with the client the pool gave", async () => {
        const pool = promisePool(() => Promise.resolve("client-3"))
        subject.guardPool(pool)

        await expect(pool.connect()).resolves.toBe("client-3")
    })
})
