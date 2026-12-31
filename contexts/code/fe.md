# Front-end code

Data, forms, routes, languages. A screen also takes [ui/screen](../ui/screen.md), its words [ui/words](../ui/words.md).

## In this order

1. Read how it works today: route, hook, cache key, operation.
2. The server lacks the operation: write it first ([be](be.md)), with `starci app emit`.
3. In `fe/`: `starci npm run codegen --kind build`.
4. The operation, then the hook that owns the read or command, then the form or route. `starci app slot <path>` says where a file lies.
5. `starci npm exec -- eslint <files>`, and from the root `starci app check --files <files> --gate types --gate oxlint` and `starci npm exec --kind eslint -- prettier --write <files>` where `--check` passed before your edit (else it rewrites lines that are not yours). There are no front-end specs.

## Reading

- Data is read in the browser: a connected block's `index.tsx` calls the hooks and renders its pure `XBase`. Pages and layouts stay on the server and read none.
- A server read is only for a page's title and preview image, in `<name>.server.ts`, as a guest: no cookie or token, or one reader's data lands in a shared picture.
- A cache key holds the tenant and the request's identities; a missing one makes it `null`. To reach the viewer's cache use the app's `createViewerCache()`: SWR's own `mutate` misses it.
- A read reaches its region as a `DataSlot` through `slotOfSwr` and `SlotView`, so loading, empty, forbidden and failed stay apart.
- One way to refresh each resource. A push only when a person waits before the screen; else `refreshInterval`. A stream revalidates its reads on every reconnect.
- More rows come by cursor (`useSWRInfinite`), never a growing `limit`. A list that pages is searched in the database, never over the loaded page. A board loads each column by itself.

## Writing and keeping

- A write is sent once. No answer may mean done: say it failed and let the person decide. One that would charge or send twice carries one key for every try.
- After a write, revalidate exactly the reads it changed.
- Words typed in a box that serves several records belong to the record (a draft by its id), or they are sent to the wrong person.
- An address to go to after signing in is checked to be our own, or the page is an open redirect.
- A link for signing up or resetting is confirmed by a press: a mail scanner opens links and spends the token.
- A password, token or code never goes into storage, an address or a log. Nor does a draft holding somebody else's personal data.
- Form bounds come from the generated `INPUT_BOUNDS`, never a copied number.

## Routes and values

- `push` when the reader went somewhere (opened a record); `replace` for a filter, a tab, a search or a redirect.
- `loading.tsx` goes in a route group under `[locale]`, never at `[locale]`, or unknown addresses answer 200.
- A day without a time stays `YYYY-MM-DD`, shown in UTC. A workspace's own time zone, when the app keeps one, decides for every reader. Money is decimal, never float.
- A toast says which action failed; the text of an exception never reaches the screen.
- Errors are tracked through `@starci/monitor`; ask the owner before the first event leaves or a source map is sent.

## Shared code

- What two apps need goes into a package; what is visual goes into the Grammar. A defect of the Grammar is mended there, never wrapped in the app.
- A new member of a unit's `shape` is listed in its inventory and gets a story, or nobody has seen it.
