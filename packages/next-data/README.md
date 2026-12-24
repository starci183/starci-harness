# @starci/next-data

The data helpers of a StarCi Next.js front end over SWR: pure logic, two middleware and one timing hook, no component, no class string, no lifecycle of its own (`contexts/code/fe/folder/package-draws.yaml`). Each operation's SWR hook stays in the app (`contexts/code/fe/data/read-hook.yaml`): it reads the store, builds its key with the helpers below and calls the transport.

| export | what it is for |
|---|---|
| `pollingRestart` | SWR middleware. A function `refreshInterval` that answered `0` is never scheduled again by SWR; this starts it again when newer data makes it answer above `0`. A numeric or absent interval is untouched. |
| `viewerSwrConfig(defaults)` | the `SWRConfig` value of the provider keyed by the viewer: the defaults, `pollingRestart` in `use`, a fresh cache `Map` per mount |
| `viewerCacheKey(viewerId)` | the `key` of that `SWRConfig`: `"pending"` before the session answers, `"signed-out"`, or the user id, so a change of person remounts the cache |
| `viewerKey(name, viewerId)`, `viewerKeyId` | the key of a viewer-scoped read, `[name, viewer]`, `null` until the session answers |
| `tenantKey(name, tenantId, rest, enabled?)`, `tenantParamsKey`, `tenantRequestKey` | the key of a tenant-scoped read: `[name, tenantId, ...]`, `null` while an input is missing |
| `createViewerCache()` | the writes to the cache of the viewer on screen (`bind`, `unbind`, `mutate`); SWR's exported `mutate` is bound to the default cache and reaches none of the viewers' |
| `useSkeletonGate(isLoading, delayMs = 250, minMs = 500)` | whether a load draws its skeleton: only once `isLoading` lasted `delayMs` (a quick load never flashes one), then held at least `minMs` from the moment it showed; loading again while held keeps it up with no flicker. Pure timing over the flag, any load, SWR or not |
| `createSkeletonGate(options)` | the React-free state machine under the hook (`update(isLoading)`, `visible()`, `dispose()`), with an injectable `now`, `setTimer`, `clearTimer` and an `onChange` callback |
| `skeletonGate(timing?)` | SWR middleware: every response gains `showSkeleton`, its `isLoading` through the gate (`SkeletonGatedResponse`). Listed once in the `use` of the app's `SWRConfig` |
| `timedFetcher(fetcher, { route?, sink? })` | wraps a fetcher so each call reports `{ route, ms, ok }` to `sink`, the input of per-route p50/p75/p95 load times. Off by default: with no sink the fetcher comes back unchanged. `route` defaults to `defaultFetchRoute` (a string key, or the first string of an array key); a throwing sink never fails the read. No network sink ships here |

| `useReadFailure(error, probe?)` | why a read failed, as the `reason` of the Grammar's `EmptyNotice`: `forbidden` and `missing` from the back end's `extensions.kind` or the HTTP status, `offline` or `failed` when the API gave no answer. `navigator.onLine` proves nothing when it says online, so the hook then asks the site once: no answer there either is the network, an answer means the API alone is down |
| `readFailureOf(error)` | the same reading at once, with no request |
| `canReachSite(url?, options?)` | the probe: whether `/favicon.ico` of the page's origin answers within 3 seconds; any status counts. A service worker that answers it from a cache hides an outage: give the probe an address the worker lets through |

| `createPublicEnv(keys, fallback?)` | the one public-config module of an app (one image per sha, configured per environment at runtime): `publicEnv(key)` reads `window.__ENV`, then the server's runtime `process.env` (a computed read Next never inlines), then `fallback` (the build or dev values, written out as `process.env.NEXT_PUBLIC_X` so Next inlines them); `scriptProps({ nonce? })` and `script()` render the allowlisted runtime values into `window.__ENV`. A key outside the allowlist reads as undefined |
| `publicEnvScript(keys, source?)`, `publicEnvScriptProps(keys, { source?, nonce? })`, `pickPublicEnv`, `readPublicEnv`, `serializePublicEnv`, `checkPublicEnvKeys` | the pure parts: the allowlist holds `NEXT_PUBLIC_*` names only (any other name throws, so a secret never reaches the page), the values are frozen, and the JSON escapes `<`, `>`, `&`, U+2028 and U+2029 so a value cannot close the script |

## In an app

```tsx
// modules/viewer-cache/index.ts: the one instance
export const viewerCache = createViewerCache()

// components/providers/AppProviders: one SWR cache per viewer
const ViewerCacheBinding = () => {
    viewerCache.bind(useSWRConfig().mutate)
    return null
}
<SWRConfig key={viewerCacheKey(viewerId)} value={viewerSwrConfig({ focusThrottleInterval: 30_000 })}>
    <ViewerCacheBinding />
    {children}
</SWRConfig>

// hooks/workspaceKey/useWorkspaceKey.ts: the app's hook reads the store, the package builds the key
export const useWorkspaceKey = <Rest extends readonly (string | null)[]>(name: string, rest: Rest, enabled = true) =>
    tenantKey(name, useAppSelector((state) => state.workspace.activeWorkspaceId), rest, enabled)

// components/providers/AppProviders: skeletons gated once for every read
<SWRConfig key={viewerCacheKey(viewerId)} value={viewerSwrConfig({ use: [skeletonGate()] })}>

// a read draws from showSkeleton, not isLoading; its fetcher, wrapped once at module scope, reports load times when a sink is given
const fetchLeadsTimed = timedFetcher(fetchLeads, { sink: recordSample })
const { data, showSkeleton } = useSWR(key, fetchLeadsTimed) as SkeletonGatedResponse<Lead[]>
```

A failed read names its reason, and the Grammar draws the mark:

```tsx
const { data, error, mutate } = useSWR(key, fetchLeads)
const reason = useReadFailure(error)

if (reason === "missing") return <EmptyNotice isError reason={reason} message={copy.gone} secondary={{ label: copy.back, href: "/leads" }} />
if (reason === "forbidden") return <EmptyNotice isError reason={reason} message={copy.forbidden} />
if (reason !== undefined && data === undefined) return <EmptyNotice isError reason={reason} message={reason === "offline" ? copy.offline : copy.failed} actionLabel={copy.retry} onAction={() => void mutate()} />
```

Public config read at runtime, so one image serves staging and production (the deploy passes the values to the service, `runtimePublicEnv: true` in the stack declaration):

```tsx
// lib/public-env.ts: the one module every read goes through; the fallback is what dev and an unconfigured build see
export const { publicEnv, scriptProps } = createPublicEnv(["NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_SITE_URL"], {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
})

// app/layout.tsx: rendered per request (a static layout would freeze the build's values into the HTML)
export const dynamic = "force-dynamic"
<head><script {...scriptProps({ nonce })} /></head>

// anywhere, server or client
const api = publicEnv("NEXT_PUBLIC_API_URL")
```

The package pins no SWR or React: `swr` (>= 2) and `react` (>= 18) are peers, the versions of the app's stack.

## Tests

`npm test` typechecks, lints and runs the `node:test` specs under 90% line coverage; the middleware spec drives real SWR in jsdom.
