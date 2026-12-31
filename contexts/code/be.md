# Back-end code

Work that runs later or crosses services: [jobs](jobs.md). Tables: [data](data.md). Specs: [test](test.md).

## In this order

1. Read the operation from its door to its table, and its specs.
2. `starci app add <api|webhook|queue|job|cli> <name>` lays down and registers a new part (`api`, `webhook` and `cli` also take `--service <Class>=<module>`); `starci app slot <path>` says where another file lies. The first of its kind is also declared in `hfs.json` (`sides.be.kinds` and `patterns`). 
3. A fault: first a spec, red for exactly that cause.
4. The rule in its domain service, then the command or query, then the door.
5. In `be/`: `starci npm exec -- jest --selectProjects unit --findRelatedTests <files>`, `-- eslint <files>`; in the root `starci app check --files <files> --gate types --gate oxlint` and `starci npm exec --kind eslint -- prettier --write <files>` where `--check` passed before your edit (else it rewrites lines that are not yours).
6. To see it run before it lands: `starci npm run build:be --kind build`, then `starci lane lock stack -- node <built main.js of the api>` on a port of your own.
7. `starci app emit` writes the contract files. Nothing else does; they belong to the change.

## Who and what

- The domain service proves membership or ownership before it reads or writes, on every way in, jobs included. A tenant in a header or an argument only selects.
- Two callers at once: the store decides, by a unique index or a conditional update. A read before the write is no guard.
- A command whose repeat would charge, send or create twice is marked `Effectful()` and takes an `idempotencyKey`.
- A published operation changes by who ships its caller. Our own page, released with the server: change it at once, drop the old form. For installed programs, customers' scripts, providers and addresses already given out, only add; what breaks them waits for the app's next major.
- A list leaves the app by an export operation of its own, with a row limit and an audit row; a CSV cell starting `= + - @` is quoted. Whether every member may export is the owner's call.
- A link for somebody without an account: a random secret, only its digest stored, an end date, carried after `#`; unknown, ended and revoked all answer the same "not found".
- A door open to anybody takes a reason of the closed `PublicReason` list. None fits: ask, never borrow one.

## Outside the database

- A file is removed only when no row of any table names its key, by a job enqueued in the transaction that ended the last one. Every write gets a fresh key. A row keeps bucket and key, never an address: the address is made when it is read.
- A picture others will see is re-encoded by a job first.
- A provider is designed from its documentation as read today, never from memory.
- A realtime frame is published after the commit (with the Postgres hub, inside the transaction).
- A text is in the language of its reader, not the operator's; a job carries the recipient's locale.
- A metric label is a closed list, never an id, address or name (`@starci/monitor`).
- A command of `be/apps/cli` meets production data: safe to run again, or it refuses the second run. Hand `createCommandFailureHandler` to `CommandFactory.run` as `serviceErrorHandler`, or a failed command exits 0.

## Models

- Every call goes through the app's `@starci/ai-router` gateway and names a profile, not a provider's model. A workspace's own key is the one exception: used for that workspace only, and never in a log, an error, a span or a row.
- Read answers with `.stream()`, also when nobody watches: `.invoke()` passes a cut answer as success. No `finish_reason`, or `length`, is a failure that says the tokens were paid. Take usage from the last piece that has one; the concatenated sum adds them twice. `maxRetries: 0`.
- A retriever sees only what this caller may read.
- The `embed` profile stays on one embedding model: vectors of two cannot be compared.
- An agent loop runs in the agent runtime and acts only through the app's MCP tools; code never loops a model that writes business data.

Names, comments and docblocks are English.
