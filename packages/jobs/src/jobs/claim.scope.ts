import { AsyncLocalStorage } from "node:async_hooks"

/** The outside acts one start of a job has begun. An act counts from before its intent is written until it is known that this start did not make it. */
export class BegunActs {
    readonly #keys = new Set<string>()

    /** Counts the act; the answer takes it back, and changes nothing when an earlier call of this start had begun the same one. */
    begin(key: string): () => void {
        if (this.#keys.has(key)) return () => undefined
        this.#keys.add(key)
        return () => { this.#keys.delete(key) }
    }

    /** The first act that was begun, or undefined. */
    get first(): string | undefined {
        return this.#keys.values().next().value
    }
}

/** The claim a processor works under. */
interface Claim {
    readonly jobId: string
    readonly token: number
    /** Where the acts of this start are counted; absent: nobody asks. */
    readonly acts?: BegunActs
}

const scope = new AsyncLocalStorage<Claim>()

/** Runs the work of a processor as done under its claim, so that an act it makes, however deep, is announced under the token it holds. */
export const underClaim = <T>(claim: Claim, work: () => Promise<T>): Promise<T> => scope.run(claim, work)

/** The token this call works under for the job; null outside of its processor. */
export const tokenFor = (jobId: string): number | null => {
    const claim = scope.getStore()
    return claim?.jobId === jobId ? claim.token : null
}

/** Counts an outside act of the start this call works in, whatever job its key names; the answer takes it back. */
export const beginAct = (key: string): (() => void) => scope.getStore()?.acts?.begin(key) ?? ((): void => undefined)
