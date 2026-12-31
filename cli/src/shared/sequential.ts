/**
 * Runs `step` over `items` one after another, each only after the previous one finished, and returns the answers in order.
 * For work that must not overlap (git commands in one repository, probes that share a port, ledger writes that follow each
 * other); a step that throws ends the run and the later items are not started.
 */
export const inOrder = async <T, R>(items: readonly T[], step: (item: T, index: number) => Promise<R>): Promise<R[]> => {
    const answers: R[] = []
    await items.reduce<Promise<void>>(async (previous, item, index) => {
        await previous
        answers.push(await step(item, index))
    }, Promise.resolve())
    return answers
}

/** How many questions to a registry are open at once: each is an npm process of about 100 MB that mostly waits for its answer. */
const QUESTIONS = 8

/**
 * Runs `step` over `items`, at most `width` at a time, and returns the answers in the order of the items. For questions that do not touch each other (what npm serves of a
 * package). A step that throws starts no later item; once the started ones ended, the error of the first item that failed is thrown, the one `inOrder` would have thrown.
 */
export const atOnce = async <T, R>(items: readonly T[], step: (item: T, index: number) => Promise<R>, width: number = QUESTIONS): Promise<R[]> => {
    const answers: R[] = []
    const failures = new Map<number, unknown>()
    let next = 0
    const work = async (): Promise<void> => {
        const index = next
        if (index >= items.length || failures.size > 0) return
        next += 1
        try {
            answers[index] = await step(items[index] as T, index)
        } catch (error) {
            failures.set(index, error)
        }
        await work()
    }
    await Promise.all(Array.from({ length: Math.min(width, items.length) }, work))
    if (failures.size > 0) throw failures.get(Math.min(...failures.keys()))
    return answers
}
