import { AsyncLocalStorage } from "node:async_hooks"

/** The claim a processor works under. */
interface Claim {
    readonly jobId: string
    readonly token: number
}

const scope = new AsyncLocalStorage<Claim>()

/** Runs the work of a processor as done under its claim, so that an act it makes, however deep, is announced under the token it holds. */
export const underClaim = <T>(claim: Claim, work: () => Promise<T>): Promise<T> => scope.run(claim, work)

/** The token this call works under for the job; null outside of its processor. */
export const tokenFor = (jobId: string): number | null => {
    const claim = scope.getStore()
    return claim?.jobId === jobId ? claim.token : null
}
