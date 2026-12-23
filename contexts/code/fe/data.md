---
slots: [fe.hooks, fe.hooks.swr, fe.hooks.zustand, fe.redux, fe.hooks.effects, fe.components.providers, fe.modules]
---
# Data and state

How a unit reads and writes server data and which store owns which state. Libraries are
[stack/fe.yaml](../../stack/fe.yaml).

## FE-DATA-SWR One SWR hook per operation, and it returns the feature's data

Each `modules/api` operation has one `hooks/swr` wrapper: a query uses `useSWR` (an on-demand read `useSWRMutation`),
passes SWR's abort `signal` to the operation, fails as [error.md](error.md) FE-ERROR-2 says and returns the field the
feature reads; a status that changes on the server refreshes by exactly one door, an SWR `refreshInterval` that returns `0`
once settled or a push ([realtime.md](realtime.md)); no unit fetches in an effect or runs its own timer. The function form
restarts for newer data because the app's `SWRConfig` lists `pollingRestart` of `@starci/next-data` (`viewerSwrConfig`
adds it); SWR alone never schedules a chain again once it answered `0`, and an app writes no middleware of its own.

Why: cache identity, deduplication and revalidation are one decision per resource; a unit that calls the transport
repeats it and drifts.

```ts
/** Cache identity of the knowledge read; the workspace id is part of the key. */
export const QUERY_KNOWLEDGE_SWR_KEY = "QUERY_KNOWLEDGE_SWR"

/** Reads the knowledge sources, polling only while one is still being read. */
export const useQueryKnowledgeSwr = () => {
    const key = useWorkspaceKey(QUERY_KNOWLEDGE_SWR_KEY, [])
    return useSWR(key, async ({ signal }: { signal?: AbortSignal } = {}) => {
        const result = await queryKnowledge({ signal })
        if (!result.data) throw new Error("knowledge answered no data")
        return result.data.knowledge
    }, { refreshInterval: (data) => (data?.some((one) => one.status === "reading") ? 4_000 : 0) })
}
```

Enforced by: R285 (`swr-only-in-family`, `operations-only-in-swr-hooks`), R50 (`no-data-fetch-in-effect`), R65
(`no-hand-rolled-polling`).

## FE-DATA-HEAD The document head and the preview image read as a guest, in a `.server.ts` file

What a page says before it is opened (its title, its description, its preview picture) may read one query on the server, in
`hooks/<domain>/<name>.server.ts` and nowhere else. The file starts with `import "server-only"`, holds no `"use client"` and no
hook, calls query files only (`query-<x>`, REST `get-<x>`) and reads as a guest: no `cookies()`, `headers()`, `draftMode()`, token
or session, so a head shows only what anyone may see. A failed or empty read returns `undefined` and never throws, and the page
keeps its general head. It is imported by its own path, never through the domain's `index.ts`, by `opengraph-image` and
`twitter-image` of a route and inside the exported `<x>Metadata` function of a page owner (`generateMetadata` of the route); a
block, a component, a page body, a layout body or a hook never imports it, and nothing it answers is drawn on the page: content
comes from the `hooks/swr` wrappers. Pure helpers both sides need (how a name is shown, how a title is worded) live apart from it,
in a module without an operation.

Why: a crawler and a chat preview run no JavaScript, so the head needs the server; one guest read in one named place gives it
that without opening a second way to load a page or letting one reader's data into a shared picture.

```ts
import "server-only"
import { queryPublicCv } from "@/modules/api/graphql/queries/query-public-cv"

/** Reads the head of one public CV as a guest; a CV that is private, missing or fails to load answers nothing. */
export const readPublicCvHead = async (slug: string): Promise<PublicCvHead | undefined> => {
    try {
        const { data } = await queryPublicCv({ request: { slug }, isAnonymous: true, signal: AbortSignal.timeout(5_000) })
        return data && { name: data.publicCv.displayName, count: data.publicCv.lines.length }
    } catch {
        return undefined
    }
}
```

Enforced by: R285 (`operations-only-in-swr-hooks`), R56 (`hooks-folder-holds-hooks-only`); lint refuses a `throw` that leaves the
file, and that a read which fails inside the operation is caught is review only.

## FE-DATA-KEY A key carries every identity that changes the answer

A key is `[NAME, ...identities]` built by the key helpers of `@starci/next-data` (`tenantKey`, `tenantParamsKey`,
`tenantRequestKey`, `viewerKey`) from the values the app's key hook reads from the store (the tenant id, then the
request's own arguments), `null` while an input is missing; the viewer is isolated by the SWR cache the providers key
by `viewerCacheKey` ([boundaries.md](boundaries.md) FE-BOUNDARY-3), and a stream key also carries the viewer id. A write
that must reach that cache goes through the app's one `createViewerCache()` instance, because SWR's exported `mutate`
reaches only its default cache.

Why: cache identity is product behaviour; a key without the tenant or the viewer shows one workspace's or one user's
data to the next.

Enforced by: R50 (`swr-data-lifecycle`); an app's own SWR middleware or cache binding is review only (R244); the use of the key
helpers is review only.

## FE-DATA-COMMAND A user-started write runs through a domain command hook

A block calls a domain hook (`hooks/<domain>/use<X>Commands.ts`) that triggers the `useMutate<X>Swr` wrappers through
`useGraphQLWithToast`, returns `undefined` on failure, and on success revalidates exactly the reads the write changed
(the bound `mutate` of their query hooks, or a key matcher on the shared name and tenant id).

Why: one place per write owns its feedback and the reads it makes stale, so no screen shows old data after a save.

```ts
const runGraphQL = useGraphQLWithToast()
const saveProfile = useCallback(async (name: string) => {
    const saved = await runGraphQL(() => profile.trigger({ name }), { successMessage: t("profileSaved") })
    if (saved === undefined) return false
    await Promise.all([refreshAccount(), refreshWorkspaces()])
    return true
}, [runGraphQL, profile, t, refreshAccount, refreshWorkspaces])
```

Enforced by: R50 (`swr-data-lifecycle`), R286 (`no-copy-in-call`); calling a mutation wrapper from a block is review
only.

## FE-STATE-1 Each kind of state has one owner

| State | Owner |
|---|---|
| server data | its SWR hook (the cache) |
| app-wide identity (the viewer id, the active tenant id) | a slice of `redux/slices`, read with `useAppSelector`, written by a `hooks/effects` side effect |
| one feature's UI, wizard or editor state shared by several of its units | one store `hooks/zustand/<store>/store.ts` |
| one unit's own state | `useState` in that unit |

React context is not a store; zustand holds no server data and no app-wide state; redux holds no feature-local state.

Why: one owner per kind keeps shared state traceable and the global store small.

Enforced by: R65 (`unit-hook-budget`); the owner per kind is review only.

## FE-STORAGE Browser storage goes through `modules/storage`

Persistence uses the typed `LocalStorage` of `modules/storage` (an enum of keys, values serialized by
`modules/superjson`, every access guarded for the server and a full quota), the only file that touches `localStorage` or
`sessionStorage`; a cookie is read only by the module that owns it (the locale cookie by the locale link and the
proxy, the session by `modules/auth`).

Why: keys, types, serialization and the server guard live in one place.

Enforced by: R55 (`web-storage-only-in-modules`) for code outside `modules/`; inside `modules/` review only.
