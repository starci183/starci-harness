import { AsyncLocalStorage } from "node:async_hooks"

/** Scope inherited by nested jobs, without mutating the environment of concurrent siblings. */
export const allocation = new AsyncLocalStorage<string>()
export const parentKey = "STARCI_HEAVY_PARENTS"
