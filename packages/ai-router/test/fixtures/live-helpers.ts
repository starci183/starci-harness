import type { PoolSource } from "../../src/follow.ts"
import type { FetchLike, LivePool, ModelConfig, ProviderConfig } from "../../src/types.ts"
/** A provider whose key aliases send the given test secrets. */
export function keyed(id: string, secrets: Readonly<Record<string, string>>, models: readonly ModelConfig[] = [{ id: "m1" }], extra: Partial<ProviderConfig> = {}): ProviderConfig {
    return { id, baseUrl: `https://${id}.test/v1`, keys: Object.entries(secrets).map(([alias, secret]) => ({ alias, resolve: () => secret })), models, ...extra }
}

/** One request held until the spec answers it. */
export interface Held {
    readonly url: string
    readonly key: string
    answer(status?: number): void
}

const COMPLETION = { id: "c1", object: "chat.completion", created: 0, model: "m1", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }

/** A `fetch` that answers only when the spec says so, so a pool can be replaced while a request is in flight. */
export function gate(): { fetch: FetchLike; seen: Held[]; next(): Promise<Held> } {
    const seen: Held[] = []
    const waiting: ((held: Held) => void)[] = []
    let taken = 0
    const fetch: FetchLike = (url, init) =>
        new Promise<Response>((resolve) => {
            const headers = init.headers as Record<string, string>
            const held: Held = {
                url,
                key: (headers.authorization ?? "").replace("Bearer ", ""),
                answer: (status = 200) => {
                    const body = status === 200 ? COMPLETION : { error: { message: status === 401 ? "invalid api key" : "slow down" } }
                    resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }))
                },
            }
            seen.push(held)
            waiting.shift()?.(held)
        })
    const next = (): Promise<Held> => {
        const at = taken++
        const held = seen[at]
        return held === undefined ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve(held)
    }
    return { fetch, seen, next }
}

/** Lets every pending microtask run, without a timer. */
export function flush(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve))
}

/** A source whose reads the spec answers one by one. */
export function controlledSource(): {
    source: PoolSource
    reads: { resolve(pool: LivePool): void; reject(error: Error): void }[]
    changed(): void
    subscribers(): number
} {
    const listeners = new Set<() => void>()
    const reads: { resolve(pool: LivePool): void; reject(error: Error): void }[] = []
    return {
        reads,
        changed: () => {
            for (const listener of listeners) listener()
        },
        subscribers: () => listeners.size,
        source: {
            read: () => new Promise<LivePool>((resolve, reject) => reads.push({ resolve, reject })),
            subscribe: (changed) => {
                listeners.add(changed)
                return () => {
                    listeners.delete(changed)
                }
            },
        },
    }
}

