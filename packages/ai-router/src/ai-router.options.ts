import type { PoolSource } from "./follow.ts"
import type { LivePool, PoolConfig, RouterEvents } from "./types.ts"

/** One handler per router event, subscribed when the module starts and released when the application shuts down. */
export type AiRouterHandlers = { readonly [E in keyof RouterEvents]?: (payload: RouterEvents[E]) => void }

/** The static form of the module's options: the router's pool config plus optional event handlers. */
export type AiRouterStaticOptions<Profiles extends string = string> = PoolConfig<Profiles> & {
    /** Event handlers; like the events themselves, they never see a key value. */
    readonly on?: AiRouterHandlers
    readonly source?: never
}

/** The live form of the module's options: the fixed part of the pool config, and the source of the part that changes. */
export type AiRouterLiveOptions<Profiles extends string = string> = Omit<PoolConfig<Profiles>, keyof LivePool> & {
    /** Read once before the app is up, then after each change it signals; its subscription ends at shutdown. */
    readonly source: PoolSource<Profiles>
    /**
     * Receives a read that failed (the pool stays as it was) or gave an invalid pool (the keys it does not name are
     * still taken out; the message says which of the two happened). It also receives a failed first
     * read, and the app then starts with an empty pool; without it a failed first read fails the app at init.
     */
    readonly onReloadError?: (error: unknown) => void
    /** Event handlers; like the events themselves, they never see a key value. */
    readonly on?: AiRouterHandlers
    readonly providers?: never
    readonly defaults?: never
    readonly profiles?: never
}

/** What `AiRouterModule.register` takes: a pool known for the life of the app, or one that follows a source. */
export type AiRouterModuleOptions<Profiles extends string = string> = AiRouterStaticOptions<Profiles> | AiRouterLiveOptions<Profiles>
