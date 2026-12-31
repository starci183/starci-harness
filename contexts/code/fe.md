# Front-end code

Data, forms, routes, languages. A screen also takes [ui/screen](../ui/screen.md), its words [ui/words](../ui/words.md).

## In this order

1. The server lacks the operation: write it first ([be](be.md)), with `starci app emit`.
2. In `fe/`: `starci npm run codegen --kind build`.
3. `starci app slot <path>` says where a file lies.
4. `starci npm exec -- eslint <files>`, and from the root `starci app check --files <files> --gate types --gate oxlint` and `starci npm exec --kind eslint -- prettier --write <files>` where `--check` passed before your edit (else it rewrites lines that are not yours).

## Reading

- A cache key holds the tenant and the request's identities; a missing one makes it `null`. To reach the viewer's cache use the app's `createViewerCache()`: SWR's own `mutate` misses it.
- One way to refresh each resource. A push only when a person waits before the screen; else `refreshInterval`. A stream revalidates its reads on every reconnect.
- More rows come by cursor (`useSWRInfinite`), never a growing `limit`. A list that pages is searched in the database, never over the loaded page. A board loads each column by itself.

## Writing and keeping

- A write is sent once. No answer may mean done: say it failed and let the person decide. One that would charge or send twice carries one key for every try.
- After a write, revalidate exactly the reads it changed.
- A draft typed in a box that serves several records is kept by the record's id.
- An address to go to after signing in is checked to be our own.
- A link for signing up or resetting is confirmed by a press.
- A password, token or code never goes into storage, an address or a log. Nor does a draft holding somebody else's personal data.
- Form bounds come from the generated `INPUT_BOUNDS`, never a copied number.

## Routes and values

- `push` when the reader went somewhere (opened a record); `replace` for a filter, a tab, a search or a redirect.
- A day without a time stays `YYYY-MM-DD`, shown in UTC. A workspace's own time zone, when the app keeps one, decides for every reader. Money is a whole number of the smallest unit, never a float.
- A toast says which action failed.
- Errors are tracked through `@starci/monitor`; ask the owner before the first event leaves or a source map is sent.

## Shared code

- What a second app could use goes into a package; what is visual goes into the Grammar. A defect of the Grammar is mended there.
