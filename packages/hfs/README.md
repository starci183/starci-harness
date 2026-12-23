# @starci/hfs

The HFS command line of a StarCi app: the one repository of a product, `<app>/` with its root (the `app.*` slots: the one `package.json`, lockfile and `node_modules`, the `hfs.json` declaration of kind `app`, CI, hooks, the `.starcistacks/` stacks and Work) and its two sides `be/` and `fe/` (slot `app.sides`). It is installed from the npm registry as the exact dependency of the CLI that runs it in-process, `starci-harness` (see [`packages/README.md`](../README.md)), which passes `main` its own version as `harness`,
and it is self-contained: `runtime/` carries the slot manifest, the canon pins, the Vietnamese why
catalog slice, the loader and the architecture machine with every file it imports, so it runs where there is no runtime
checkout. The machine loads `typescript` from the app it checks (never its own copy), so run `npm ci` first.

Every command runs at the app root. A side is judged with its folder as the root it was when products were split in two repositories (the "side view" of `scripts/hfs/slots.mts`): the root slots (`app.*`) are judged once, the `be.*` slots under `be/` and the `fe.*` slots under `fe/`, and nothing crosses sides except `sides.fe.reads` (the `be.contract.*` slots, the input of the front end's codegen). Every finding path is app-relative (`be/...`, `fe/...`).

```sh
starci app scaffold <name> [--cwd <dir>]
starci app add <api|webhook|realtime|saga|job|reactor|queue|projection|cli|table|app> <name> [--fe] [--no-types] [options] [--cwd <dir>]
starci app add connection <name> --owner <api|worker app> [--isolation database|schema] [--env-prefix <PREFIX>] [--cwd <dir>]
starci app add <block|frame|composite|branch|leaf> <name> [--shapes a,b,c] [--read <read>] [--app <fe app>] [--cwd <dir>]
starci app add <page|layout> <route> [--blocks a,b] [--tabs a,b] [--app <fe app>] [--cwd <dir>]
starci app add overlay <name> --kind modal|drawer [--form] [--app <fe app>] [--cwd <dir>]
starci app add service <dir> <name> [--inject <binding>...] [--cwd <dir>]
starci app add spec <file>.service.ts [--cwd <dir>]
starci app add image [--cwd <dir>]
starci app sync [--execute] [--cwd <dir>]
starci app check [--cwd <dir>] [--json] [--gate <hfs|format|db|secrets|wiring|types|lint|test|sonar|uiaudit|build|audit|codecov>]... [--side be|fe|packages] [--fix] [--out <sonar file>] [--fresh] [--fresh-gate <family>]... [--verdict <file>] [--coverage-from <lcov>] [--shard <i>/<n>] | check --staged | check --ratchet | check --profile [--gate <gate>] [--json]
starci app check --staged [--cwd <dir>]
starci app check --ratchet [--cwd <dir>]
starci app check --profile [--gate <gate>] [--json] [--cwd <dir>]
starci app world <up|down|status> [--stack <dir>] [--services <list>] [--k3d] [--force] [--json] [--cwd <dir>]
starci app desktop init --name <product> --identifier <reverse.dns> --origin https://<host> [--app <fe app>] [--scheme <s>]... [--allowed-origin <origin>]... [--target <os>]... [--repo <owner/name> --updater-pubkey <key>] [--cwd <dir>]
starci app desktop doctor [--json] | build [--target <os>] [--debug] [--bundles <a,b>] | dev | keygen --out <file outside the repo>
starci app slot <path> [--cwd <dir>] [--json]
starci app brand draw <shot> [--execute] [--redraw] [--json] [--cwd <dir>]
starci app emit [--cwd <dir>]
starci app db drift [--db-url-env <NAME>] [--json] [--cwd <dir>]
starci app data status --env <env> [--set <id>] [--json]
starci app data verify --env <env> --set <id> [--from <commit>] [--json]
starci app data sync --env <env> --set <id> --from <commit> [--execute] [--json]
starci app stack <prepare|up|down> --env <dev env> [--execute] | <doctor|status|verify> --env <dev env> | logs --env <dev env> --service <name> [--lines <n>]
starci app secret init [--env <dev env> [--execute]] | <set|get|unset|rename|remove|materialize|list|verify|recipients|migrate|split|audit|server-key> --env <env> ... [--cwd <dir>]
starci app ci secret set <NAME> [--from-custody] [--env <env>] [--repo <owner/name>] [--execute]
starci app audit [--omit-dev] [--level <info|low|moderate|high|critical>] [--from <report.json>] [--cwd <dir>]
```

**The dev environment in one command.** `starci app stack up --env dev --execute` brings a docker-compose environment up from its `local` block of
`.starcistacks/application-stacks.yaml` (PROJECT-STACKS-6 of `contexts/project/stacks.md`): the host table (`doctor` prints the owner-run install
step per OS for each missing prerequisite and installs nothing), the dev custody (`secret init --env dev --execute` creates the dev-only values once),
the setup commands, the compose services and their health, the environment's own database role, the migrations with a receipt (`db migrate` runs its
client tools in the database container named by `STARCI_DB_CONTAINER`, so the host needs no PostgreSQL client), the seed levels of `.starcistacks/`
with their receipts in the database (`stack/seeds.mts`, PROJECT-STACKS-12),
the declared seed commands once, the native app processes, readiness and the origins. `prepare`, `up` and `down` are dry runs until `--execute`; `down` never removes a volume. State (process ids,
logs, receipts) is under the state base (`STARCI_LOCAL_ROOT`), the opened custody under the private secrets directory outside the checkout.

`starci app add` writes every front-end unit already in the shape of the harness's `contexts/code/fe`
and `contexts/ui`, from `templates/fe/units`, with its copy in every catalog; nothing that exists is overwritten.

- `block`: its connected half (one `useQuery<Read>Swr` read folded by `slotOfSwr` and `mapSlot`, its labels and the retry)
  over its pure half of Grammar parts drawn through `SlotView`, plus `stories/blocks/<Name>.stories.tsx` (one story per drawn
  shape and the loading twin, paired for the DNA gate). `--shapes a,b,c` adds the `X_SHAPES` inventory, the `XShape` union
  and the exhaustive switch, and the connected half takes the shape from the read's `status`. The first block writes the
  app's one copy of the status owners and the shared `status` catalog namespace (FE-ERROR-1).
- `composite`, `branch`, `leaf`: one file of Grammar parts taking resolved fields. In a front end of two or more apps with
  the shared ui package these, and `SlotView`, go to that package and its barrel (R91).
- `page <route>`: `app/[locale]/<route>/{page,loading,error}.tsx`, the server page owner `<Name>Page` drawing one Grammar
  `Page` (R325) whose header carries the trail and the heading and whose body composes `--blocks` (blocks that take no input;
  else the page's empty sentence) and, with `--tabs a,b`, the page tabs in its header as link tabs (the first tab the route, each
  other one its sub-route `<route>/<tab>`, the selected tab the current path's), its loading view `<Name>LoadingPage` (the same page drawn with `isLoading`, STATE-8),
  `<Name>ErrorPage` (the page with one negative Alert), and the stories pairing the page with its loading view.
- `overlay <name> --kind modal|drawer`: `features/overlays/<Name>Overlay`, a `Dialog` or a trailing `Drawer` whose connected
  half owns its open state; its decision group puts the way out first and the commit last, always in the footer; with `--form`
  the body holds a Form with an `id` over a one-column `Grid kind="form"` and the footer's commit submits it by `form="<id>"`; stories draw it closed and open.
- `layout <segment>`: `app/[locale]/<segment>/layout.tsx` and `features/layouts/<Name>Layout`, which composes Grammar's
  `Grid kind="main-rail"`: the routed page in its primary region, `--blocks` in its rail. A frame never insets a page.

## One image per application

A new repository and each `starci app add app` workspace get a separate standalone Next.js Dockerfile under `fe/apps/<app>/`. API, worker and container CLI images live under `be/apps/<app>/`. A client CLI ships through npm. Use the repository root as the build context. `starci app add image` writes missing files only. Review the generated build inputs, then run `starci app sync` to check the image matrix. A custom Dockerfile remains project-owned.

In k3s, give each HTTP process a Deployment and its own Service. Set PORT in each workload and route hosts and paths through the declared ingress. Workers need no public port. Use Jobs for finite migrations.

A development stack that needs same-origin routing can declare the following fields on its existing Caddy ingress in `.starcistacks/dev/<stack>/infra/compose/compose.yaml`. Bind the listener to loopback, pin the image in the stack, and supply the two port variables through the service environment.

```yaml
services:
  ingress:
    x-starci-dev-proxy:
      listen: 3080
      apiPort: CORE_PORT
      appPort: APP_PORT
      paths: [/api, /api/*, /graphql]
    environment:
      CORE_PORT: "${STACK_PORT_CORE}"
      APP_PORT: "${STACK_PORT_APP}"
    configs:
      - { source: routes, target: /etc/caddy/Caddyfile }
configs:
  routes: { file: ./Caddyfile }
```

`starci app add image` writes the missing Caddyfile beside the declared Compose file. The path list selects the API and the fallback serves the frontend. An existing Caddyfile stays intact. A unit without this extension gains no proxy.

## The app standard

An app has exactly one edition (R212): the same slot manifest, rule catalog, lint canons, grammar, security rules and Docker rules
apply to every app.

`starci app scaffold <name>` creates the minimum single-api, single-Next-app product on its own PostgreSQL (`db/`,
the `db` service of its stack), its Passport identity and its S3 storage; a failed step removes the app it began instead of leaving a
partial tree. `starci app db new|migrate|dump|post-cutover --db-url-env <NAME>` drives that database (default `DATABASE_URL`).
`starci app db size` prints the bytes of every declared database as json; `db dump --passphrase-env <NAME>` writes one encrypted file that passphrase opens, and `db restore <file> --passphrase-env <NAME> [--replace] [--execute]` puts it back into the same databases, one transaction each (all three run from the migrate image: contexts/project/edition.md "An installer backs up, measures and restores through the migrate image").

The product's Work lives in `.starcistacks/`, beside the stacks: the Master Plan `master-plan.yaml` (R449), `brand/**` (slot `app.starcistacks.brand`),
`concepts/` (slot `app.starcistacks.concepts`: `README.md`, `<topic>.md`, and the records `index.yaml` and `<name>/index.yaml` of an app that still keeps
them) and, in an app that writes content, `writing/**/*.md` (slot `app.starcistacks.writing`). The three folder names are reserved, so no environment takes
one. `hfs.json` names the project and its sides. There is no per-feature Work document (`features/`) and no feature catalog (a root `index.yaml`).
An app that still has the retired Work folder beside `.starcistacks/` gets one error, whose next step is `starci app stacks migrate`: a dry run that lists
every move, `--execute` to apply it with `git mv` (`prompts/` becomes `writing/`), and a refusal of the whole run when one file cannot move.

The verbs are deliberately narrow:

- `starci app add table <name> [--fe]` adds the migration and matching back-end capability. `--fe` also adds the table's
  api feature over GraphQL (get-<singular> query, create-<singular> mutation, the GraphQL server capability on first use) and, in
  every product Next app, one operation file per operation under `modules/api/graphql` and its `useQuery*Swr` / `useMutate*Swr`
  hook under `hooks/swr/api/graphql`; never a Server Action or a database reader.
- `starci app add cli <group>` creates the optional cli app on first use, including its built-in migration and seed groups, then adds
  the requested group.
- `starci app add app <name>` adds another Next app: the app skeleton plus the shared app core
  (modules/api, auth, toast, redux, the providers and the hooks).

`starci app emit` emits the enabled back-end contract snapshots; an app generates no database types.

`starci app db drift` holds an app's TypeORM entities to the schema its migrations build (R333, `BE_ENTITY_SCHEMA_DRIFT`; `db/drift.mts`).
It loads the entity list `be/src/modules/platform/database/entities.ts` with the app's own `typescript`, `typeorm` and `pg` (its `be/tsconfig.json`
path aliases resolved) and builds TypeORM's metadata through a postgres `DataSource` with `synchronize` false that never connects. It applies
every active `db/migrations/<name>/*.sql`, each file in one transaction, to a scratch database: a throwaway
container of the image `.starcistacks/application-stacks.yaml` declares for `components.db`, or with `--db-url-env <NAME>` the database that
variable names, which must hold no relation in `public` yet (`DB_DRIFT_TARGET_NOT_EMPTY`). The database is reached as a superuser and prepared the way a deployed one is: the superuser step of `starci app db bootstrap` (the four roles of each declared database, its schema, the declared extensions, the shared objects of `db/bootstrap.sql`, the cdc role) runs first (`DB_DRIFT_BOOTSTRAP_FAILED` when it cannot), then each migration runs as `db migrate` runs it, as its database's owner. It reads the result from
`information_schema.columns` and `pg_catalog` and reports each entity column whose table or column is missing, whose type differs once
both are spelled as `format_type` names (an enum matches an enum of the name the entity gives), or whose nullability differs; a column no
entity maps is fine. Exit 0 is green, 1 is drift or a migration that does not apply to an empty database (`DB_DRIFT_MIGRATION_FAILED`),
and 2 is no verdict: a host without Docker or without the app's packages gets `DB_DRIFT_NEEDS_DATABASE` (needs a database), never a
green. An app with an entity list runs it as the `db-drift` row of `starci app check --release` and in the database step of its managed CI's
build job.

When an immutable migration repeats the bootstrap's application role attributes after its conditional role creation,
`hfs.json` can pin its original basename and byte digest in `databases.<name>.bootstrapRoleReplay` as `file` and `sha256`.
Drift and migrate check the same preamble and verify the actual role flags inside the transaction. A mismatched file,
different preamble or unexpected role attribute fails before recording the migration. The migrator retains its limited rights.

`starci app db adopt --database <name> [--env <dev env> | --db-url-env <NAME>] [--image <ref>] [--execute] [--if-pending]` gives one declared
database (hfs.json `databases`, BE-PERSISTENCE-27) a history in its own ledger `starci_migrations."<name>"` when its schema holds tables and that
ledger is empty, where `db migrate` refuses it (`DB_MIGRATE_NOT_ADOPTED`) rather than replay `db/bootstrap.sql` and the chain over existing tables
(`db/adopt.mts`). An app that declares several databases names one (`DB_DATABASE_REQUIRED`); the connection is `<N>_DB_URL`, the variable
`--db-url-env` names, or with `--env` the database of that dev environment's local stack (its custody opened in memory, psql inside the db
container, `db/local-target.mts`; `db migrate` takes `--env` too). A ledger that already holds rows is "nothing to adopt". Adoption takes one of three roads:

- **Ledger move.** A database migrated before the app named its databases holds its history in the one legacy ledger every database shared,
  `supabase_migrations.schema_migrations` (`db/ledger-move.mts`). The rows of this database's files (`db/migrations/<name>/` and its archive, by
  stamp, by the pre-move path `db/migrations/<file>` or by the source git's rename detection pairs a file with across the move, and its restamp
  sources) are recorded in its ledger in ONE transaction; nothing runs, and the rows of the other databases and the legacy table stay. A row two
  databases claim moves only where its recorded name is that database's file, else `DB_ADOPT_LEDGER_AMBIGUOUS`.
- **Baseline.** A schema another tool built (TypeORM's `synchronize`, a hosted dashboard) with no legacy row of its own is compared with the
  database's declared baseline (`database.databases.<name>.baseline` in `.starcistacks/application-stacks.yaml`; none is `DB_ADOPT_NO_BASELINE`,
  which says why the first road did not apply). It dumps the live schema (`pg_dump --schema-only --no-owner --no-acl`, the platform schemas
  `auth`, `storage`, `extensions` and `starci_migrations` left out) and the same dump of a scratch database that received `db/bootstrap.sql` and
  the baseline (a throwaway container of the app's managed db image, or `--image`), compares them as entries (type, schema, name, body) and
  REFUSES with `DB_ADOPT_SCHEMA_DIFFERS` and a list of every difference (`-` only in the database, `+` only in the baseline, `~` changed).
  `database.databases.<name>.adopt.legacyHistory: [<table>]` names the legacy history tables of the tool that built the database; they, with their
  sequence, default, constraints and indexes, and the harness-owned seed receipts table leave the compare and are listed. When the two are equal,
  `--execute` runs in ONE transaction: `db/bootstrap.sql` (idempotent), the ledger, the privileges the baseline replay holds, and the baseline
  recorded applied. The baseline never runs on that database.

- **Declared history.** A chain applied by hand (psql) to a database that has no ledger declares `database.databases.<name>.adopt.appliedThrough:
  <ts14>`, the stamp of the last migration applied; this road is taken before the baseline compare whenever it is declared. Every active migration of
  the database through that stamp is recorded in its ledger in ONE transaction; none runs and no bootstrap runs. It needs no scratch database, so it runs
  from a Kubernetes Job (a chart's migration hook). The guard reads the tables the chain leaves (`create table`, `drop table` and `alter table .. rename
  to`, comments left out): every table the recorded migrations leave must exist, none they drop or rename may remain, and none that only a later
  migration creates may exist yet; anything else is `DB_ADOPT_HISTORY_MISMATCH`, which says whether to declare an earlier or a later stamp, and records
  nothing. A stamp that names no active migration is `DB_ADOPT_THROUGH_UNKNOWN`. `db migrate` then applies the migrations after the stamp.

An empty schema is `DB_ADOPT_EMPTY` (it takes `db migrate`), green with `--if-pending`. A dry run (no `--execute`) proves the road and writes
nothing; a database off the loopback needs `STARCI_DB_ARMED=1` for `--execute`. `starci app stack up` runs `db adopt --database <name>
--execute --if-pending` for every declared database, in order, before it migrates, and stops with `STACK_LOCAL_ADOPT` naming the database and
`starci app db adopt --database <name> --env <env>` when one is refused. By hand: `starci app db adopt --database <name> --env dev` (read the
plan), the same with `--execute`, then `starci app db migrate --database <name> --env dev --execute` for what is still pending. `starci app db dump
--database <name>` dumps through that database's `<N>_DB_URL` (the whole database it lives in).

The `psql` and `pg_dump` of every `starci app db` verb run from the host when it has them. A host without them (a Windows machine) runs them from
the pinned StarCi PostgreSQL image (`DB_BASE_IMAGE`, contexts/stack/pins.yaml `postgresql`) through `docker run --rm` (`db/client-image.mts`): the connection URL is
passed in, the password only in the environment of the docker process (never an argument, a file or a log line), a `-f` file is mounted read-only, and a
database on the host's own loopback is reached as `host.docker.internal` (or on the host network on Linux). That works for a staging or production
database the host can reach, where a `docker exec` into its container cannot; `STARCI_DB_CONTAINER` keeps running the tools inside that container.

`starci app db baseline --squash --db-url-env <NAME> --stamp <ts14> [--drop-extension a,b] [--drop-pgmq-queue q1,job_*] [--seed-tables t1,t2]
[--image <ref>] [--execute]` retires the whole active chain into one baseline read from a database it is applied to, for a cutover whose
production starts on an empty database (`runtime/scripts/hfs/db-squash.mts`). The source must record exactly the active chain in its
history, and it is only read. The verb dumps the source with its privileges (`pg_dump --schema-only --no-owner`, no `-x`) and keeps the
app's schemas: it leaves out the extensions `--drop-extension` names (default `pg_net,pg_cron`; pgmq stays, the event bus), the
pgmq queues `--drop-pgmq-queue` names (a name or a `*` pattern; no match drops nothing), every function or view whose body reaches a
dropped extension's schema, an empty publication, an event trigger on a platform function, the platform's schemas and roles and the
grants naming them, and grants to the migrating role that owns every replayed object; each is listed, and a kept object naming a left-out
one is refused with both names. Object references and function bodies stay byte-identical. It writes `db/migrations/<stamp>_baseline.sql`
(the `-- starci:baseline <last archived stamp>` header, the kept extensions created where the source has them, the schema and grants, then
the kept pgmq queues and the grants on objects outside the app schemas), a marked section of `db/bootstrap.sql` (the source's app roles
with their attributes and no password, their memberships, their allowed role settings such as `search_path`, the grants on schemas the
bootstrap creates and the database-wide default privileges, none of which a per-database dump keeps; `starci app sync` judges and keeps
the rest of the file), `.starcistacks/seeds/sql/reference.sql` (the rows of `--seed-tables`, declared as the entry `reference` of the shared seed level, `insert ... on conflict do nothing` in foreign-key order with their
sequences set; a table without a primary key or unique constraint is refused) and moves the chain to `db/migrations/archive/`. Before
writing, a scratch container of the pinned StarCi PostgreSQL (or `--image`) replays bootstrap, baseline and seed (the
seed twice); the same projection read from the replay must equal the source's, or the verb refuses with the differences. Docker runs every
PostgreSQL client, so the host needs none. Without `--execute` it writes nothing.

Input bounds stay with the backend DTO: `MaxLength`, `ArrayMaxSize`, `Min` and `Max` become GraphQL `@inputBounds`
input-field directives or JSON Schema constraints on the REST operation table's DTO properties. Codegen derives
`INPUT_BOUNDS` beside GraphQL wire types and `REST_INPUT_BOUNDS` under the REST API owner's `__generated__/` directory.
Each generated module also exports `inputBoundsIssues`. Forms consume the reader and their input's bounds through the API
owner and call it from each input object's zod `superRefine`, converting every returned field path into a translated custom issue.
Nested input schemas compose their own refinement. The reader
applies changed and newly added bounds automatically; required fields, types and formats remain in zod. Conflicting GraphQL
bounds across services and undecidable backend bounds refuse generation; snapshot checks detect changed limits.
Emit contracts with matching HFS and CLI versions before codegen; unsupported bounds metadata refuses generation.

A new app ships its test world (`scaffold/test-world.mts`): the `@starci/test-world` declaration under `be/src/tests/world/`
(the dev stack's Postgres per connection, the api apps, the cli app's migration runner as the migrate step), an integration spec of
readiness over the real database and one e2e spec per api app booted over the migrated database, beside the contract spec of the
be skeleton, so `npm run test:integration`, `test:e2e` and `test:contract`, run on request only (R12), run real specs.

The brand sheet of a new app (`.starcistacks/brand/`, written once by the scaffold, never rendered by sync) carries `illustration.yaml` (the base named `illustration`) and `media.yaml`, whose `bases` start as `social-image`, `video-broll` and `presenter`, each asking for no text, letters or numbers in the pixels, with `media.md` as its explainer. A base is `{ version, text }`, or an art direction field by field (`version`, `medium`, `line`, `colour`, `texture`, `light`, `shape`, `characters`, `references`, `negative`). `starci brand draw <shot>` (the `brand` verb here) joins a base with `shots/<shot>.yaml` and prints the prompt; `--execute` has the Codex CLI of the machine draw it and writes the picture and its prompt file under `statics/` (`contexts/project/brand.md` PROJECT-BRAND-6). R437 judges each `statics/**/*.prompt.yaml` against the base it names in `basePrompt.name` (default `illustration`): the recorded version must be the base's current one and the prompt must start with its block; a name neither file defines is `HFS_BRAND_PROMPT_INVALID`.

## Creating a service

Every file of a spec-required role of `ruleParams.be.unitRoles` — a `*.service.ts`, a `*.cli.ts` of the cli feature root — owes exactly one colocated `<name>.<role>.spec.ts` (unit test standard), and any other file of a `ruleParams.be.logicRoles` role inside a `coverage: required` slot may carry one beside it. `starci app new` is the one way a service and its spec come into being together:

- `starci app add service src/modules/domain/commission commission --inject 'InjectEntityManagerOf("core")=@modules/platform/database:EntityManager' --inject InjectClock=@modules/platform/clock:Clock` writes `commission.service.ts` (the class, `@Injectable()`, the constructor with the given `@Inject*()` parameters) and `commission.service.spec.ts`. `--inject` is `<Decorator>=<module>:<Type>` for a custom `@Inject*()` decorator (its token is the UPPER_SNAKE of the name, `CLOCK` for `InjectClock`, exported from the same module; the database decorator names its database, `InjectEntityManagerOf("core")`, and its token is `entityManagerToken("core")`) or `<Class>=<module>` for a class-typed dependency. The directory must belong to a slot of the manifest that owns the file (a service lives in `src/modules/{domain,platform,integrations}/<capability>/`), and `starci app new` never overwrites.
- `starci app add spec src/modules/domain/member/member-profile.service.ts` writes only the spec of a service you wrote by hand. It reads the constructor with the repository's own TypeScript compiler API, so `npm ci` comes first.

The spec skeleton is `Test.createTestingModule({ providers: [Service, { provide: TOKEN, useValue: double }, ...] }).compile()` and `moduleRef.get(Service)`, with one provider per constructor dependency and nothing else, every double imported from `@starci/jest-preset` (the root), and one placeholder `it` per public method. The double of a token comes from `ruleParams.be.specDoubles` of the slot manifest, the table the lint law `spec-infra-double-from-kit` holds a spec to (`entityManagerToken("<db>")` -> `mockEntityManager()`, `CLOCK` -> `new FakeClock(...)`, `EVENT_BUS` -> `recordingEventBus()`, `QUEUE_OUTBOX` -> `recordingQueueOutbox()`, `CACHE` -> `fakeCache(clock)`, lock, lease, fence and hold -> `fakeLock(clock)`, ids -> `fakeIds()`, `*_OPTIONS` -> a literal to fill in, everything else and every class -> `mock<T>()`), so the skeleton satisfies the law by construction: no cast, no `new` of the service, no ambient clock. A back end only (a front end has no services); the files are written for prettier (print width 120).

`starci app check` runs ESLint once per side through the app's installed managed flat config: the backend canon on `be/`, and the universal FE canon plus the explicitly selected Grammar-family package on `fe/`; an app with root workspace packages (`packages/<name>`) has a third run from the app root through the managed root `eslint.config.mjs` that `starci app sync` renders, over `packages/<pkg>/src/**` (the universal FE canon and the Grammar family on every `.tsx` file and on the slots the project declares `lint: "fe"` in `ext/manifest.json` `packages`, the backend canon on every other file; the first slot that holds a file decides). It also reads the app's `hfs.json` and tracked paths (`git ls-files`), checks the work tree (the root rules once, the side rules per side), and runs the whole architecture machine over each side folder. HFS findings carry their why code and Vietnamese text (`modules/core/failure-codes.yaml`); ESLint findings retain their rule id and failure code.

Its own checks (`scripts/hfs/check.mts`, `scripts/hfs/rules/`; the rendered-file checks (`sync/managed.mts`) and the prettier check (`sync/format.mts`) live in `sync/` because they read the templates and the repository's own install, and reach `starci app check` as `extraFindings`; the jest / vitest preset the coverage exclusions come from and prettier are read from the repository's `node_modules`, so run `npm ci` first):

| Code | Level | Meaning |
|---|---|---|
| `HFS_SLOT_UNDECLARED` | error | a tracked path no slot owns (the nearest slot is named) |
| `HFS_SLOT_NOT_ENABLED` | error | a path in an opt-in slot `hfs.json` did not declare |
| `HFS_SLOT_AMBIGUOUS` | error | two slots own the path equally (a manifest gap) |
| `HFS_TRACKED_MUST_BE_IGNORED` | error | a tracked path in an `ignored` slot (build output, generated) |
| `HFS_FORBIDDEN_PRESENT` | error | a tracked path in a forbidden / `external` slot |
| `HFS_STARCIWORK_FORBIDDEN` | error | the retired Work folder is still in the repository, tracked or on disk: one finding, whose next step is `starci app stacks migrate` (R212, `path-findings`) |
| `HFS_SLOT_REQUIRED_MISSING` | error | a file or directory a required slot, app or instance must contain |
| `HFS_MIN_INSTANCES` | error | fewer instances of a slot than `minInstances` |
| `HFS_CANON_PIN_DRIFT` | error | a dependency not at the exact version of `knowledge/hfs/canon-pins.yaml`, or `starci-harness` not at the version of the CLI that runs the check (`runtime/scripts/hfs/canon-pins.mts`) |
| `HFS_MANAGED_FILE_DRIFT` | error | a managed file that exists but differs from its render (the `managedBy` slots: hooks, workflows, sonar, the back-end `be.tool-config` files, `app.format-config`, the `scripts` block of `app.package-manifest`, compared as parsed JSON) |
| `HFS_RULE_OFF_WITHOUT_REPLACEMENT` | error | `eslint.config.mjs`, or a front end's `stylelint.config.mjs`, differs from its managed factory render, so a rule could be off, warned or redefined in it |
| `HFS_TOOL_CONFIG_LOCAL` | error | a repository holds a tool config outside the managed set (`.eslintrc*`, `.eslintignore`, a second `eslint.config.*` or `stylelint.config.*`, another prettier or lint-staged config, or a jest config in a back end that is not the one root file), a file that defines an ESLint rule or a stylelint plugin, a tool configuration key in a `package.json` (`eslintConfig`, `stylelint`, `prettier`, `lint-staged`, `jest`), or a script that runs eslint, stylelint or prettier with a flag that swaps the configuration |
| `HFS_TS_STRICT` | error | the root `tsconfig.json` sets, lowers or adds anything but `extends` the preset (`be.json`, `next.json`), the template's `exclude` and (back end) the three `paths`; the finding names the flag |
| `HFS_EMPTY_DIR` | error | a directory with no file below it (git tracks none), outside `.git`, `node_modules` and `ignored` slots; the topmost one is reported |
| `HFS_GHOST_TREE` | error | an empty directory beside a sibling whose name is within two edits of its own (`business` / `bussiness`) |
| `HFS_UNTRACKED_ROOT_ENTRY` | error | an entry git neither tracks nor ignores (`git ls-files -o --exclude-standard`), outside an `ignored` slot |
| `HFS_PLAINTEXT_SECRET` | error | a tracked plaintext secret: an env, key or credentials file, a value the push scan refuses (never printed), or an `.enc` that is no sops envelope (R06) |
| `HFS_STACKS_SHAPE` | error | a `.starcistacks` path outside the standard shape `<env>/<stack>/...` (a sealed file outside `<env>/<stack>/secrets/`, `runtime/files/`, root `DESIGN.md` or `k8s/`; a folder directly under an environment that is no stack; the one-level layout: `STACKS_LEGACY_LAYOUT`, which names `starci app stacks migrate`), a local Sonar not owned by the host, a service still rooted at `.stacks` (R10) |
| `STACKS_LEGACY_LAYOUT` | error | the one-level layout: a folder directly under `.starcistacks/<env>/` that holds `infra`, `runtime`, `secrets`, `seeds`, `README.md` or `environment.json`, or an `environments` key that is no unit id `<env>/<stack>`; nothing reads it, and the message names `starci app stacks migrate` (PROJECT-STACKS-1) |
| `HFS_CI_MISSING_CANON` | error | `ci.yml` without a `run:` step of `starci app check --gate lint` (`npm run lint`, or `npx --no-install starci app check --gate lint`, the app's pinned copy) (R13) |
| `HFS_DEP_VERSION_SKEW` | error | a dependency at two specs across the root and workspace `package.json` files, a dependency declared at another version than the root `overrides` pin, or a nested copy of a declared dependency in `package-lock.json` (R14) |
| `HFS_CONTRACT_SNAPSHOT_DRIFT` | error | a back-end api app serving GraphQL without `be/contracts/<app>/schema.graphql` (R23); the front end reads that snapshot in place, so there is no copy to drift |
| `HFS_MCP_TOOLS_SNAPSHOT_MISSING` | error (report-only in `--env local`) | a back end whose source (`src/**`, `apps/**`, specs aside) imports `@modelcontextprotocol/sdk/server` and that commits no `contracts/<app>/<server>@<major>.tools.json` (R302, `rules/mcp-tools`) |
| `BE_TEST_TOPOLOGY` | error | a `*.test.*` file, a `testing/` folder, a second jest configuration or a `jest` key in `package.json` (R47; `int-spec`, `harness-spec`, the retired test folders and a per-lane test config are the machine's, under the same code); a file under `src/tests/` outside `world/` that imports `@nestjs/testing`, an AppModule, `NestFactory`, `testcontainers` or a docker client or calls `createTestingModule` or `.listen(`; an `overrideProvider`, `overrideGuard` or `overrideModule` call under `src/tests/` or in an integration, e2e or contract spec (`rules/test-infra-placement`) |
| `BE_SPEC_WORLD_MISSING` | error | an `*.integration-spec.ts` or `*.e2e-spec.ts` that does not import `useTestWorld` from the repository's `src/tests/world/use-test-world` and call it (R47, `rules/test-infra-placement`) |
| `BE_SPEC_PLACEMENT` | error | a `*.spec.*`, `*.test.*` or `*-spec.*` file outside the four test layers, `scripts/` and `tools/` included (R102) |
| `HFS_REPO_LOCAL_CHECK` | error | a check-named runnable file (`check-x`, `x-check`, `x_check`, `x.check`, `checks`, `checker`) in `scripts/` or `tools/`, a file of `ext/rules/project/` that ext/manifest.json `checks` does not declare, an `eslint-local-rules*` file or local eslint plugin, or a script that runs such a check (R103) |
| `HFS_NIVOOS_PACKAGE_MISSING` | error | a nivoos package hfs.json `sides.nivoos.packages` declares whose `package.json`, `tsconfig.json` or entry (default `src/<name>.package.ts`) is not tracked in `packages/<name>/` (R436) |
| `HFS_NIVOOS_UNDECLARED` | error | a root package that depends on the nivoos SDK or its CLI but hfs.json does not declare under `sides.nivoos.packages`, so the SDK authoring lint profile and the package check would not judge it (R436) |
| `HFS_NIVOOS_PACKAGE_CHECK` | error | `nivoos package check <entry> --out <out>` of a declared nivoos package failed (type errors, a seed or secrets template that differs from a fresh build) or the nivoos CLI is not installed for it; the `checks` step of `starci app check` names the package, its exit and last lines (R436) |
| `HFS_NIVOOS_SPEC_MISSING` | error | a cell (`<name>.cell.ts`) or flow (`<name>.workflow.ts`) below the src/ of a declared nivoos package with no spec beside it (`<name>.cell.spec.ts`, `<name>.flow.spec.ts` or `<name>.workflow.spec.ts`); every cell and flow of a business package has a spec, and the package is measured at the business bar (owner 2026-11-25, BE-TEST-13, R436) |
| `BE_BOOT_ENTRY_FAILED` | error | the boot entry hfs.json `sides.be.apps[].boot` declares does not compose: Nest refuses its dependency graph (a provider injects a token its module does not import, a missing export, a ring), composed with `NestFactory.createApplicationContext(root, { abortOnError: false })` and no listener, lifecycle hook or network, or the module file is missing (R448, `cache/boot-entry-check.mts`; the `checks` step of the hfs gate; BE-INJECTION-6) |
| `BE_BOOT_ENTRY_UNJUDGED` | warning | the declared boot entry failed before its wiring was judged (an import that throws, a config parser the stub `boot.env` does not satisfy): it says nothing of the wiring, and names the cause (R448) |
| `HFS_PROJECT_CHECK_FAILED` | error | a project check ext/manifest.json `checks` declares exited other than 0, or its file is missing; the `checks` step of `starci app check` names its exit and last lines (R402) |
| `HFS_LINT_SUPPRESSION_FILE` | error | an `eslint.suppressions*` file, a `lint:suppressions` script, an eslint suppress flag or a suppressions config (R104) |
| `HFS_CONCEPT_UNCATALOGUED` | error (report-only in `--env local`) | a tracked `.starcistacks/concepts/<topic>.md` no row of the catalog `.starcistacks/concepts/README.md` links, or a catalog row linking a concept that is not tracked (R433, PROJECT-WORK-7, `rules/concepts-conventions`) |
| `HFS_MASTER_PLAN_INVALID` | error | `.starcistacks/master-plan.yaml` is not YAML or breaks `starci/master-plan` (the nine layers business, tech, patterns, ui, data, testing, security, observability, domains in order, each with `decisions[]`, `reason`, `rules[]` of `{ id, kind, text, enforcedBy? }` (kind `always` or `never`) and an optional `roadmap[]`), repeats a rule id, or names in `enforcedBy` an hfs rule the catalog does not hold (R449, PROJECT-MASTER-PLAN-1, `rules/master-plan`) |
| `HFS_MASTER_PLAN_MISSING` | warning | the app root tracks no `.starcistacks/master-plan.yaml` yet; `starci app scaffold` writes the skeleton (R449) |
| `HFS_CUTOVER_DECLARATION_INVALID` | error | an `environments.<env>/<stack>.cutover` block of `.starcistacks/application-stacks.yaml` that is not `{ state: pending, reason, until: <YYYY-MM-DD>, keep?: [<member> or <member>/<KEY>] }`; an unsound block tolerates nothing and still refuses every deploy (R450, PROJECT-STACKS-20, `check-cutover`) |
| `HFS_CUTOVER_EXPIRED` | error | a pending cutover whose `until` has passed; judged on every run outside the cache, and an expired declaration tolerates nothing (R450) |
| `STACKS_SEALED_MEMBER_MISSING` | error (report-only for a unit pending its cutover) | a sealed member the declaration names (`secrets[].where`, a `deploy.secrets` member) that the unit has not sealed, or a declared key its member does not hold yet (R450, PROJECT-STACKS-20) |
| `HFS_SOPS_RECIPIENTS` | warning until `enforce` of the recipient policy is true, then error (report-only in `--env local`) | the `.sops.yaml` rule sops uses for a unit does not name exactly its set from the recipient policy (`knowledge/hfs/sops-recipients.yaml`, owned by the harness `ops/vps/recipients.yaml`): dev the harness recipient alone, a deployed unit its server key plus the server's backup and never the harness key; a stranger is named as the harness key, another server's key or an app-only identity (R451, PROJECT-STACKS-5, `rules/sops-recipients`) |
| `HFS_SOPS_RECIPIENT_UNDECLARED` | as HFS_SOPS_RECIPIENTS | a deployed unit's set cannot be resolved: no `deploy.remote.serverRecipient`, a server the policy does not declare, or a server backup not minted yet (R451) |
| `HFS_SOPS_CATCH_ALL` | as HFS_SOPS_RECIPIENTS | a `.sops.yaml` rule reaches the members of a unit the app does not declare; each unit keeps a rule of its own, `\.starcistacks[/\]<env>[/\]<stack>[/\]secrets[/\]...` (R451) |
| `HFS_SOPS_MEMBER_RECIPIENTS` | as HFS_SOPS_RECIPIENTS | a sealed member's cleartext `sops.age` recipients are not exactly its environment's set (R451) |
| `HFS_SOPS_IDENTITY_MISMATCH` | warning (`--env local` only) | the SOPS_AGE_KEY this machine would take opens no dev member: names the file it was read from, its recipient prefix and the one expected; `stack up` refuses the same as SECRET_IDENTITY_MISMATCH (R451, `secret-identity-guard`) |
| `FE_GRAPHQL_CONTRACT` | error | a front-end `.graphql` document that the back end's contract snapshot (`be/contracts/<service>/schema.graphql`) does not serve: an unknown field, argument or input field, a missing required argument, a variable of another type, or a selection that does not fit (R113) |
| `HFS_SERVICE_PLACEMENT` | error | a folder outside `be/apps/<service>/` with a `Dockerfile` or a `package.json` of its own (R163): a back-end service is a Nest app of the one repository; an agent workbench `packages/<pkg>/workbench/<app>/package.json` (exact versions, outside the workspaces) is no service |
| `HFS_IMAGE_UNPINNED` | error | in a product with more than one service, a stack component whose `image` has no tag, `latest`, a branch word or a major or minor-only tag instead of a digest or an exact version (R164) |
| `HFS_SERVICE_STACK_DECLARATION` | error | an api or worker app of a multi-service product with no `role: service` component of `application-stacks.yaml`, named after it or mapped to it by `deploy.images.<component>.app` (R165) |
| `HFS_EVENT_CONTRACT` | error | the vendored async contract: a missing or stale `be/contracts/<service>/events.json`, a `consumes.ts` entry the provider's snapshot does not declare at that version, a `compensates` naming no declared event, or a consumer queue no consumes table lists (R166) |
| `BE_ASYNC_SPEC_MISSING` | error | a consumed event no e2e spec through `useTestWorld` names, or a saga step whose spec does not also name the compensated event (R167) |
| `BE_INTEGRATION_SPEC_MISSING` | error | an integration (`src/modules/integrations/<provider>/` with `<provider>.config.ts`) without a `src/tests/integration/<provider>/*.integration-spec.ts` that registers its module through `useTestWorld({ modules })`, references its ErrorCode enum and drives an outage through the world (R112) |
| `HFS_MONO_WORKSPACES` | error | the app root `package.json` without `workspaces` exactly `["fe/apps/*", "fe/packages/*"]`, `packageManager` `npm@<version>` or a `turbo` devDependency (R143) |
| `HFS_MONO_FE_WORKSPACE` | error | an fe app `package.json` not named `@<project>/<app>`, not private, or without exactly the workspace scripts; an fe package without `build` and `typecheck`; a workspace with a `lint` script (R144) |
| `HFS_MONO_NEST_PROJECTS` | error | `be/nest-cli.json` not `monorepo: true`, its default project not an api app, or its `projects` not exactly the declared be apps (R145) |
| `HFS_MONO_WORKSPACE_DEP` | error | an fe workspace imports a package its own `package.json` does not declare, or the root `package.json` declares a workspace package (R146) |
| `BE_CLI_REQUIRED` | error | a back end with a connection or an ops command under `src/features/cli/` and no ops cli app `be/apps/cli`, an app of kind `cli` with another name, or no `be/apps/cli/Dockerfile` (R147) |
| `BE_CLI_CLIENT` | error | a client cli (kind `client-cli`) without `package` or `bin` in `hfs.json` (or another app kind with them, or two sharing one), without its feature root `be/src/features/client-cli/<app>/` (or a folder there that is no declared client cli), or whose `be/apps/<app>/package.json` or `tsconfig.build.json` is missing or differs from the declaration and the app root's pins (R397) |
| `HFS_APP_GALLERY_ROUTE_MISSING` | error (a warning in `--env local`) | a `page.tsx` route of the front end (`fe/apps/<app>/src/app`, a dynamic segment is one screen) with no `gallery/pages/<area>/<screen>/explain.md` whose front matter `route` matches it and no reasoned exclusion in `gallery/routes.json`; judged from the explain.md files alone, the shots are local evidence (R395, PROJECT-GALLERY-4) |
| `HFS_APP_GALLERY_DESIGN_MANIFEST` | error | `.starcistacks/canvas/design.json` (the design pass drawn before code) is not JSON or not its shape: `areas`, and per `<area>/<screen>` page a `status` (drafted, approved, built, matches), an https `board`, an ISO `approvedAt` from approved on and none before, `shots` of `1440` and `390` as sha256 (R395, PROJECT-GALLERY-6) |
| `HFS_APP_GALLERY_DESIGN_PAGE_MISSING` | error (a warning in `--env local`) | a built or matched design page has no `gallery/pages/<area>/<screen>/explain.md` (R395, PROJECT-GALLERY-6) |
| `HFS_APP_GALLERY_DESIGN_SHOT_MISSING` | error (a warning in `--env local`) | a built or matched design page records no sha256 of its 1440 or 390 shot, or the work tree holds shots of it without that width (R395, PROJECT-GALLERY-6) |
| `HFS_APP_GALLERY_DESIGN_SHOT_STALE` | error (a warning in `--env local`) | a drafted or approved page still records `shots` (a record older than the design), or a 1440 or 390 shot in the work tree is not the sha the manifest records (R395, PROJECT-GALLERY-6) |
| `HFS_APP_GALLERY_DESIGN_CRITIQUE_MISSING` | error for a `matches` page whose `matchedAt` is on or after 2026-11-18T00:00:00+07:00; info (listed, never failing) for an older `matches` page or one with no `matchedAt` | the page is `matches` and its `gallery/pages/<area>/<screen>/explain.md` has no non-empty section `## Phương án đã cân nhắc`, the record of the final critique's options (R395, PROJECT-GALLERY-6 item 5 and PROJECT-GALLERY-7 item 3) |
| `HFS_APP_GALLERY_DESIGN_PENDING` | info (listed, never failing) | every `pending: { reason }` screen of `design.json` (approved, not buildable yet, skipped by the UI Audit) with its reason, and a nudge to drop `pending` from a screen that has a shot in the work tree (PROJECT-GALLERY-6 item 9). An empty reason is HFS_APP_GALLERY_DESIGN_MANIFEST |
| `HFS_APP_GALLERY_BOARD_INVALID` | error | `gallery/board/board.yaml` (the design board) is not YAML or not its shape (`schema: 1`, `revision`, `approvedAt`, `tokens`, `sections` of `id`, `title`, `route`, `planned`, `states` from `default`, `needsApi`), or a section has no module `gallery/board/<area>/<screen>.tsx` (R395, PROJECT-GALLERY-9) |
| `HFS_APP_GALLERY_BOARD_ROUTE_MISSING` | error (a warning in `--env local`) | an app with a board has a `page.tsx` route with no board section whose `route` matches it and no reasoned exclusion in `gallery/routes.json` (R395, PROJECT-GALLERY-9) |
| `HFS_APP_GALLERY_BOARD_SECTION_UNMAPPED` | error (a warning in `--env local`) | a board section whose `route` the front end does not have and that is not marked `planned: true`, or one marked `planned` while its route is coded (R395, PROJECT-GALLERY-9) |
| `HFS_APP_GALLERY_SHAPE_INVALID` | error | a `gallery/shapes/<kind>s/<Name>/shape.yaml` is not YAML or not its form, two of its shapes have the same `parts`, a shape is a loading or a failed read, or its `source`, `with` or `screen` does not exist (R395, PROJECT-GALLERY-11) |
| `HFS_APP_GALLERY_SHAPE_MISSING` | error (a warning in `--env local`) | an app with `gallery/shapes/` has a folder of `components/blocks` that no block record names in `source` or `with` (R395, PROJECT-GALLERY-11) |
| `UI_REVIEW_DUE` | info (only in `--env local`, never failing) | a changed block, page, layout or overlay (its `source`, a `with` or its `shape.yaml`) whose review is missing, waiting, open, or judged another picture (PROJECT-GALLERY-12; `starci shape review`) |
| `HFS_BRAND_INVALID` | error | `.starcistacks/brand/illustration.yaml` (the brand sheet the AI images are prompted from) is not YAML or its `basePrompt` is neither `{ version: <integer from 1>, text: <non-empty> }` nor an art direction (`version`, `medium` and the fields beside it), or `.starcistacks/brand/media.yaml` is not `bases: { <kebab-case name>: <such a base> }` (R437, PROJECT-BRAND-2) |
| `HFS_BRAND_PROMPT_INVALID` | error (a warning in `--env local`) | a `statics/**/*.prompt.yaml` exists and the app has neither `.starcistacks/brand/illustration.yaml` nor `media.yaml` to prompt from (`starci app scaffold` writes the starter folder once); records no `basePrompt.version`, or one other than the current version of the base it names (the picture is drawn again); is not YAML, has no `subject`, or its `prompt` does not start with the current text of the base it names; or names a `basePrompt.name` (default `illustration`) that neither `illustration.yaml` nor `.starcistacks/brand/media.yaml` defines; the message says which (R437, PROJECT-BRAND-1, PROJECT-BRAND-2) |
| `FE_FONT_LOAD` | error | the front end's source names Google Fonts' servers; a `next/font/google` call leaves `vietnamese` out of its literal `subsets` in an app that has Vietnamese; or a page's Content-Security-Policy allows no font of its own origin while the app uses `next/font` (R464, PROJECT-BRAND-5) |
| `FE_WIRE_GENERATED` | error | a contract copy with no `codegen` script wired before `build` and `typecheck`, or generated types older than the copy (R52) |
| `FE_I18N_PLACEMENT` | error | no `next-intl`, no `src/proxy.ts`, a `middleware.ts`, a route file outside `[locale]`, no `vi.json` catalog (R59) |
| `FE_I18N_CATALOG` | error | a locale catalog lacking a key another locale has (R60) |
| `FE_I18N_LOCALE_MISSING` | error (report-only in `--env local`) | a locale the app's `defineI18n` declares (a literal list, inline or a const of the same file) with no `modules/i18n/messages/<locale>.json`, or a catalog of a locale it does not declare (R60, `rules/i18n-locales`) |
| `FE_I18N_KEYS` | error | a literal key read through `next-intl` that a locale lacks, or a catalog key no source reads (R106; the architecture machine) |
| `FE_NO_TESTS` | error | a front end holds a `*.spec.*`, `*.test.*` or `*-spec.*` file, an `e2e/`, `__tests__/`, `__mocks__/` or `test-support/` directory, a vitest, Playwright, jest or Cypress file, a test script, or a test dependency in a `package.json`; no exception (R97; `scripts/hfs/rules/fe-no-tests.mts`) |
| `HFS_GITIGNORE_BLOCK_DRIFT` | error | the managed `.gitignore` block differs from its render (R04; `sync/managed.mts`) |
| `AUDIT_HIGH` | error | `starci app audit` (the CI step `production dependency audit` and the pre-push parity) found an advisory at or above the level that no active exception covers (R269; `audit/judge.mts`) |
| `AUDIT_EXCEPTION_INVALID` | error | `.starcistacks/security/audit-exceptions.yaml` is not a list, or an entry lacks an exact GHSA `advisory`, an exact `package`, a non-empty `via`, a `reason`, an `approvedBy`, or a zoned ISO `approvedAt` and `expires` (PROJECT-LINT-5) |
| `AUDIT_EXCEPTION_EXPIRED` | error | an exception whose `expires` is not after now |
| `AUDIT_EXCEPTION_TOO_LONG` | error | an exception whose `expires` is more than 14 days after `approvedAt` |
| `AUDIT_EXCEPTION_FIX_AVAILABLE` | error | npm reports a fix for the package of an exception: upgrade and remove it |
| `AUDIT_EXCEPTION_UNUSED` | error | an exception that matches no finding at or above the level: remove it |
| `AUDIT_EXCEPTION_ACTIVE` | report only | an exception that exempted a finding, printed on every run with advisory, package, via, reason, approvedBy, expires and days left |
| `AUDIT_REPORT_UNREADABLE` | error | `npm audit --json` printed no report (registry unreachable, npm error) |
| `HFS_SONAR_CONFIG` | error | `sonar-project.properties` differs from its render: no `sonar.host.url`, the ESLint report and HFS import paths, the `sonar.exclusions` of the installed jest preset, the be lcov import with the coverage scope the slot manifest derives as the only coverage scope (R11; `sync/managed.mts`); or the stack declaration names another quality gate than the one of `knowledge/sonar-gate.yaml` |
| `HFS_FORMAT` | error | a tracked file the repository's own prettier would change (R19; `sync/format.mts`, run in batches by the format family) |
| `HFS_FORMAT_TOOL_MISSING` | refusal (exit 2) | prettier is not installed in the repository; the format check is never skipped |

The managed files are judged by `sync/managed.mts` and `sync/ts-strict.mts` (the package renders the templates; the runtime copy does not). The list of managed
files is the `managedBy` slots of `slots.yaml`; `starci app sync --execute` renders them and `starci app check` compares them, so a hand edit and a forgotten `sync` are the same finding.
`starci app sync --execute` never leaves the app uncompilable (`sync/compile-guard.mts`): before it writes a managed TypeScript source or deletes a retired one, the side's own TypeScript compiles the app with those writes over the disk, and a managed group (`managedBy`) whose writes add a type error, in its own files or in an app file that imports one, is held whole: `HFS_SYNC_GROUP_HELD` (exit 1) names the group, its files and the errors (the names the render reads that the app does not provide yet, or the names it drops that the app still imports), and the rest of the render is written. The held files stay `HFS_SYNC_DRIFT` until the app provides what the render reads and sync runs again; a side whose TypeScript is not installed is written and named in a notice.
Each finding is reported once: the managed ESLint and stylelint factory configs under R17, `tsconfig.json` under R22 when it names a flag, a workflow or hook that lost a canon step under R13 (or R19 for the format step), everything else under R05.
The root and both sides are rendered by the one mechanism. The root: the `scripts` block of `app.package-manifest` (`dev:be`, `dev:fe`, `build:be`, `build:fe`, `start:<app>`, `lint`, `lint:fix`, `test`, `test:integration`, `test:e2e`, `test:contract`, `test:world`, `codegen`, `contract:emit`, `migrate`, `typecheck`, ...; a be script runs from `be/`, where its tsconfig and jest configuration are), `app.format-config`, `app.hooks`, the CI slots (`app.ci`, `app.ci-e2e`, `app.ci-images`), `app.quality-config` and the managed block of `app.git-meta`. A side: its `be.tool-config` or `fe.tool-config` slot — the side's tsconfig (resolving `@starci/tsconfig` from the root `node_modules`) and its managed ESLint factory config, the back end's build tsconfig, tests tsconfig and jest configuration, the front end's stylelint configuration. `lint` is `starci app check --gate lint`: ESLint over each side with its canon and stylelint over fe; `lint:fix` is the same with `--fix`. The front end has no test script, no test configuration and no e2e or coverage file: it has no tests, and `FE_NO_TESTS` (R97) refuses any spec, e2e file, test tool or test script under `fe/`. `turbo.json` stays the app's own
(slot `app.task-graph`): it carries the task graph, which no preset can render.

The architecture machine (`scripts/hfs/architecture.mts` of the runtime, the same code bundled here): tiers and import
direction, owner public API, cycles, module registration and composition, clones, dead exports, required files,
the source-shape, contract-form and front-end rules, and the repository-tree rules. Each violation and each error is one
finding under the machine's own rule id (`BE_TIER_DIRECTION`, `HFS_UNUSED_EXPORT`, `ARCH_OWNER_EXPORT_BYPASS`, ...). A
repository without `typescript` installed fails with `ARCH_TYPESCRIPT_MISSING`; the check never passes because it could not run.

With no selector `starci app check` is a whole run: every family diff-only against the committed cache `.starcistacks/cache/` (contexts/project/check-cache.md),
the CI-parity families (`build`, `audit`) and CI's coverage step, then the cache verdict; it writes what it judged back, and the result equals a full run's.
A committed cache that run changed or a tree holding uncommitted cache files is `HFS_CHECK_CACHE_UNWARMED`: info, never red, because the run computed and wrote the records (only the
managed pre-push hook's run, `STARCI_PUSH_GATE=1`, refuses a push for it, and `starci app push` commits the records before it); a host that cannot write a portable cache is
`HFS_CHECK_CACHE_UNPORTABLE`. `--fresh` is the escape hatch for a broken or suspect cache: it ignores the records, recomputes the selected families (all when none
is selected) from scratch and writes the refreshed records; never routine. Repeat `--gate <name>` to run those gates alone (a job selector of the managed CI): `hfs`,
`format`, `db`, `secrets`, `wiring`, `types`, `lint`, `test`, `sonar`, `codecov`, `build` and `audit`. `sonar` and `codecov` dispatch to the same combined prediction family
and execute it once, so twelve public names retain eleven families. Predictions remain diagnostics. A whole run also runs the app's CI sonar job against its own Sonar server (`cache/sonar-scan-family.mts`, R386: the app's
`sonar-project.properties`, the token from its sealed secrets, the quality gate the server holds for the project, as a `local/<user>` branch or the derived project
`<projectKey>-local`; a scanner failure or red gate is an error, a missing token, server or permission the warning `CI_PARITY_SONAR_SKIPPED`); Codecov uploads keep their
existing ownership and verdicts. `app check --staged` remains the separate pre-commit guard. Each family prints `<family>: <full|diff> (<reason>), checked n, reused n;
findings n new, n known, n fixed`. Progress goes to stderr (`--quiet` silences it). The release is `app check --release` (`app release gate` is its deprecated
spelling, which prints the rename): it reuses the committed cache while the newest `cache-verify.yml` (`app check --fresh`) is green, and a red or unreadable one
(`HFS_CHECK_CACHE_VERIFY_LOCKED`) or an explicit `--fresh` runs its `app-check` row as `--fresh` instead of refusing, except that a red verify whose shard verdicts (`--verdict`, uploaded by each shard) show it red only because some
families' checks failed, with no forged or rewritten record, reuses every other family and runs those with `--fresh-gate <family>`; `--full` no longer means fresh. The release check judges once, in its `app-check` row: the rows that command covers (`audit`, `format-check`, `typecheck`,
`build-be`, `build-fe`, `lint`, `db-lint`, `test`, `db-drift` under their default commands) run nothing and take its verdict for the same sha (the L4 record entry has `reused` and `reusedFrom`; `db-drift` runs when
`app check` had no database, `CI_PARITY_DB_SKIPPED`), a red `app-check` row stops the gate, and what is left (the world layers, an app's own rows, Sonar on the main project, the record and the tag) runs, a heavy command
through the governor the CLI hands in (`stackIo.heavy`, kind `test` or `build`) and never as a raw child. Contract: [contexts/project/check-cache.md](../../contexts/project/check-cache.md) "The operating procedure" and "The release".

Every run is under the branch profile of the branch it judges (`branches` of `.starcistacks/application-stacks.yaml`, the harness's
contexts/project/lint.md PROJECT-LINT-2): on a profile branch such as `dev` a gate set to `report` runs and records but its findings are marked
report-only and never count, a gate set to `off` does not run, and each prints one notice. A key may be a branch pattern such as `ui/*` (a literal first segment, `*` any characters but `/`, never `release/`), which covers the feature branches merging into `dev`; a branch takes its own entry, else every matching pattern at the stricter mode per gate, and a pattern that matches the default branch is refused. Only `lint`, `sonar` and `codecov` may be lowered, never
on the default branch (`HFS_BRANCH_PROFILE_INVALID`); a pull request into main runs the full gate. Where lint reports, the lint ratchet refuses a
commit that adds lint findings to a file it touches (`LINT_RATCHET_RAISED`): over the commits since the base in the lint family, and over the staged
files against HEAD with `app check --ratchet`, which the managed pre-commit hook runs in place of the staged eslint and stylelint on such a branch.
`app check --profile` prints the profile; with one `--gate` it prints that gate's mode alone.

A project adds its own laws in its `ext/` folder at the app root (the harness's contexts/project/lint.md PROJECT-LINT-3), declared in `ext/manifest.json` (`starci/project-ext`): `starci app check` runs the machine rules of `ext/rules/hfs/` as hfs findings under each rule's own code and the project programs of `ext/rules/project/` as its `checks` step (`HFS_PROJECT_CHECK_FAILED`, R402), the canon ESLint factories load the rules of `ext/rules/eslint/`, and an extension that declares what is not there, or tries anything but adding a rule, is refused whole (`HFS_EXT_INVALID`, R381). The manifest also declares the slots of a root package (`packages["packages/<name>"]`), which hold its tree like the side slots (R382), and its coverage follows the slots: the coverage bar (BE-TEST-13) but its barrels, type files and the slots that opt out with a reason.

**Extension API.** `PROJECT_EXT_API` of `runtime/scripts/lib/project-ext.mts` is the version a manifest targets with `api`; it is 1. API 1 is the manifest keys `schema`, `api`, `rules`, `checks`, `packages` and `secretTargets` (a list of `{ id, why, root, environments, recipients, under?, depth? }`, added without a new API number: it is optional); a rule's `id`, `code`, `severity`, `doc`, `appliesTo` and exactly one of `hfs` (`rules/hfs/<name>.mts` relative to `ext/`) and `lint` (`{ tool: "eslint", file }`, `rules/eslint/<name>.mts` relative to `ext/`); an hfs rule's default export `(context) => findings` with `context` `{ api, repoRoot, files, read }` and a finding `{ path, message, line?, column? }`; a lint rule's default export, an ESLint rule; a check's `{ id, run, why, reads?, refs? }` and its exit code (0 is green). A program uses `ext/rules/project/<id>.mts` relative to the app root. API 1 also reads existing manifests that resolve rules under `ext/hfs/` or `ext/lint/` and programs under `ext/hfs/project/` or `ext/checks/`. The loader never imports it as a rule. Only tracked `reads` with all optional `refs` resolved permit reuse. A breaking change to any of them raises the number, and a manifest that targets another number is refused `HFS_EXT_API_MISMATCH` with the project named, until its `ext/` is updated.

Exit codes: 0 clean, 1 an error finding, 2 a tool could not run or a refusal (not a Git work tree, bad flag). `starci app check` writes only `.starcistacks/cache/` (and `--out`'s file; `--fix` lets ESLint and stylelint fix in place).

## Secrets

`starci app stacks migrate` moves an app from the one-level layout to `.starcistacks/<env>/<stack>/` (environment dev, staging or prod; PROJECT-STACKS-1). It is a dry run until `--execute`: `--map <old>=<env>/<stack>` (repeatable) says where each old environment goes, `--placeholder <stack>` makes `.gitkeep` placeholders for stacks not built yet. `--execute` moves with `git mv`, rewrites `application-stacks.yaml` (`stacks:` and the unit keys), the `.sops.yaml` path rules and every reference to the old paths, keeps sealed files byte-identical and never decrypts them, and lists, by name only, the GitHub Environment secrets each renamed environment must get again (a GitHub Environment is `<env>-<stack>`, and renaming one drops its secrets).

`starci app secret` keeps an app's sealed members (the standard is the harness's PROJECT-STACKS-5): one per provider,
`.starcistacks/<env>/<stack>/secrets/<provider>.enc.yaml`, sops YAML whose values keep every byte (`runtime/scripts/lib/sealed-member.mts` names it). `set --env <env>/<stack> <provider> <KEY> [KEY ...]`
seals every named key in one sops write (`runtime/scripts/hfs/secret.mts`): on a terminal it prompts `<KEY>: ` for each with
masked input (one `*` per character; a paste, backspace, Enter, Ctrl+C to cancel with nothing written), redirected stdin gives
one key its whole text or several one `KEY=value` line each, `--from-file KEY=path` reads a key byte for byte
(`secret-prompt.mts`), and `--generate <bytes>` makes a random value per key. Keys declared by exact service credential
references stay with that consumer; other keys are declared in the environment's `secrets:` of a compose environment
(`declareKeys`, `secret-standard.mts`), while a swarm environment's are named to wire by hand.
A member is sealed to its environment's rule of the managed `.sops.yaml`; `recipients --env <env> [--add|--remove <age1...|owner>]`
rewrites that rule (`environmentRecipients`, `secret-init.mts`), and `init` takes the owner's identity as the app's recipient.
Re-sealing a member whose every key the set replaces needs no age identity; adding a key to one does, and the identity is found
by itself (`decryptionIdentity`, the one lookup every decrypt of a member uses: secret, stack, release, db): SOPS_AGE_KEY or SOPS_AGE_KEY_FILE of the environment, else of the app's git-ignored
`.claude/secret.env`, else of its main checkout's when the app is a git worktree, else the `hostIdentity` the harness CLI passes
(its own secret.env), else the sops `keys.txt`; with none, the verb refuses before asking for a value, naming every place it
looked and the one line that fixes it. `audit [--env <env>]` names every deviation and exits 1; `migrate --env <env> <member> [--to
<provider>]` and `split --env <env> <member>` repair them, dry runs until `--execute` (`secret-standard.mts`). `server-key --env <env>` makes
the deploy server's own age identity on the server through the deploy's transport and seals the environment to it beside the
owner key, `--rotate` replaces it, `--backup` is refused (the server key is never copied into a repository; its break-glass
backup lives only in the harness repository's break-glass environment) (`stack/server-key.mts`). No output carries a value
except `get --reveal`.

## Sonar

The product's `.starcistacks/application-stacks.yaml` holds its connection profile: provider, local/hosted mode, public
URL and `projects` entries. Each stored username, password, private URL or token has a separate `credentials[]` reference
to its actual sealed member and `key`; a private endpoint uses `host.fromCredential`. A project analysis reference has
`project: <projects[].key>`, independently of its reference `id`. Operator/admin login keys live in a separate authority
member and are never selected implicitly by analysis or CI. Change the declared connection profile when moving to a
hosted/cloud server; usernames, passwords and tokens remain sealed.

The CI execution copy is explicit: `services.sonar.ci.secrets: [{name: <CI_NAME>, credential: <analysis-id>}]`, with
`ci.token: <CI_NAME>` and the name/scope declared in the top-level `ci.secrets`. Declare the exact product credential
first, seal it with `starci app secret set --env <declared-env> <provider> <KEY>`, then run
`starci app ci secret set <CI_NAME> --from-custody` to inspect the plan and add `--execute` to stream its selected value
to the CI provider. A dry run decrypts no credential, reads no stdin and reaches no remote. Custody input uses terminal or
closed/null stdin; a competing pipe/file channel, even empty, is refused without reading it. A private endpoint has its
own explicit secret-copy link selected by `ci.hostVar`; public endpoint selectors read CI variables. The native local release opens
the selected product token through the common SOPS identity loader in memory and passes it only to the scanner child.
Missing, ambiguous, unopenable, wrong-project or runtime-granted custody is a failure, with no host/global fallback.
Analysis never creates a project, replaces its history or rotates a token. OIDC Codecov keeps no synthetic token member.

One mechanism for both sides: every finding of the canon is imported into Sonar, and the quality gate
fails while any is open. Nothing is configured per app; the pieces are managed files (`starci app sync`) and this package.

One entry, one report, one file: `npm run lint` is `starci app check --gate lint`; `starci app check --gate lint --out reports/lint.sonar.json` writes the ONE Sonar file, read through `sonar.externalIssuesReportPaths`. It carries three engines: `starci-hfs` (the repository findings, rule id = the finding code), `eslint` (the BE canon, universal FE canon and selected Grammar-family plugin, rule id = the ESLint rule) and `stylelint` over fe (rule id = the stylelint rule). The lint gate runs each side's ESLint config once, through the cache; `--side be|fe` limits it to one side, `--fix` runs ESLint and stylelint with `--fix` first (refused without `--gate lint`), and the findings the other gates selected join the same document. The exit code is 0 clean, 1 findings, 2 a tool could not run (a missing ESLint install is never a pass).

`--out` writes the findings as a Generic Issue Import document (SonarQube 10.3+ format: `{ rules, issues }`) before the verdict, so a
failing lint still leaves its report. A rule's name and description are the catalog's English title and Vietnamese title, meaning and next step;
impacts are HIGH (maintainability). `info` findings (the soft-size backlog) are report-only and not imported. The output is sorted, so two runs
over one tree are byte-identical. Sonar drops an issue on a file it does not index (a tracked source file or stylesheet under `sonar.sources`), so the ONE placement rule of the three engines files a finding on
any other path (hfs.json, a workflow, a config file, `e2e/`, a package the sources do not list) and a finding with no path on the first source file, its message starting with the real path.
Sonar's own ESLint import (`sonar.eslint.reportPaths`) is not used: it drops those issues silently. `sonar.sources` lists the back end's app and shared-source roots (the `be.app.*` and `be.*` source slots) and the front end's apps (the `fe.app.*` slots, plus `repo.packages` when the front end opts into an `fe.package.*` package); `sonar.tests` is the back end's.

The managed `sonar-project.properties` carries `sonar.externalIssuesReportPaths` (`reports/lint.sonar.json` only) and no `sonar.host.url` (the host is
`SONAR_HOST_URL`); the managed CI workflow produces the report and runs the scan and the gate action with `!cancelled()`, so a failed lint step still
reaches Sonar while the job stays failed. There is no `continue-on-error`. CI runs `starci app check --gate lint --side <side> --out reports/lint.<side>.sonar.json` per side and merges the reports into `reports/lint.sonar.json`, before the scan. The duplicate-block threshold (`ruleParams.<side>.duplicateBlock`) has no Sonar property for TypeScript (SonarJS detects
clones with its own token rule), so the machine enforces it (R21) and its findings are imported like every other.

The gate is `knowledge/sonar-gate.yaml`, the one declaration: the new-code conditions (coverage 100, duplication, issues of every severity, hotspots) and an `overall` part (coverage 100, 0 open issues on the whole code,
every hotspot reviewed, duplicated lines density, cognitive complexity through the S3776 rule). A SonarQube gate condition cannot filter by engine, so the condition counts every
open issue, imported or native; that is stricter than the three imports alone and is intended. `starci app check` reports `HFS_SONAR_CONFIG` (R11) when the
properties file is not its render or the stack declaration names another gate. R20 and R21 have their Sonar enforcers as conditions of that file.

Coverage is the logic of `be/src/modules/**`, from one derivation. `scripts/hfs/coverage-scope.mts` derives the measured files once from the slot manifest — every `<name>.<role>.ts` of a `ruleParams.be.logicRoles` role inside a slot whose `coverage` is `required` — and `starci app sync` renders it into the three files that state it (R204 `HFS_COVERAGE_SCOPE_DRIFT`): `be/jest.config.js` as `starciJestConfig({ coverage: { roots, roles, files, excludes, perFile } })`, the `sonar.coverage.exclusions` line of `sonar-project.properties` and `codecov.yml`. The managed `test` script is `jest --selectProjects unit --coverage`: it fails below the per-file floor on the measured files and writes `be/coverage/lcov.info` (the jest preset's lcov reporter). The managed `sonar-project.properties` imports that report (`sonar.javascript.lcov.reportPaths=be/coverage/lcov.info`) with `sonar.coverage.exclusions` set to the complement of the measured files (SonarQube has no coverage inclusions) and no other coverage key, so the feature tier, declaration files, tests and `fe/` are never coverage targets. The bar is the owner's coverage tiers (owner 2026-11-25, BE-TEST-13), every number in `knowledge/sonar-gate.yaml` (`coverageBar`): the managed `codecov.yml` holds the measured roots as a ratchet on the project (`target: auto`, threshold 0) and at the patch bar (80) on the patch, one `tier-<letter>` component per tier at the tier's lines bar (the modules hfs.json `sides.be.coverageTiers` puts in it, the default tier B the rest; `scripts/hfs/coverage-tiers.mts`), and one component per service app, one `platform` and one per root package at the patch bar; the managed CI workflow uploads the lcov with `codecov/codecov-action` after the unit run. R273 (`starci app check --coverage-from <lcov>`) holds every measured file to the per-file floor (50) and every tier to its lines and branches bar. The runtime judges the coverage per file: `sonar-local.mjs scan` holds every measured file a slice touched at the per-file floor, and `sonar-local.mjs dashboard` fails a project unless every measured file reaches it.

The upload authenticates with GitHub's OIDC token: the managed `ci.yml` job has `permissions: id-token: write` and the `codecov/codecov-action@v5` step has `use_oidc: true`, so there is no repository secret and no step that skips silently when one is missing (rule CI_UPLOAD_NOT_SILENT). The owner activates the repository on Codecov once.

## Maintaining the bundle

`runtime/` holds the slot loader files, the pins, the import closure of `scripts/hfs/check.mts` and
`scripts/hfs/architecture.mts`, and the catalog slice of every code `starci app check` can emit. It is committed source of
this package, edited in place ([packages/README.md](../README.md) says how the bundled copies move together). Bump
`version` here and in the pin when the behaviour changes.

## Serving knowledge to other packages

`package.json` `exports` opens `./runtime/*`, so a package that needs a runtime file resolves it from the installed copy
(`import.meta.resolve("@starci/hfs/runtime/knowledge/hfs/slots.yaml")`), never from the product repository or a link path.
`@starci/eslint-canon-be` does this and lists `@starci/hfs` in `dependencies` at the exact version.
