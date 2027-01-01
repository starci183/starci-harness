import { availableParallelism } from "node:os"
import { interruption } from "../interrupt.js"
import { sideBySide } from "./limits.js"

/**
 * How many children one process of the CLI runs side by side: `sideBySide` of the cores, and whoever asked first goes first. It is counted in this process alone:
 * another command of the host knows nothing of it, and a verb that only calls others takes no turn.
 */

/** Waits for a turn and returns what gives it back. An interruption ends the wait without one. */
export type TakeTurn = () => Promise<() => void>

export const turnsOf = (most: number): TakeTurn => {
    let free = most
    const waiting: (() => void)[] = []
    const give = (): void => {
        const next = waiting.shift()
        if (next === undefined) free += 1
        else next()
    }
    return async () => {
        if (free > 0) {
            free -= 1
            return give
        }
        const stop = interruption()
        const went = await new Promise<boolean>((resolve) => {
            const go = (): void => {
                stop?.removeEventListener("abort", leave)
                resolve(true)
            }
            const leave = (): void => {
                waiting.splice(waiting.indexOf(go), 1)
                resolve(false)
            }
            waiting.push(go)
            stop?.addEventListener("abort", leave, { once: true })
        })
        return went ? give : () => undefined
    }
}

/** The turns of this process. */
export const takeTurn = turnsOf(sideBySide(availableParallelism()))
