---
slots: [be.persistence, be.platform.database.entities]
---
# Persistence and migrations

Who owns a table, how its schema changes, how the database is reached and how transactions are drawn. An app runs its own
PostgreSQL (the `db` service of its stack, `ruleParams.be.schemaAuthority: sql`): SQL migrations under
`db/migrations/`, TypeORM entities that map those tables (BE-PERSISTENCE-3) read and written through the
`EntityManager`.

## BE-PERSISTENCE-1 Migrations are the only schema authority

Every schema change is one `db/migrations/<stamp>_<name>.sql` (`npm run db:new -- <kebab-name>`), applied after the
managed `db/bootstrap.sql` (made once by the superuser step `starci app db bootstrap`, BE-PERSISTENCE-28) by `starci app db migrate --db-url-env <NAME>`; entities only map tables a migration created. `synchronize` is the literal `false`, no
`migrationsRun`, no DDL string outside a migration, no entity or migration glob, and no database type is generated; CI lints the migrations (slot `app.ci`). Seed data is never a migration: it is an entry of
a seed level of `.starcistacks/` and holds no schema statement ([project/data.md](../../project/data.md) PROJECT-STACKS-12).

Why: when an ORM diffs the schema at boot, the live schema is whatever the code implies that day and migrations never
run.

The roles that run and use the schema, and the schema a module writes: BE-PERSISTENCE-28.

Enforced by: `no-runtime-schema` (R34), `migration-down-reversible` (R74), R213, R257, R332 (migration path,
shape and baseline), R375 (`HFS_SEEDS_SHAPE`: a seed that changes the schema); entities are checked against the migrated schema by `starci app db drift` (BE_ENTITY_SCHEMA_DRIFT, R333).

## BE-PERSISTENCE-2 The cli applies migrations; serving apps never do

Migrations run only through `cli migrate run` (it delegates to the managed `db:push` script, `starci app db migrate`, through the
migration runner of `platform/database`), before api processes start. Api apps never migrate or seed; seeding is a
`cli seed ...` command.

DDL text is written in migrations. The one exception is a DDL renderer an app declares in hfs.json `sides.be.ddlRenderers` (`{ path, reason }`, a file of a root package such as `packages/sdk/src/entity/render*.ts`): it builds and returns DDL text, the cli (`cli entities plan --write`) writes it as a new migration file, and nothing executes it at run time. In that file a database client import and a `.query/.execute/.raw/.unsafe` call are refused, and a file outside the cli and the root packages that imports a symbol the renderer declares, directly or through a package barrel, is refused.

Why: two processes racing to migrate corrupt a schema, and a migration inside a serving module cannot be retried alone.

Enforced by: `no-runtime-schema` (R34), R147.

## BE-PERSISTENCE-3 Entities belong to the capability that owns the table

`persistence/entities/<table>.entity.ts` sits in the owning capability (domain, projection, or platform for
technical tables). An entity is `@Entity({ schema, name: "<plural_snake>" })`, every `@Column` has an explicit `name` and
`type`, timestamps are `timestamptz`, enums `varchar` with a `CHECK`, and there is no eager, lazy or cascade relation and
no GraphQL or validator decorator. Columns every table shares are inherited, never repeated: `platform/database/abstract.entity.ts`
holds `AbstractEntity` (`created_at` and `updated_at`, which the database sets, so `insert: false, update: false`) and
`UuidAbstractEntity` (that plus the generated uuid `id`), and an entity whose table has exactly those columns extends one of
them, imported from `@modules/platform/database`; a table without them (an app-set timestamp, a bigint key, no `updated_at`)
declares its own columns and extends nothing. A base maps no table, so it carries no `@Entity`, and the first table that
extends it writes the file and its barrel export (`starci app add table`), never the starter. No `*.repository.ts`. There is no be migration: each capability's `persistence/entities/index.ts` exports its `<c>Entities` array (a sanctioned
re-export), and the entity registry `platform/database/entities.ts` (slot `be.platform.database.entities`, role
`entity-registry`) lists those arrays by name, no glob, as the `<NAME>_ENTITIES` list of each database (`CORE_ENTITIES` for the database `core`) and exports nothing else. The registry is
its own slot, not ordinary platform code: it is the one platform file that imports domain and platform capabilities, and
each of those imports takes only that capability's `<c>Entities` from its `index.ts`. `DatabaseOptions.entities` is
required, and the registry is imported only by the files its slot's `importedBy` names, app composition
(`apps/<app>/src/compose/*.ts`, `app.module.ts`) and the test world (`src/tests/world/**`), from the deep path
`@modules/platform/database/entities`: `DatabaseModule` never imports that file and the `platform/database` barrel never
exports it, because database.module, the entity list and the capability barrels would form a cycle that fails at boot
(`InjectEntityManagerOf is not a function`).

An engine-owned data model is the one exception to an entity file per table. When hfs.json `sides.be.engineOwned` declares
`{ capability, tables, partitionsOf, views, manifest }`, that one capability owns the listed base tables (for example `records`,
`record_links`, `entity_sequences`), every partition `<partitionsOf>_<entity>` and every view matching `views` (`v_*`), all built by
generated migrations. They need no `*.entity.ts` per partition or view: TypeScript reaches them through the engine's own
`EntitySchema`s (the base tables) and its generated typed views, and `starci app db drift` (R333) compares the partitions, views,
CHECKs and indexes with the entity manifest the engine generates (`manifest`, relative to the app root). Any other capability that
maps one of these objects with an `@Entity` (R35), or writes or reads one in SQL (R86), is refused.

Known gap: `starci app db drift` reads the tables an entity maps and the declared engine-owned family alone. A partitioned
table an app builds outside that family is compared as its parent only: its partitions, and the indexes and CHECKs each
partition carries, are not compared with anything, and neither are objects no entity maps (functions, triggers, grants,
policies, queues, scheduled jobs, reference rows). An app that relies on one of them holds it with a spec of its own that
applies the chain to a scratch database and asserts the object
([CONTRIBUTING.md](../../../CONTRIBUTING.md#house-rules-for-editing-contexts) house rule 6).

Why: one owner per table gives every schema change one reviewer and keeps platform free of domain types; the one
registry that names every list is the only place that knowledge meets.

Enforced by: `schema-owner`, `require-entity-table-name`, `no-eager-relation`, `no-entity-in-contract` (R35, R83, R37);
the registry's imports and importers by `tier-direction` (R26), `owner-export-bypass` and `import-owner-entry` (R30),
which admit exactly the registry's `<c>Entities` imports and its `importedBy` importers; `owner-cycle` (R27)
counts the registry as a unit of its own, so it never closes a cycle among capabilities through `platform/database`.
Inherited columns count as the entity's own: `starci app db drift` reads them from TypeORM's metadata and `sql-owner` (R86)
reads an inherited primary key; `entity-extends-base` (R342) refuses an entity that declares a database-set `created_at` or
`updated_at` (and the generated uuid `id` beside both) itself, and names the base to extend.
A table of a system schema (`pg_catalog`, `information_schema`) is PostgreSQL's own and no migration makes it: `starci app db drift`
does not compare an entity whose schema names one, or whose unqualified table PostgreSQL resolves in `pg_catalog` (searched
before the search_path). A column type the migrated schema qualifies with its schema (`extensions.halfvec`) compares by its
bare name, the one an entity declares.

## BE-PERSISTENCE-4 TypeScript holds no SQL text: entities or `callDbFunction`

TypeScript holds no SQL text outside the test world (R334). The nivoos SDK's typed object read (`reach.objects(Type).query({ where, sort, limit })`, a file that imports `@starci/nivoos-sdk`) is no SQL text and passes. A table is read and written through its entity on an
EntityManager (`find`, `findOne`, `count`, `exists`, `insert`, `save`, `update`, `delete`, `upsert`, `increment`, a pessimistic
`lock` option) and `createQueryBuilder(Entity, "alias")` with named parameters for joins, aggregates, `SKIP LOCKED` and jsonb or
vector operators; every table a migration creates has an entity, and a service maps entities to its contracts, no `<Name>Row`
interface. Domain code takes the injected manager; specs, builders, fixtures and the world use `world.db.<connection>`.
Anything an entity cannot express, and any table the application role holds no grant on (the pgmq bus, the `auth` schema), is reached by a database function, called through `callDbFunction(manager, name, args)` of
`platform/database/database.client.ts`, which accepts only a function `ruleParams.be.dbFunctions` (the canon's) or hfs.json
`sides.be.dbFunctions` (the app's own, each with its reason) lists: a function of a migration or an extension is named
schema-qualified (`public.job_claim`, `be_access.chat_target_member`) and an active migration creates it (`DB_FUNCTION_MISSING`, R332: a capability copied without its migration), a pg built-in the canon lists is named bare and called in
`pg_catalog`. `callDbFunction` refuses any other name with `DATABASE_IDENTIFIER_REJECTED`, double-quotes each checked part and
passes the arguments as numbered parameters. That file alone composes SQL text: the call statement and `LISTEN`, from parts its
validator checked (R68); `advisoryXactLock(manager, key)` is `callDbFunction` of `hashtextextended(key, 0)` then
`pg_advisory_xact_lock(hash)`, and `notify(manager, channel, payload)` is `callDbFunction` of `pg_notify`. The only other
`.query(` outside the world is the pass-through of a file that `ruleParams.be.sqlPassThrough` or hfs.json `sides.be.sqlPassThrough`
lists with a reason, because its text is not the app's own (the tracked seed file, a customer data-source read, an outside
session's setup): it passes a plain string, never a template or a `+`, and its unit spec is exempt. No `sql` template, no
`*.sql.ts` and no import of `sql`, `ident`, `SqlText` or `SqlIdent` exists outside the world, and the persistence slot forbids
`.sql.ts` and `.rows.ts`. The test world `src/tests/world` may hold raw SQL, as `sql`-tagged text with numbered `$n` parameters
(inline or in its `*.sql.ts`), only for what neither an entity nor a listed function expresses: a privilege or row-level-security
probe, catalog, cron or trigger introspection, a pgmq queue table, a lock or failure probe. In the world too plain CRUD on an
application table goes through its entity, an application function through `callDbFunction`, and seeded rows come from builders
(R98); the lint refuses a world statement that only calls a listed function or writes a `public` or `be_access` table. Test-only
database functions never enter the main database. TypeORM 0.3 traps the builder hides: a dotted join
(`innerJoin("public.x", ...)`) throws, so join the entity or the unqualified table; `InsertQueryBuilder.returning()` takes the
string form and ignores an array; an `UPDATE ... RETURNING` stays one builder statement, never a write followed by a read, and
the `raw` rows a builder's `execute()` answers are read through `returnedRows(result.raw, rowShape({ column: kind }))` of
`platform/database`, which checks each row against the returned columns and refuses another shape
(`DATABASE_RETURNING_ROW_REJECTED`), never cast. A query builder names its entity: a table-name builder and a Repository are
refused. The unit doubles are `mockEntityManager` of `@starci/jest-preset` (`{ method: [Entity, result] }`) and, for a builder,
its `queueQueryBuilders(em, answers)` (`fakeQueryBuilder` per call).

Why: SQL text in one reviewed owner is a data boundary that can be parsed, checked for ownership and never
concatenated.

Enforced by: `no-raw-sql` (R334) and `no-interpolated-sql` (R68).

## BE-PERSISTENCE-5 Work that must follow a write is written in the same transaction

When a change must lead to a job or an event, the domain service writes the queue outbox (a typed producer,
BE-QUEUES-1) or the `@starci/bus` transactional event outbox (BE-EVENT-BUS-3) inside the same transaction, passing that
transaction's manager. The platform relay hands committed rows on (to BullMQ for jobs, or to `EventEmitterTransportAdapter`
/ `NatsJetStreamTransportAdapter` via `@starci/bus` for events); receivers dedupe through the inbox (BE-IDEMPOTENCY-1).

Why: the row commits with the change, so a rollback never starts work and a commit never loses it.

Enforced by: `outbox-write-tx`, `queue-producer-shape` (R152, R154).

## BE-PERSISTENCE-6 No transaction spans an external call

A transaction callback never calls a receiver typed from `integrations/**`, the `HttpClient` or a publisher. Commit
first and call with what the transaction returned, or enqueue the call in the transaction (BE-PERSISTENCE-5). Work
that must see only committed data goes through `AfterCommit.run(manager, task)` of `platform/database`.

Why: a transaction held across a provider call either commits a half or rolls back a success it cannot undo.

Enforced by: `no-external-call-in-transaction` (R82).

## BE-PERSISTENCE-7 The database is reached through the named shared EntityManager

A domain service (or a platform capability owning a `persistence/`) injects
`@InjectEntityManagerOf("<db>") private readonly entityManager: EntityManager` and calls its entity API
(BE-PERSISTENCE-4). No `getRepository`, `@InjectRepository`, `Repository<T>`, repository
or store class, injected `DataSource` or `QueryRunner` outside `platform/database` and the cli, and no manager in a
door, integration or app.

Why: a repository is bound to one table and cannot carry a transaction into a second; a raw `DataSource` bypasses the
named connection.

Enforced by: `must-inject-entity-manager`, `named-entity-manager-only`, `no-injected-repository`, `no-repository-class`,
`em-injection-slots` (R83, R88).

## BE-PERSISTENCE-8 One database is one name and one injector

`hfs.json` `databases` names each database `{ "<name>": { "schema", "apps" } }` (no database is called `primary`; an app that
connects to one lists it by name). `platform/database` holds `database.type.ts` (the `DatabaseName` union of the declared
names), `database.config.ts` (`parseDatabaseConfig(env, name)`, reading only the `<NAME>_DB_*` keys: `_URL`, `_SCHEMA`,
`_POOL_MAX`, `_ACQUIRE_TIMEOUT`) and `database.decorators.ts` (`InjectEntityManagerOf("<name>")` over
`entityManagerToken("<name>")`, one memoized token per name). The app root opens each database of its app with
`DatabaseModule.register({ connections: [{ ...parseDatabaseConfig(env, "<name>"), entities: <NAME>_ENTITIES }] })`; the
migrations of a database are `db/migrations/<name>/`. No other file declares a connection or calls the framework's injectors.
A database is added by naming it in `databases` and in the `DatabaseName` union, with its `<NAME>_DB_*` keys in the roster of
each app that lists it; `starci app add table|webhook --database <name>` picks it when the app declares several.

Why: a second pool onto the same database, or an injector named after a feature, splits transactions and hides which
database a service queries.

Enforced by: `one-connection-per-database`, `connection-map` (R84).

## BE-PERSISTENCE-9 A capability touches only its own tables, and every list is bounded

The capability that owns a table (BE-PERSISTENCE-3) is the only one that writes or reads it, by a statement or through its
entity. Another capability reads that data through the owner's read service, a method of the owner's domain service that
takes the caller's manager when the read must share its transaction (BE-PERSISTENCE-10), or through a projection the reader
owns (BE-PROJECTIONS-1); never by a statement, a join or an entity call on the owner's table. A multi-row `SELECT` carries
`LIMIT` (a literal bound or a clamped parameter) unless it filters on a unique key or only aggregates; bounds are the
`platform/database` constants. A read never runs once per loop element: read the keys at once (`id = ANY($2::uuid[])`)
and look them up.

Why: a read of another owner's table couples the reader to a schema it does not review, so the owner can no longer change
it alone; a write breaks ownership silently; an unbounded read turns a growing table into an outage.

Enforced by: `sql-owner` (R86) refuses a statement that writes another capability's table or reads a table of another
context; `query-needs-limit`, `no-query-in-loop` (R69, R77). A same-context read of another capability's table, by a
statement or an entity call, is held by review.

## BE-PERSISTENCE-10 The domain service opens the transaction and hands the manager down

The service opens `this.entityManager.transaction(async (manager) => ...)` and uses only `manager` inside. A
collaborating method that must join a caller's transaction takes the manager as its last parameter, defaulting to the
injected one (`manager: EntityManager = this.entityManager`), or takes a required `tx: EntityManager` when it must never
run alone (a queue producer). Row locks are `FOR UPDATE` in a `.sql.ts`. Handlers neither inject a manager nor open a
transaction, and no transaction service or wrapper exists.

Why: one transaction identity per scenario makes atomicity checkable.

```ts
return this.entityManager.transaction(async (manager) => {
    const [row] = returnedRows(await manager.query(INSERT_GENERATION, [workspaceId, kind, input]), isInsertedRow)
    if (row === undefined) throw new GenerationsError({ code: GenerationsErrorCode.NotCreated })
    await this.queue.enqueueGenerate({ generationId: row.id, workspaceId }, manager)
    return { id: row.id, status: "queued" }
})
```

Enforced by: `no-outer-manager-in-transaction`, `em-injection-slots` (R83, R88).

## BE-PERSISTENCE-11 A connection is a bounded context, coupled to others only by events

Where an app declares several connections, each has one owning app and an isolation (`database` or `schema`). No foreign key, relation, SQL
join or import crosses contexts; another context's id is a plain column, its facts arrive as `@starci/bus` events (transactional
outbox + inbox dedupe, over `EventEmitterTransportAdapter` in 1-Core `server` deployments or `NatsJetStreamTransportAdapter` in
multi-service deployments; [event-bus.md](event-bus.md)) into a local copy or a local read projection (BE-PROJECTIONS-1), with
zero cross-DB JOINs, and one transaction touches one context's connection (cross-context work is a saga). Outbox, inbox
and job tables exist on every connection that uses them.

Why: a cross-context relation makes two contexts one database in practice, so neither can migrate or move alone.

Enforced by: `context-owner`, `context-coupling`, `context-transaction`, `context-platform-tables` (R174, R175, R176,
R178).

## BE-PERSISTENCE-16 An UPDATE or DELETE with RETURNING is wrapped in a SELECT

`EntityManager.query` answers a bare `UPDATE ... RETURNING` or `DELETE ... RETURNING` as `[rows, count]`, so such a
statement is `WITH changed AS (UPDATE ... RETURNING ...) SELECT ... FROM changed` (an `INSERT ... RETURNING` answers
rows as written).

Why: a caller reading the tuple as rows silently processes nothing, and a stubbed unit spec cannot see it.

Enforced by: `sql-returning` (R181).

## BE-PERSISTENCE-17 Product data is reached through the back end only

The browser never reaches the database: there is no data API and the front end holds no database credential. The back end
connects with the least-privilege application role (the `<db>_app` role of its database, BE-PERSISTENCE-28: LOGIN, NOINHERIT,
NOBYPASSRLS, named grants only, none on schema `auth`: accounts are reached only through the identity account doors, the SECURITY DEFINER functions of the baseline), and its tables enable and force RLS unless `db.forceRlsExemptions` names them. The
`anon`, `authenticated` and `service_role` roles of `db/bootstrap.sql` exist NOLOGIN only so migrations written for a
hosted provider apply; no door logs in as them.

A login's password is rotated on a k3s server by `starci app stack rotate-login` ([production.md](../../project/production.md) "Deploy targets"), never by a person typing or an agent holding it:
the server makes the password, sets it with `ALTER ROLE` and writes it into the named keys of the cluster's Secret; migrations write no role password.

Why: the back end stays the one authorization boundary, and forced RLS keeps a missed `WHERE` from reading another owner's
rows.

Enforced by: R214, R255 (hfs checks over the migrations).

## BE-PERSISTENCE-19 Policies, definers and configuration keep the boundary

A policy for any role but the trusted application role proves a principal predicate (`auth.uid()`, `auth.jwt()`, the request JWT claims, or a transaction setting the app declares in hfs.json `db.scopeSettings`, read directly with `current_setting` or through a SQL function whose body reads it, as an engine role entered per transaction does), a declared setting counts only in a policy whose roles are all declared scope roles (hfs.json `db.scopeRoles`, each `{ role, reason }`, created NOLOGIN NOINHERIT NOBYPASSRLS by a migration and granted only to the application role; R255 `DB_APP_ROLE`), only as `<owning column> = <setting or its function>` (hfs.json `db.scopeColumns`, default `workspace_id`), and never a constant, `IS NOT NULL`, `OR true`, a self comparison or a setting not declared. An exposed view is
`security_invoker`; a `SECURITY DEFINER` function pins `search_path` and revokes EXECUTE from public and the browser
roles. Extensions follow `ruleParams.db.extensions`; migrations write no secret or role password; destructive DDL lives
only in a `*_contract_*` migration after the code stops using the target, or in the exact objects of one migration that an
entry of hfs.json `db.destructiveRulings` names, accepted only while the same proof finds them unreferenced. A migration already
on the base unchanged is immutable, so its destructive or dynamic DDL is a known item: a fix is a new migration. An archived
migration chain keeps one baseline and is never edited. The one exception is a one-time reset an app declares in hfs.json
`db.baselineReset` (`{ baseline, ruling, date, reason }`): the declared baseline file (header `-- starci:baseline-reset <ruling>`) replaces the whole
older chain and the archive while it is not yet on the base branch; exactly one file carries the marker, no older file stays, the baseline
is that chain concatenated source by source and is judged as it (R213, R259, R431), and once it is on the base the declaration is spent. A
drop whose readers still exist waits in `db/pending/<kebab>.sql` (slot `app.db.pending`). The procedure, with its proof, is "Resetting the chain to one baseline" of
[project/production.md](../../project/production.md).

Why: a view, definer or configuration change can expose rows while the base table looks protected.

Enforced by: R214, R215, R256, R259, R213, R257 (hfs checks).

## BE-PERSISTENCE-20 Keys: `id uuid`, foreign keys named by the table they reference, every foreign key indexed

Every table an app creates in its schema has the primary key `id uuid primary key default gen_random_uuid()`; a natural key (a
claim's source and event, a window's bucket) is a unique constraint beside it, and `on conflict (<its columns>)` targets
that constraint. A one-column foreign key is named `<referenced table singular>_id` (`customer_id` to `customers`) or
`<role>_<referenced table singular>_id` (`owner_user_id`, `billing_customer_id`); a table that extends another row shares its key, its
`id` referencing that row. The singular of a table name is a fixed rule set on its last word (`categories` category, `boxes` box,
`order_items` order_item; a word in `ss`, `us` or `is` stays), and an irregular plural is the app's own map, hfs.json
`db.singulars` (`{ "people": "person" }`). Every foreign key has an index, a primary key or a unique constraint of its table whose leading
columns are its columns, in some migration of the set. A table whose key a package or a natural key fixes (a window keyed by
its bucket) is listed in hfs.json `db.keyExceptions` as `{ table, reason }`: its key shape and foreign
key names are not judged, its indexes still are. A migration already on the base unchanged is the backlog: its key findings are reported
as known items, never blocking, and every new migration is judged in full. A migration moved into its database's folder (BE-PERSISTENCE-27)
is the landed file it was: git pairs it with its old path as a rename, or its pre-move path `db/migrations/<file>` holds the same text on the
base; a moved file whose text changed is judged in full. A migration that drops, renames, changes a type or replaces a
constraint is a `*_contract_*` migration (BE-PERSISTENCE-19), and migration stamps strictly increase (R213).

Why: one key shape and one naming rule let every reader and every generated query join without looking the table up, and a foreign key
with no index turns every delete of its parent and every join into a scan.

Enforced by: R431 (`DB_PRIMARY_KEY_SHAPE`, `DB_FOREIGN_KEY_NAME`, `DB_FOREIGN_KEY_INDEX`, hfs checks over the migrations of
`db/migrations`). Known gap: the check reads the SQL migrations of `db/migrations` only, and an index a later migration drops still counts.

## BE-PERSISTENCE-27 An app names its databases in hfs.json

An app does not have a default database. Its `hfs.json` lists every database it connects to by name:

```jsonc
"databases": {
  "core":      { "schema": "public",    "apps": ["api", "mcp"] },
  "licensing": { "schema": "licensing", "apps": ["license"] }
}
```

Each name `<N>` (upper snake) owns four environment keys in every listed app: `<N>_DB_URL` (secret), `<N>_DB_SCHEMA`, `<N>_DB_POOL_MAX` (default 20) and `<N>_DB_ACQUIRE_TIMEOUT` (default 10s), declared where the environment's run or deploy reads them (the local stack processes, a compose or Swarm service's environment, the Swarm
`deploy.environment` values, settings and env files and the keys its `deploy.secrets.grants` hand the service, a helm chart's values.yaml under the
environment's value files with `services.<service>.env` and `.secretFiles[].keys`) and listed in each environment's `KEYS.md`. Known gap: a helm value file of
an environment that declares no `deploy.kind: k3s` names no chart, so R454 merges it over the one tracked chart whose values.yaml names one of its services. Migrations live in `db/migrations/<name>/` (archive `db/migrations/<name>/archive/`, pending `db/pending/<name>/`). `starci app db migrate` runs each database on its own, through its own URL, schema and ledger (`starci_migrations."<name>"`); the other db verbs take `--database <name>`, and an app with several databases names one (`DB_DATABASE_REQUIRED`). A database migrated before its app named its databases keeps its history in the one legacy ledger they shared (`supabase_migrations.schema_migrations`): `starci app db adopt --database <name>` moves the rows of that database's files into its own ledger, and `starci app stack up` does it for every declared database before it migrates. A database whose chain was applied by hand and never recorded declares `database.databases.<name>.adopt.appliedThrough: <stamp>`, and adopt records the chain through it (the hfs README's `db adopt`, "Declared history"). No `PRIMARY_DB_*` key remains.

Which role runs a migration, and why a module writes only its own schema: BE-PERSISTENCE-28.

Enforced by: R454 (`DB_DATABASES_MISSING`, `DB_MIGRATIONS_LAYOUT`, `DB_MIGRATIONS_MISSING`, `DB_ENV_KEY_MISSING`, `DB_ENV_KEY_UNDOCUMENTED`, `DB_LEGACY_PRIMARY`), R458 (`DB_MIGRATION_PUBLIC_SCHEMA`).

## BE-PERSISTENCE-28 Three database roles, one schema per module database

A deployed database is reached by three roles, and each does one job:

- **Superuser** (`postgres`): bootstrap and backup only. It creates roles, schemas and grants, and it dumps. No app and no deploy step connects as it.
- **Migrate role**: owns the module schemas (through the owner role below) and runs the DDL of `starci app db migrate` at deploy. It owns nothing outside them.
- **App role**: data rights only (`select`, `insert`, `update`, `delete`, `usage` on sequences). It never runs DDL: no `create`, `alter`, `drop`.

Each module database of hfs.json `databases` is one schema (`launch` in `launch`, `licensing` in `licensing`), and nothing of a module lives in `public`. PostgreSQL 15 and later gives nobody `CREATE` on `public`, and the migrate role does not own it, so `create table public.queue` fails at deploy with `permission denied for schema public` and the release rolls back. A migration writes schema-qualified names (`create table launch.queue`, `create index ... on launch.queue`, `launch.touch()`), never a bare name that depends on a search path. Only a database declared in `public` (the `core` of the example in BE-PERSISTENCE-27) writes `public.`.

The standard role names are `<db>_<role>`, `<db>` being the database name of hfs.json `databases`:

| role | login | does |
|---|---|---|
| `<db>_owner` | NOLOGIN | owns the schemas and the tables; nobody connects as it |
| `<db>_migrator` | LOGIN, member of `<db>_owner` | runs the migrations at deploy, after `SET ROLE <db>_owner` so every object is owned by the owner role |
| `<db>_app` | LOGIN | DML only (the app role above) |
| `<db>_readonly` | LOGIN | `select` only (reports, support, a read replica's reader) |
| `<db>_cdc` (optional) | LOGIN, REPLICATION | only when `databases.<name>.cdc` is declared: `select` on exactly the declared tables, for a change-data-capture reader such as Debezium |

Examples: `control_owner`, `control_migrator`, `control_app`, `control_readonly`; `core_owner`, `core_migrator`, `core_app`. The name tells which database and which job without opening a grant list, and ownership sits on a NOLOGIN role, so rotating, renaming or replacing a login user never moves the ownership of a table. 

**Per database, not per server.** The roles belong to a database of hfs.json `databases`, so two databases of one cluster never share a role and a grant on one never reaches the other. The names derive from the database name (dashes as underscores) by a pattern, `{db}_{kind}` by default; an app may set `db.rolePattern` (it holds `{db}` and `{kind}` once each). An app that runs under names of its own keeps them through the one documented migration path, `databases.<name>.roles`, which overrides any of the four kinds:

```json
"databases": { "billing": { "schema": "billing", "apps": ["api"], "roles": { "app": "billing_be" } } }
```

Every name is still checked (lower-case, valid, distinct, never `postgres`, `public`, `pg_*` or a platform role, and no role serves two databases). The override is the way to rename later, not a fallback: the harness never guesses a name. `db.appRole` is gone; hfs.json refuses it and names the new key.

**What each target does.**

- *Bootstrap* (`rolesBootstrapSql`, db/roles-sql.mts), run as the superuser before the first migrator connection and again at every deploy, idempotent: it creates the four roles (no SUPERUSER, CREATEDB, CREATEROLE or REPLICATION; BYPASSRLS only on the NOLOGIN owner; the app and readonly roles NOINHERIT), makes the migrator a member of the owner, gives the database's schema and the objects already in it to the owner, `REVOKE CREATE ON SCHEMA public FROM PUBLIC`, grants CONNECT, USAGE on the schema to the app and readonly roles, SELECT to the readonly role and sequence use to the app role, and creates the platform roles of the harness (runtime/scripts/hfs/platform-roles.mts) and the declared scope roles. A login role that is new gets a password generated on the server; a password the owner sealed (`database.appPassword`) is set from custody in memory and never printed. Table DML of the app role stays what the migrations grant it explicitly.
- *Dev* (`starci app stack up`): the stack's superuser only bootstraps; the migrations run as each database's migrator, the app connects as `<db>_app`. Dev passwords derive from the environment's database password, one per role.
- *Swarm* (`stack deploy`, the urgent floor, a first start): the roles bootstrap runs as the container's own superuser before the preview; every migration runs through `withLogin(target, <db>_migrator)` over the container's loopback, never as `POSTGRES_USER`. The backup stays the superuser's.
- *Owner and row level security*: tables FORCE ROW LEVEL SECURITY and only `<db>_app` has policies, so a SECURITY DEFINER function (owned by `<db>_owner`) would see no row under a NOBYPASSRLS owner. `<db>_owner` is therefore BYPASSRLS by default. It is safe because the owner is NOLOGIN: nobody authenticates as it, only definer functions and migrations under `SET ROLE <db>_owner` run with it, and the roles that touch data (`<db>_app`, `<db>_readonly`, `<db>_migrator`) stay NOBYPASSRLS.
- *Extensions*: an extension that is not trusted (`vector`, `pgmq`, `pg_cron`...) needs a superuser, so a migration never creates one. The app lists them in hfs.json, `"databases": { "core": { ..., "extensions": ["vector", "pgmq"] } }`, and the superuser bootstrap creates each with `create extension if not exists ... schema extensions` once per PostgreSQL database, before any migration (the schema `extensions` is usable by everyone, so an app role's search_path `public, extensions` finds the operators). A migration may still name a declared extension (`create extension if not exists` is then a no-op) or a trusted one (`pgcrypto`, `pg_trgm`, `uuid-ossp`, `unaccent`, ...); any other is a DB_EXTENSION_ALLOWED finding, and `db migrate` refuses a fresh database whose declared extensions are missing (`DB_SHARED_BOOTSTRAP_MISSING`).
- *CDC role*: a database that declares `"cdc": { "tables": ["orders", "<schema>.events"] }` gets `<db>_cdc` (LOGIN, REPLICATION, NOINHERIT, nothing else): CONNECT, USAGE on the schema and SELECT on exactly the declared tables, never a default privilege, so a table added later is invisible to it until declared. The bootstrap grants the tables that exist; `db migrate` grants again as the owner after it applied a migration (the bootstrap runs before the first one). The publication stays the owner's (a migration creates it). In dev, `starci app stack up` gives the role a derived password and hands compose `<NAME>_CDC_USER` and `<NAME>_CDC_PASSWORD`, so Debezium connects as it, never as `postgres`; on a server the bootstrap takes its password from `<NAME>_DB_CDC_PASSWORD`.
- *Shared objects* (`sharedBootstrapSql`, db/roles-sql.mts): `db/bootstrap.sql` (the schemas `auth`, `storage`, `extensions`, `auth.users`, the platform roles' grants) belongs to the whole PostgreSQL database, not to one module database, so a migrator never makes it: two databases in one PostgreSQL database would otherwise have the first own `auth.users` and the second fail on `alter table auth.users`. The superuser makes them once per physical database, right after the roles bootstrap of every database in it: the role `starci_shared` owns them and every declared owner is a member of it (each database's migrations still act as owner of them). `starci app db migrate` and `adopt` never run the file; a database whose history is empty and whose app ships it is refused with `DB_SHARED_BOOTSTRAP_MISSING` when they are missing, naming the step.
- *Helm and any external database*: the migrate Job (or `--db-url-env`) must connect as the database's migrator; `starci app db migrate` refuses any other login with `DB_MIGRATE_ROLE`. The chart's superuser bootstrap Job (`helm.sh/hook: pre-install,pre-upgrade`, a lower weight than the migrate Job) runs the harness verb with the ops `cli` image (`<project>/cli`), never hand-written role SQL: `starci app db bootstrap --db-url-env <SUPERUSER_URL_ENV> --database <a>,<b> --execute` (`STARCI_DB_ARMED=1`). It runs, idempotently, the roles bootstrap of every SELECTED database and the shared objects above, prints no secret, and sets each migrator's password from its own `<NAME>_DB_URL` (the app, readonly and cdc passwords from `<NAME>_DB_APP_PASSWORD`, `<NAME>_DB_READONLY_PASSWORD` and `<NAME>_DB_CDC_PASSWORD` when set). An app's databases may live on different servers: the Job selects only the databases of its server, the verb creates nothing for a database it was not given, and refuses (`DB_BOOTSTRAP_SELECTION`, `DB_BOOTSTRAP_SERVER`) when the selection is missing and the declared databases cannot be proven to share that server, or a selected one's URL names another.
- *Grants between databases* (`db/grants/<name>.sql`, slot `app.db.grants`, runtime/scripts/hfs/db-grants.mts): a migration names only the roles and objects of its own database, so the right of one database's app role to a door of another (the account doors `public.be_auth_*` of `core`, called by the app role of `identity`) is no migration's. It is a line of a grants file, one role each, in one of three forms and nothing else: `grant execute on function <schema>.<function> to <app role>;` (every signature of a SECURITY DEFINER function an active migration of another declared database creates), `grant usage on schema <schema> to <role>;` (the schema such a door lives in) and `grant select on table <schema>.<table> to <migrator role>;` (a table of a schema no declared database owns, such as an older tool's ledger). `revoke ... from <role>;` withdraws one; deleting a line withdraws nothing. The superuser applies them last: at the end of `starci app db bootstrap`, for the roles of the selected databases, and of the roles bootstrap of `stack up` and `stack deploy`, which both apply them again after their migrations. Idempotent. A role or object that does not exist yet waits (the verb prints `grant waits`), so a chart runs the verb before its migrate Job and again after it; once the owning database's ledger holds its newest migration, a missing object fails the run (`DB_GRANT_SHAPE`).
- *Readonly under forced RLS*: `<db>_readonly` holds SELECT, but under FORCE ROW LEVEL SECURITY it sees no row without a read policy. The policy rule treats the readonly role like the app role for reading: a `for select to <db>_readonly using (true)` policy (alone, or with the app role) is no DB_POLICY_TAUTOLOGY finding, while an INSERT, UPDATE, DELETE or ALL policy for it is judged like any other. The bootstrap emits no read policies: a table created later would need a migration anyway, and the migration that creates a table writes its read policy beside its other policies.
- *Every migration* runs inside a transaction that starts with `SET LOCAL ROLE <db>_owner`, so tables, functions and the ledger row belong to the owner.

R255 (`DB_ROLE_NAME`) judges the names: a migration that names a role literal that is none of its database's configured roles (a grant or policy `to`, `current_user = '...'`, `owner to`) is a finding, and so is `create role` in a migration, since roles belong to the bootstrap. Platform roles, declared scope roles, `public` and `pg_*` are not judged.

The roles, the schemas and their grants are code, never a hand step: a hook Job of the chart (`helm.sh/hook: pre-install,pre-upgrade`, a lower weight than the migrate Job) creates the roles, the module schemas (`create schema if not exists <schema> authorization <migrate role>`) and the grants of the app role (`grant usage on schema`, `alter default privileges for role <migrate role> in schema <schema> grant select, insert, update, delete on tables to <app role>`) each time, idempotently, before `migrate` runs.

Why: a bug or an injection in the app can do only what its role can, so a role that cannot run DDL turns a data leak into a smaller incident than a dropped table, and a superuser in the app turns it into the whole server. A role, schema or grant made by hand on one server is a fact no repository holds: the next fresh install lacks it and fails on the same line, and nobody can say what production really grants.

Enforced by: `DB_SHARED_BOOTSTRAP_MISSING` (migrate and adopt refuse a fresh database before the superuser step), R255 (`DB_ROLE_NAME`: role literals and `create role` in migrations; `DB_GRANT_SHAPE`: the grants files), `DB_MIGRATE_ROLE` (migrate refuses a login that is not the migrator), R458 (`DB_MIGRATION_PUBLIC_SCHEMA`: a migration of a database whose declared schema is not `public` creates or alters an object written `public.<name>`; a `grant`/`revoke ... on schema public` and a call of an extension function are fine). When a migration still fails, `starci app db migrate` and `adopt` print the `ERROR:` lines of psql with their DETAIL, HINT and LINE lines, never the NOTICE lines that precede them.

## BE-PERSISTENCE-29 A database owns one schema, and modules talk through APIs and events

Each database of hfs.json `databases` owns exactly one schema (`core` in `public`, `licensing` in `licensing`, `launch` in `launch`) and stays splittable into its own service later: database per service. A module therefore never reads or writes the tables of another database. It asks the owning module through its API (an application service or a port, BE-PERSISTENCE-9) or reacts to the owner's `@starci/bus` event (transactional outbox + inbox dedupe into a local read projection with zero cross-DB JOINs; BE-EVENT-BUS-3, BE-PERSISTENCE-11); another database's id is a plain column, never a foreign key, and its facts arrive as an event into a local copy.

In a migration of database A that means no `references b.x` foreign key, no `from b.x` or `join b.x` inside a view or a function, no trigger `on b.x`, no `insert into b.x`, no function or type of schema `b`. In the back end it means the SQL of a module of database A never names a table of schema `b`. With no cross-schema join and no cross-schema foreign key, taking a module out later is mechanical: `pg_dump --schema=<schema>` of its schema, a restore on the new server, and a new `<N>_DB_URL` for the apps that connect to it. A foreign key or a join across schemas would make that move a rewrite.

Legal across the line, because they belong to no database: the schemas the superuser bootstrap makes for every database and gives to `starci_shared` (`auth`, `storage`, `extensions`; the rule reads them from `SHARED_SCHEMAS` of db/roles-sql.mts, the bootstrap's own constant, so the two cannot drift), `pg_catalog` and `information_schema`, and every schema the app lists in `db.sharedSchemas` of hfs.json (`"db": { "sharedSchemas": ["audit"] }`), which the bootstrap file `db/bootstrap.sql` makes; a module migration never creates a shared schema (R459 flags it). `private` is not shared: an app's own migration creates it and `<db>_owner` owns it, so it belongs to that module and another module's `private.fn()` is a finding (the install fails with `permission denied for schema private`). A schema a module's migration creates is that module's. A helper function such as `set_updated_at()` is therefore written once per module, in the module's own schema (`licensing.set_updated_at()`, `launch.set_updated_at()`, `public.set_updated_at()` for a database in `public`), by that module's baseline migration; never borrowed from another module. `public` counts as another database's only when a declared database lives in it (the `core` of BE-PERSISTENCE-27); in an app whose databases all have module schemas it is nobody's. A name without a schema lands in the connection's own schema and is never judged. Comments never count, and the archive of a database (`db/migrations/<name>/archive/`) is not judged.

Enforced by: R459 (`DB_CROSS_SCHEMA_REFERENCE`, over the active migrations: foreign keys, views, functions, triggers, inserts, qualified functions and types) and R460 (`BE_CROSS_DATABASE_SQL`, heuristic: a source file of `be/src/modules/<layer>/<database>/` or `be/src/features/<kind>/<database>/`, its specs aside, whose SQL strings name a table of another declared database's schema; a module whose folder carries no database name is not judged, because hfs.json maps a database to be apps, never to modules).
