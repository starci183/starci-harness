# Tables, migrations, seeds, copies

## In this order

1. Read the tables as the migrations build them today, and every reader and writer of what you change.
2. `starci app db new <kebab-name>` makes the empty migration (`--database <name>` when there are several); `starci app add table <name>` makes a new table with its entity. The entity maps what the migration made.
3. `starci app db drift` compares the entities with what the whole chain builds in a throwaway database. Red: mend your new file; one already on `dev` is followed by another, never edited.

## A migration

- Old and new code run side by side, and the release before may come back. Add first; remove or narrow in a later release. No check judges this.
- Rename a column by adding the new one with a trigger that keeps both in step, backfilling in batches with a job, and dropping the old one later.
- A file named `<stamp>_contract_<name>.sql` (`db new --contract`) runs on Swarm only after the release is accepted.
- The migration that makes a table also grants the app role its rights; the readonly role sees no row without a read policy of its own.
- Money is a whole number of the smallest unit with the currency in the name (`amount_vnd bigint`); never a float.
- Names people type are searched without accents and case: one immutable fold function, an index on the same expression.
- Postgres logs no statement and no failing row: they are the customer's data.

## Seeds

- Two levels in `.starcistacks/`: `seeds/` for every environment, `<env>/<stack>/seeds/` for one. Schema stays in migrations.
- A row that gets another natural key is moved before the upsert, or seeded databases hold it twice. Prove it on a database holding the old row and something that points at it, not an empty one.
- A pinned standard is applied once. New content lands in its own repository, then the pin moves; seeded environments take it only with `force: true`, and no row is ever removed. Never edit what its adapter writes (`starci app data-standard init --adapter` starts one).
- A level that reaches production holds no test data.

## Cannot be undone: the owner says yes

- There is no down migration; the way back is the copy made before. A Swarm deploy takes it on the same host. k3s takes none: take it yourself.
- A restore loses everything written since the dump. Stop the writers, copy what stands now, show the owner the time of the data lost.
- **No command makes a copy of the data sets yet, stored files included.** A database dump is not one. Never report data as backed up. Without a healthy copy younger than the set allows, overwrite nothing.
- `starci app data status`, `verify`, then `sync --env <unit> --set <id> --from <commit>`, dry first, restores a backup into its own environment only.
- A queue or cache is rebuilt, never copied beside a restored database: it would deliver done work again.
- `starci app db baseline --squash` folds a chain, from a rehearsal database only, and never when hosted data must be restored into it. A folded chain is refused by every database that ran the old one until its owner empties it.

## A new Postgres major, a renamed stack

A plain deploy would start on an empty database.

- Major: `starci app stack standby` (dev: `down`), `db-upgrade`, then `deploy --adopt`. The old volume stays until the owner retires it.
- Rename, declared as `deploy.renamedFrom`: `stack prepare`, `backup`, `standby --renamed-from`, `volume copy --verify`, `deploy --adopt`, `verify`.

Every `--execute` follows a dry run you read.
