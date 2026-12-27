import type { StepTimer } from "../ports.ts"

/** Waits, and answers false at once when it is stopped meanwhile. */
export const waited = (timer: StepTimer, delayMs: number, signal: AbortSignal | null = null): Promise<boolean> => {
    if (signal?.aborted === true) return Promise.resolve(false)
    return new Promise((resolve) => {
        const onStop = (): void => {
            cancel()
            resolve(false)
        }
        const cancel = timer.schedule(() => {
            signal?.removeEventListener("abort", onStop)
            resolve(true)
        }, delayMs)
        signal?.addEventListener("abort", onStop, { once: true })
    })
}
