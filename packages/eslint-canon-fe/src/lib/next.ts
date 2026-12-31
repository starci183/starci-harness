/**
 * Next.js's own contract for route segment files, read from the runtime's one statement of it
 * (`scripts/lib/next-contract.mjs`, shipped in the `runtime/` of `@starci/hfs`), so every law
 * holds the same list by construction.
 */
import { NEXT_RESERVED_EXPORTS as RESERVED } from "#runtime/scripts/lib/next-contract.mjs"

/** The exports Next.js reserves in a route segment file. */
export const NEXT_RESERVED_EXPORTS: ReadonlySet<string> = RESERVED

