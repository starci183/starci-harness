# Data: seeds, copies, stores and the migration chain

The data an app runs on and must not lose: the seed levels of a stack, the copies, the stores that are kept, the moves of
runtime names and of a Postgres major, and the reshaping of the migration chain. How a table is written is
[code/be/persistence.md](../code/be/persistence.md); the stack that holds the data is [stacks.md](stacks.md).

## PROJECT-STACKS-12 Seed data lives in the seed levels of the stack

The data an app seeds lives in two levels of `.starcistacks/`, tracked, one structure at each level:

- `.starcistacks/seeds/`, the shared level, applied in every environment and first: plans, the first-party catalogue, module definitions.
- `.starcistacks/<env>/<stack>/seeds/`, applied in that unit only, after the shared level: synthetic accounts, sample workspaces and demo
  data in a dev unit, a prod unit's initial configuration in its own; the business's own records never, they live in the data
  copies (PROJECT-STACKS-13). `<env>/<stack>` is a unit `application-stacks.yaml` declares,
  exactly as declared; `seeds` and `cache` are no environment names.

Each level is a manifest, `seeds.yaml` (schema `starci/seeds`), and the folders `sql/`, `data/` and `files/`. The manifest lists every file
of those folders, one entry each `{ id, kind, path, target, mode, after?, schema?, reason?, probe? }` (`packages/hfs/runtime/scripts/hfs/stack-seeds-config.mts`):

- `kind: sql`: idempotent DML (`insert ... on conflict`, an upsert) on the database `target` names; never a statement that changes the schema
  or its grants, which is a migration's (BE-PERSISTENCE-1).
- `kind: data`: a JSON or YAML document, or a folder of them, that the app command `target` (an argv list) loads; it validates against the
  JSON schema the app declares at `schema` (app-root relative). The app owns the meaning, the harness the order, the receipt and the validation.
- `kind: test-account`: the one data entry of an environment's level that declares a test account (its owner login, a test workspace and
  the product's own connector test credentials, never a customer's), with the `reason` it exists; the shared level declares none.
- `kind: files`: assets for the bucket `target` names, each keyed by its path.
- `mode` says how an entry learns that its target drifted: `once` applies it a single time; `upsert` (the default for an expensive seed)
  again whenever its content hash changes, or, when it declares a `probe` (the argv of an app command that exits non-zero on drift, given
  the input the entry's command gets), whenever the probe finds drift the hash cannot see; `always` on every run, for an idempotent, cheap
  command that answers `unchanged` or `restored` on its last output line. A files entry takes neither `always` nor a probe, and a probe
  belongs to an upsert entry only. `after` names the entries of the level, or of the shared level, it follows. The apply order is the migrations, then the shared level, then the environment's, each in manifest order
  with `after` respected.

A seed never holds a secret. A document names one as a reference, `{ "secret": "seeds-<name>" }`, to a member sealed for that environment
at `.starcistacks/<env>/<stack>/secrets/seeds-<name>.enc.yaml` with the environment's own recipients (PROJECT-STACKS-5); the shared level's
references need the member in every environment. The test account's login password is such a member too: the seed sets it, nobody types
it. Identities are synthetic (`HFS_SEED_PII`), and a level a prod unit applies (the shared level, and the level of every
environment that is not docker-compose) holds no test data (no example.test identity, no uat- or test- prefix) but in its one
test-account entry.

A new app is scaffolded with the three levels, each an empty manifest and a `.gitkeep` in each kind folder. `starci app db baseline --squash --seed-tables` writes its reference rows as the shared entry `reference`.

Why: one structure per level puts seed data beside the environment that applies it, keeps it apart from schema and custody, and lets the
harness order, validate and judge every seed while the app keeps what the data means.

**The seed step** (`packages/hfs/stack/seeds.mts`) applies both levels on the database the migrations ran on, under their role. It keeps
its receipts in that database, `public.starci_seed_receipts` (scope, id, content hash, the referenced members with a digest of their
values, environment, the outcome of the last run, time), a table the step creates and no app migration owns: a `once` entry with a receipt
never runs again, an `upsert` entry runs again when its content or a referenced secret changed or its probe exits non-zero (the probe
alone never touches the receipt), an `always` entry runs every time, and a rerun with nothing changed and no drift applies nothing. The
outcome is what the command answered on its last output line, `unchanged` or `restored`, else `applied`; the rest of its output is
withheld, never printed or stored. A `sql`
entry runs in one transaction with its receipt. A `data` or `test-account` entry validates its documents, opens each secret reference in
memory with the environment's age identity and hands the resolved documents to its app command on stdin; no opened value reaches a file,
argv, a log or a receipt, and a failing command's or probe's output is withheld except its error lines, redacted (`STACK_SEED_COMMAND`, `STACK_SEED_PROBE` for a probe that cannot run; PROJECT-STACKS-16). A `files` entry is validated only: the harness has no
object-storage client, so the upload stays the app's. `starci app stack up` runs the step after the migrations; a deploy, urgent or not, runs it after
convergence (so a data command is the new release's), its app commands and probes in a task of the jobs service, and its dry run
names every entry, each applied unless its receipt holds; a dry run runs no probe. On k3s the step is the same (`packages/hfs/stack/k3s-seed.mts`), between
`helm upgrade` and the checks, and alone as `starci app stack seed --env <env>/<stack> [--execute]`: the environment declares
`deploy.k3s.seed: {cronJob, database, memory?}`, the receipts are read and written by psql inside the pod of the StatefulSet `database`, and the app
commands run in one pod made from the template of the CronJob `cronJob`, deleted at the end. What is loaded is read where the verb runs and
streamed on stdin, so the server holds no repository credential. A pinned standard there is read back through its doors before its receipt is
written (`STACK_SEED_NOT_APPLIED`); a failed seed is a failed check of the deploy. An environment that loads a pinned standard without the declaration
is refused by the preflight and the deploy (`STACK_K3S_SEED_UNDECLARED`); seed entries alone are reported as not applied. The scaffold's `cli seed run` still applies the `sql/` folders of the shared level and then
the environment's for a manual run.

Enforced by: R375 (`seeds-shape`: `HFS_SEEDS_SHAPE`), R06
(a plaintext secret on any tracked line), R259 (`HFS_SEED_PII` over the SQL and the JSON and YAML data), R332 (no SQL under `db/` but
migrations, the archive and the bootstrap); the scaffold by `hfs-seeds-shape.spec.mts`,
the seed step by `stack-seeds.spec.mts`, `stack-local.spec.mts` and, on k3s, `stack-k3s-seed.spec.mts`.

## PROJECT-STACKS-13 Data lives in seed copies: a standard is how a thing is born, a backup is what it became

A project keeps data outside its code in **seed copies**, of exactly two kinds, which share one model (PROJECT-STACKS-14), one layout
and one driver and differ only in who writes them, when they are read and their name:

| kind | what it is | written by | read by | sealed | repository |
|---|---|---|---|---|---|
| `seed-standard` | how an environment is born: curated reference and foundation data | a person (reviewed, committed, pinned by commit) | the bring-up's seed step, ONCE (PROJECT-STACKS-12 receipts) | never: plain, readable, diffable | `<name>-seed-standard` |
| `seed-backup` | the snapshot of what one environment has become | only that environment's scheduled backup job | only an explicit `starci app data sync` into the SAME environment; never a bring-up | always, to that environment's recipients | `<name>-seed-backup-<label>` (`<label>` = the unit's short name, else its slug `<env>-<stack>`) |

**The naming law.** A copy repository is `<name>-seed-standard` or `<name>-seed-backup-<label>`, private, where `<name>` is the
project `hfs.json` names or a name the project's own extension defines, and `<label>` the label of a unit `application-stacks.yaml` declares:
the `short` the unit declares (lowercase kebab, at most 12 characters, unique across the units), else its slug `<env>-<stack>`; `{env}` in a repository
template becomes that label (a unit `prod/control` with `short: prod` keeps `<name>-seed-backup-prod`). The names stay literal: the harness
never shortens or renames one. The suffix states the kind and the manifest's `purpose` agrees with it. One unit's backup is one repository: its readers are the
holders of that unit's identity, a host of another unit never clones it, and the cap is per unit.

**A standard is loaded once and keeps relations.** The seed step applies a `seed-standard` the first time an environment is brought up
and records a receipt (data set, pinned commit, manifest digest, time) in `public.starci_seed_receipts`; every later bring-up skips the
set whole. A changed pin is reported (`DATA_STANDARD_CHANGED`) and never applied by itself. Only `force: true`, declared on that data set
in `application-stacks.yaml` and nowhere else (no CLI flag, no variable), re-seeds, once per pinned commit (the receipt records the
forced commit, so the same stack text never re-seeds twice). A re-seed is an upsert by natural key: a row keeps its identity and is
updated in place, never deleted and re-created; a thing the standard no longer names is reported and left; data the standard does
not carry is never overwritten. A project-level standard holds no secret at all: its layout has no sealed file and no place for a
credential; the project's secrets stay in its stack custody (PROJECT-STACKS-5).

**A backup is per environment, sealed, and comes back only by a sync.** Each environment that declares a `seed-backup` has its own
scheduled job on the back end's worker and job frame (a BullMQ `QueueSchedulerDefinition` in the worker enqueues one job per due set and slot, BE-JOBS-6, BE-JOBS-9) that
exports the stores once, skips when the manifest digest equals the newest copy's (no change, no commit), and writes the one export to
every destination; a configuration refusal (a copy past its cap) dead-letters with one item for a person, and a failed destination
leaves the others written and raises one item (BE-JOBS-7). A verify job restores the newest copy into an isolated scratch store and
compares digests. The whole relational database is copied by the per-table store of `@starci/seed/postgres` (data only, rows in byte order of their primary key, one consistent snapshot; the schema comes from the migrations), which connects as the environment's OWNER role, never by widening the app role: in a dev environment a process lists `DATABASE_OWNER_URL` in its `files` and `stack up` writes the owner connection to `DATABASE_OWNER_URL_FILE` from custody; in a swarm environment it is a sealed member granted to that one consumer. A sync is the only act that seeds from a backup: it names the snapshot, runs dry first, refuses a snapshot of another
environment (`DATA_SYNC_OTHER_ENVIRONMENT`), and refuses a non-empty target without a verified backup of that target younger than the
declared age (the reset rule of PROJECT-STACKS-6). Turning a backup into a standard is a person's review in a standard's checkout,
never a command. A secret a store keeps sealed by the app's own key travels still sealed, so a backup restores only where that key is
held; a sync that finds another key refuses with a typed reason instead of re-sealing by guess.

**What a copy repository holds** (the `git` driver, `@starci/seed/git`): its format is the plain repository name.
Set schemas are `blob` for binary entries and `<format>/<set>` for records. A store may describe `postgres/products` on its wire,
while a standard names those records `shop-seed-standard/products`. Version suffixes on either format or set schema are refused.
The repository holds `manifest.json` (schema `starci/data-manifest`:
the sets with counts and digests, the file index, the shard widths, the sealing and its public recipients; no value), record shards
`data/<store>/<set>/<shard>.json`, object chunks `blobs/<store>/<set>/<aa>/<id>[.<n>].bin` and `index/<store>/<set>.json`. In a
backup every one of them is a sops envelope (`*.sops.json`, binary mode, age) to the environment's recipients; in a standard none is.
Binaries are allowed only as these chunk entries, never as a loose file. No file exceeds 4 MiB (GitHub warns over 50 MiB and blocks
over 100 MiB); the whole snapshot (the data files of the working tree, history not counted) is at most 500 MiB, warned past 400 MiB;
past the cap the driver refuses (`DATA_GIT_CAP_EXCEEDED`): the data set has outgrown git and needs the `s3` driver. Git keeps each
changed sealed file whole in its history (sealed bytes do not delta); when a backup repository's pack passes 2 GiB its owner re-roots the
branch. No application code, no plaintext export, no private key.

**A standard may carry raw/ and an adapter.** There is one standard layout for every project. A project whose content is awkward to author
as JSON records (lessons, articles, prompts written as Markdown, a catalogue kept as YAML, images) keeps that material inside its standard
repository and converts it there; the committed layout above stays exactly as it is, and the bring-up never sees the difference:

| path | holds | written by | rules |
|---|---|---|---|
| `manifest.json`, `data/<store>/<set>/*.json`, `blobs/`, `index/` | the standard, as every standard holds it | the adapter, through the git driver; never by hand | R400; R434 |
| `raw/` | what people author: Markdown, YAML, code, images, any layout the adapter reads | people, reviewed and committed | plain, never sealed, 4 MiB a file, counted in the 500 MiB (R400) |
| `adapter/` | `main.ts`, `convert.ts`, `package.json` (pins `@starci/seed`, lockfile committed), `tsconfig.json` | people | R434 |
| `.githooks/pre-commit`, `.github/workflows/seed-standard.yml`, `.gitattributes` | the guard: `starci app check --staged` on every commit and in CI | `starci data standard init` | R434 |

`data/` stays the record shards only; that is why the authored folder is `raw/`.

The adapter contract (`@starci/seed/git`): `adapter/convert.ts` exports `convert(rawDir: string): StandardContent | Promise<StandardContent>`,
`{format, project, entries}`, where `format` is `<repository name>` and each entry is `{store, entry}` built with `recordEntry` or
`blobEntry` of `@starci/seed`, its store a store id of the app's `data.stores`. `adapter/main.ts` is one line,
`process.exitCode = await runStandardAdapter(convert, process.argv.slice(2))`; `node adapter/main.ts` from the repository root (or
`--raw <dir> --out <dir>`) renders the entries through `renderStandard`, the one git driver writing into a scratch working copy, and
replaces `manifest.json`, `data/`, `blobs/` and `index/` with what it wrote. An adapter reads `raw/` and writes nothing itself: no copy
file, no `raw/` file, nothing outside the four outputs. Its output is deterministic: the driver orders sets and keys and writes canonical
JSON, `renderStandard` fixes `takenAt` (`1970-01-01T00:00:00.000Z`: a standard is identified by its commit, never by a time) and
`source.environment` (`standard`), and the adapter brings no clock, random id or file-system order into an entry (sort what `readdirSync`
answers). A repeated key or a set mixing records and blobs is refused by the manifest builder.

The guard. The commit hook and CI run the adapter twice over `raw/` as the index holds it and compare what it writes, by git blob id, with
the committed `manifest.json`, `data/`, `blobs/` and `index/`; a run that fails, two runs that differ (a non-deterministic adapter), a
hand edit of `data/`, `raw/` committed without its output and an `adapter/` change left unstaged are HFS_DATA_ADAPTER_DRIFT. The adapter, and the git and npm
the bring-up gate runs in its scratch checkout, run without the caller's `GIT_*` variables: under a hook they would point the scratch git
of `renderStandard` at the user's repository. An adapter
repository without its entry, its package, the hook or the workflow is HFS_DATA_ADAPTER_DRIFT. `starci data standard init [--adapter]
[--dir <folder>] [--name <name>-seed-standard] [--force]` writes the guard, `.gitattributes`, an empty plain manifest (byte for byte what the driver renders for no entry)
and, with `--adapter`, `raw/README.md` and a compiling `adapter/` stub, and sets `core.hooksPath` to `.githooks`; a file a person changed is
kept unless `--force`. The folder is named `<name>-seed-standard`; a repository converted in place during its rename passes `--name`, which is
validated instead of the folder. Then `npm install --prefix adapter` and commit `adapter/package-lock.json` (CI installs with `npm ci`).

A worked example: lessons written as Markdown, with their images.

```
shop-seed-standard/
  raw/lessons/01-welcome.md          # "# Welcome" then the body; ![cover](images/welcome.png)
  raw/lessons/images/welcome.png
  adapter/convert.ts
```

```ts
export function convert(rawDir: string): StandardContent {
    const dir = join(rawDir, "lessons")
    const entries: StoredEntry[] = []
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".md")).sort()) {
        const text = readFileSync(join(dir, file), "utf8")
        const images = [...text.matchAll(/!\[[^\]]*\]\(images\/([^)]+)\)/gu)].map((match) => `lessons/${match[1]}`)
        entries.push({ store: "database", entry: recordEntry("lessons", file.slice(0, -3), { title: /^# (.+)$/mu.exec(text)?.[1] ?? file, body: text, images }) })
    }
    for (const image of readdirSync(join(dir, "images")).sort())
        entries.push({ store: "storage", entry: blobEntry("lesson-images", `lessons/${image}`, readFileSync(join(dir, "images", image)), "image/png") })
    return { format: "shop-seed-standard", project: "shop", entries }
}
```

`node adapter/main.ts` writes `data/database/lessons/all.json` (one record per lesson, keyed `01-welcome`, its images named by their bucket
key), `blobs/storage/lesson-images/<aa>/<id>.bin` and `index/storage/lesson-images.json`, and the manifest that lists them; the bring-up
upserts the lessons into the `database` store and the images into the `storage` store by those keys.

**One path in.** A standard reaches an app only through the bring-up's seed step at the commit `data.sets` pins, an upsert by natural key with
`force` once per pin. Before any entry of the seed levels applies, the seed step reads each pinned seed-standard of the environment (a git
destination, no project `completeness`) through `pinRepository` into the harness's cache and, when the pinned commit carries `adapter/`,
installs it from its lockfile in a scratch checkout and runs the same drift check; a pin whose output drifts, or that cannot be read, is
refused STACK_SEED_ADAPTER_DRIFT and nothing is seeded (an `npm ci` of its adapter that fails is STACK_SEED_ADAPTER_INSTALL, a checkout that fails STACK_SEED_STANDARD_UNREADABLE). A verified pin is recorded in the seed receipts (scope `standard`, the set's id, the
commit), so each pin is verified once. Then the loader below applies it. No app reads a standard any other way: no git clone, pull or fetch of a
`-seed-standard` repository, no content-sync command, no environment variable naming one. The one path is the loader of the seed step (R435); review holds the convention, no check guesses at the ways around it.

**The loader** (`packages/hfs/stack/standard-load.mts`, called by `seedStep` of `stack/seeds.mts` after the gate and before the levels: a
standard is how the environment is born). Per pin of the environment, in declaration order:

1. **Receipt.** One receipt per (standard, commit) in `public.starci_seed_receipts`: scope `standard`, id `<set>@<commit>`, hash the manifest's
   export digest, the outcome (`applied` or `unchanged`, `forced` before it on a forced pin), the environment and the time. A receipt for the
   pinned commit skips the pin (`kept`) and no door runs. No receipt for the set at all is the first bring-up: the pin applies. A receipt for
   another commit is a changed pin: it is reported `DATA_STANDARD_CHANGED` and left, unless the set declares `force: true`; then it applies
   once and its own receipt holds it, so the same stack text never re-seeds twice.
2. **Read.** `pinRepository` fetches the pin into the same bare mirror the gate filled, and the git driver of `@starci/seed` over that mirror
   verifies the commit (manifest `starci/data-manifest`, plain sealing, the file index, the cap and every set's digest) and reads its
   `data/<store>/<set>/*.json` records and `blobs/` chunks into entries. A pin that cannot be fetched is STACK_SEED_STANDARD_UNREADABLE; a copy that
   does not verify, is no `seed-standard` or fills a store the set's `stores` do not list is STACK_SEED_STANDARD_SCHEMA.
3. **Doors.** Each store the copy fills is reached through its seed door: the store's `adapter.command` (PROJECT-STACKS-14), served with
   `serveStore` over `starci/data-entries` and run by the seed step's own runner (from the app root in the api's environment on a dev stack, in a
   task of the jobs service on a deploy). A store with no command, or none in `data.stores`, is STACK_SEED_STORE_COMMAND.
4. **Dry run, then apply.** `restoreFrom` first imports every store with `{dryRun: true, mode: mirror}`: nothing is written, a refused key
   refuses the pin before any record applies, and the mirror's `removed` count is what the standard no longer names. Then `{dryRun: false,
   mode: merge}`: an upsert by natural key that keeps each row's identity and removes nothing; what the standard no longer names is reported
   and left. A door that exits non-zero (its output withheld), answers no ImportReport or refuses a key is STACK_SEED_DOOR_REFUSED.
5. **Receipt last.** The receipt is written only after every store of the pin applied. A refusal at any step writes none, so the next
   bring-up applies the pin again, which an upsert by natural key makes safe. Pins before a refused one keep their receipts.

A set with `completeness: ext:<check>` is the project's: the loader names it (`left to the project`) and reads nothing. A dry run plans each pin
from the receipts and opens no door.

A worked example: the set `lessons` of an app `shop` fills `database` and `storage`, each store declaring its door.

```yaml
data:
  stores:
    - {id: database, kind: database, level: logical, component: db, adapter: {module: be/src/modules/integrations/seed/database.adapter.ts, command: [npx, shop, data, database]}}
    - {id: storage, kind: storage, level: logical, component: minio, adapter: {module: be/src/modules/integrations/seed/storage.adapter.ts, command: [npx, shop, data, storage]}}
  sets:
    - {id: lessons, purpose: seed-standard, stores: [database, storage], environments: [dev/app, prod/app], to: [{driver: git, repository: https://github.com/example/shop-seed-standard}], commit: <A>}
```

```
first bring-up at A    seed standard/lessons: no adapter, the committed standard stands (shop-seed-standard@<A>)
                       seed standard/lessons: applied shop-seed-standard@<A> (lessons: 2 created, 0 updated, 0 unchanged; lesson-images: 1 created, ...)
                       receipt (standard, lessons@<A>, <export digest>, applied)
second bring-up at A   seed standard/lessons: kept (shop-seed-standard@<A> applied before, once per pin)
pin moved to B         seed standard/lessons: DATA_STANDARD_CHANGED: pinned shop-seed-standard@<B>, applied <A>; not re-seeded: ...
B with force: true     seed standard/lessons: applied shop-seed-standard@<B>, forced (DATA_STANDARD_CHANGED from <A>) (lessons: 0 created,
                       1 updated, 0 unchanged; ...; 1 key(s) the standard no longer names left in place)
                       receipt (standard, lessons@<B>, <export digest>, forced applied)
next bring-up at B     seed standard/lessons: kept (shop-seed-standard@<B> applied before, once per pin)
```

Leaving `force: true` on the set is harmless: it re-seeds once per pinned commit, never on every bring-up.

**Code and copies stay apart.** A code project tracks no copy document (a data manifest or a shard) and never depends on a copy
repository (no package dependency, workspace, submodule or path into one).

**A project may define a stricter kind on top.** A data set may declare `completeness: ext:<check id>`, naming a check of the project's
`ext/manifest.json` (PROJECT-LINT-3): the project's own document and layout then live in that repository (for instance plain data plus
one sealed credential file per environment), the harness judges the declaration (name, pin, purpose, the once-and-force rule) and the
project reads the repository through `pinRepository` of `@starci/seed/git`, while the project's check judges what makes the
copy complete.

Why: one model for every copy lets the harness prove sealing, size, pins and receipts the same way for every project, while a standard
stays readable for review and a backup stays unreadable to every environment but its own.

**The verbs.** `starci app data <action> --env <env>` (the `starci/app-data` verb of `@starci/hfs`; `--json` prints the result; roles owner, release)
reads a backup, always through the git driver of `@starci/seed` over a checkout kept under the harness state base, never inside a repository, and always with the
one age identity lookup of the harness (never printed):

| action | does | refuses |
|---|---|---|
| `status [--set <id>]` | read-only: per `seed-backup` set of the environment, its repository and its newest copies with takenAt, export digest, the items per store and the copy's sealed bytes against the 500 MiB cap; a set whose declaration is refused is that set's own line | `DATA_SYNC_PURPOSE`, `DATA_SYNC_OTHER_ENVIRONMENT` for a named set |
| `verify --set <id> [--from <commit>]` | read-only: the driver's full verify of one copy (the newest, or the commit) with the identity: structure, sealing, file index, cap and every digest | `DATA_SYNC_SNAPSHOT_MISSING`, `DATA_SYNC_OTHER_ENVIRONMENT`, `DATA_IDENTITY_MISSING` |
| `sync --set <id> --from <commit> [--execute]` | dry by default: reads the snapshot into the environment's stores, mode `merge` (a key the snapshot lacks is left; no mirror sync is built), and prints per store and set what an import `created`, `updated`, left `unchanged` and `removed`; `--execute` applies it and prints the same counts and a receipt line | below |

A sync refuses, each as a typed refusal (exit 2) and in a dry run too: `DATA_SYNC_PURPOSE` (the set is no `seed-backup`: a standard is never synced), `DATA_SYNC_OTHER_ENVIRONMENT`
(the set does not list this environment, or its repository resolves to another environment's name, or the snapshot's `manifest.source.environment` is another environment's),
`DATA_SYNC_SNAPSHOT_MISSING` (no such commit, or none holding a manifest), `DATA_SYNC_COPY_UNHEALTHY` (the verify fails: nothing is read), `DATA_SYNC_TARGET_UNPROTECTED`
(the target stores hold data and no healthy copy taken in THIS environment, other than the snapshot being synced, is younger than the set's `maxAgeMinutes`, default 1440: the reset
rule of PROJECT-STACKS-6, take a backup first) and `DATA_SYNC_UNREACHABLE` (the stores of a deployed environment are reached from its own host; from a developer machine only a dev
docker-compose environment is synced). The harness reaches a store through its declared `adapter.command` (PROJECT-STACKS-14), run from the app root in the environment's custody;
no value, store error text or identity reaches an output.

Enforced by: R400 (`data-copies`: in a code project `HFS_DATA_IN_CODE`; in a copy repository's commit hook
`HFS_DATA_COPY_INVALID`, raw/ included); R427 (the data sets);
R434 (`data-adapter`, `standard-gate`: `HFS_DATA_ADAPTER_DRIFT`, `STACK_SEED_ADAPTER_DRIFT`, `STACK_SEED_ADAPTER_INSTALL`); R435 (`standard-load`: `STACK_SEED_STANDARD_UNREADABLE`, `STACK_SEED_STANDARD_SCHEMA`, `STACK_SEED_STORE_COMMAND`,
`STACK_SEED_DOOR_REFUSED`); the adapter's render by the specs of `@starci/seed` (`git/standard.spec.ts`), the guard by
`packages/hfs/src/data-adapter.spec.mts`, the loader by `standard-load.spec.mts`, the scaffold by `cli/src/core/data/standard.test.ts`.

## PROJECT-STACKS-14 Every store that must be kept has an adapter; every copy is written through a driver

The model is two closed lists of adapters behind one interface each, owned by `@starci/seed` (every project pins
`@starci/seed`):

- a **store adapter** (`StoreAdapter`) for each thing that must be seeded or backed up, of kind `database` (the relational database)
  or `storage` (the object store, binaries included): it describes its sets and what it cannot do, EXPORTS a deterministic stream of
  entries (set, natural key, body, sha256) in key order, IMPORTS entries as an upsert by natural key that keeps each row's identity
  (`identityOf`), and passes `storeContract` of `@starci/seed/testing` on its fakes;
- a **driver adapter** (`DriverAdapter`) for each place a copy is kept, of kind `git` (now) or `s3` (when a set outgrows git): it
  plans what it holds of an export (a subset names each omitted set), writes, lists, reads and verifies, and passes `driverContract`.

One export goes to every destination of its data set (`writeEverywhere`: each destination an isolated leg, outcome complete, partial
or failed); copies are compared by their manifests (`compareCopies`) and a restore takes the newest healthy one (`chooseCopy`). A new
store kind or driver is a harness change (the type, this rule and R426/R427 together).

A stateful component that is rebuilt from a store (a queue or cache store rebuilt from the database's outbox, a vector index rebuilt by
its reconcile) is declared **derived** with its source and how it is rebuilt, never copied: a copied queue restored beside a restored
database redelivers work that already happened. A derived entry's `from` is optional: a component rebuilt from a source outside the
project (an ingress re-issues its certificates from ACME) declares `rebuild` alone, and a `from` that is present names a declared store.

The declaration, in `application-stacks.yaml` (the smallest example: a project with a database and an object store, no extension):

```yaml
data:
  stores:
    - {id: database, kind: database, level: logical, component: db, adapter: {module: be/src/modules/integrations/seed/database.adapter.ts, command: [npx, shop, data, database]}}
    - {id: storage, kind: storage, level: logical, component: minio, adapter: {module: be/src/modules/integrations/seed/storage.adapter.ts, command: [npx, shop, data, storage]}}
  derived:
    - {component: redis, from: database, rebuild: the relay republishes the outbox}
  sets:
    - id: shop-standard
      purpose: seed-standard
      stores: [database]
      environments: [dev/app, prod/app]
      to: [{driver: git, repository: https://github.com/example/shop-seed-standard}]
      commit: 0123456789abcdef0123456789abcdef01234567
    - id: shop-backup
      purpose: seed-backup
      stores: [database, storage]
      environments: [dev/app, prod/app]
      everyMinutes: 1440
      maxAgeMinutes: 1440
      to: [{driver: git, repository: https://github.com/example/shop-seed-backup-{env}}]
```

`commit` and `force` belong to a `seed-standard` only, `everyMinutes` and `maxAgeMinutes` to a `seed-backup` only; `{env}` in a backup's repository is
replaced by each unit's label (its declared `environments.<env>/<stack>.short`, else its slug `<env>-<stack>`), and the result ends `-seed-backup-<label>`. A store's adapter `module` is the source file of the class that
implements `StoreAdapter`, or of the factory whose declared return type is `StoreAdapter` (a package store such as `postgresStore`). In a back end
`@starci/seed` is imported only by its one integration, `be/src/modules/integrations/seed/` (slot `be.integrations.seed`,
[code/be/infra.md](../code/be/infra.md) BE-INFRA-1), and every store adapter is registered by a module composed into an app, so it is
reached from the app's root, never named by the declaration alone. An adapter that reads only through platform (the starter's
`DatabaseStore`, a package store) is `integrations/seed/<store>.adapter.ts`, registered by its `DataSeedModule`; one that reads a domain's own
data lives in a domain capability, registered by that capability's module, and takes the port from `@modules/integrations/seed` (an
integration never imports the domain, BE-INFRA-3); its `command` is the argv, from the app root, of the app's own command that serves the store with `serveStore` of `@starci/seed` over the line
protocol `starci/data-entries` (`describe`, `export <selection>`, `import <options>` with entry lines on stdin, `identity <set> <key>`), which `starci app data` runs. Every protocol line `serveStore` writes starts with `starci/data-entries `. The reader ignores unrelated log output and refuses a response without a marked line. A store
of a `seed-backup` set declares one, and so does a store a `seed-standard` fills (no project `completeness`): that command is the app's **seed door**,
the one way the bring-up's loader writes a standard into the store (PROJECT-STACKS-13, "The loader").

Enforced by: R426 (`data-stores`: `DATA_STORE_INVALID`, including the `command` of a backed-up store and of a store a standard fills) and R427
(`data-sets`: `DATA_SET_INVALID`, `DATA_COPY_NAME`); the ports and the git driver by the specs of `@starci/seed`; the verbs by `packages/hfs/src/data-verb.spec.mts`.

## PROJECT-STACKS-18 Moving a stack to new runtime names: standby, copy, adopt

A Swarm stack whose runtime names change (the stack, its volumes, its releases base and so its secrets, overlay and router names) moves in one
maintenance window, and no empty instance answers on the public hosts at any point. The environment declares where it came from, once, in its
`deploy` block:

```yaml
deploy:
  stack: shop-production
  volumes: [shop-production-db-data, shop-production-storage-data, shop-production-redis-data]
  renamedFrom:
    stack: shop-old-production
    releasesBase: /srv/shop-old-production    # default /srv/<stack>
    volumes:                                   # new volume: the old volume its data is copied from
      shop-production-db-data: shop-old-production-db-data
      shop-production-storage-data: shop-old-production-storage-data
```

`renamedFrom.stack` is never the environment's own stack; every new volume is one of `deploy.volumes` and every old one is named once
(`STACKS_DEPLOY_CONFIG_INVALID`; the schema is `HFS_STACKS_SHAPE`). A rebuildable store (a cache) is left out of the map and starts empty. An environment
without `renamedFrom` renders, deploys and journals byte for byte as before. `stack prepare` (and its dry run, the doctor of a Swarm environment) checks both
sides: each old volume exists, each new one exists or is created, the old stack's services and how many still run, and the old releases base names its
last accepted release.

Three verbs carry the move, each a dry run until `--execute` and each executed run one recorded attempt under the deploy lock of the stack it acts on:

- `stack standby --env <env> [--renamed-from] [--timeout <s>] [--execute]` stops the writers (services without a named volume) and waits until none
  runs, then the stores (services that mount one), then sets `traefik.enable=false` on every service that carries the label (the shared edge renders it,
  an external ingress writes it by hand; an own ingress stops with its stack). It records every service's mode, replicas, role and router label in the
  attempt document first. A global service is held by a placement constraint no node carries. `--renamed-from` acts on `renamedFrom.stack`, its
  releases base, lock and journal. Refused when nothing runs (`STACK_STANDBY_ALREADY`). `stack resume` reads the newest standby record back and starts
  the stores, waits until every task runs (a task with a healthcheck is running only once healthy), then the writers, then restores the routes
  (`STACK_RESUME_NO_STANDBY` without a record).
- `stack volume copy --env <env> [--from <v> --to <v>] [--verify] [--execute]` copies each old volume (mounted read-only) into its empty new one with
  `cp -a`, in a throwaway container of the environment's pinned backup image (`deploy.backup.image`, no network), and measures both sides: files, bytes,
  a content digest and a metadata digest (path, type, owner, mode, size, link target). Any difference is `STACK_VOLUME_MISMATCH`; `--verify` also
  measures the source before the copy (`STACK_VOLUME_SOURCE_CHANGED`). Without `--from`/`--to` the pairs are `renamedFrom.volumes`. It is refused
  while a running container or a service with tasks to run mounts either volume (`STACK_VOLUME_IN_USE`; a service in standby does not count), into a
  volume the environment does not declare (`STACK_VOLUME_UNDECLARED`) and into one that is not empty (`STACK_VOLUME_TARGET_NOT_EMPTY`).
  `stack volume verify` measures and compares alone and changes nothing.
- `stack deploy --adopt` (the image form, never `--urgent`) is the first release of the new stack. Before anything changes it proves that the new stack
  has no accepted release, every new volume exists and is filled, the old stack runs nothing and its journal holds that standby, and the old releases
  base names a last accepted release (`STACK_ADOPT_*`). It writes `adoptedFrom` (old stack, its last release, its standby attempt, the volume map) into
  the release record and the attempt journal, deploys the database alone on the copied volume (the hold deploy of a first start), proves it carries a
  migration history (`STACK_ADOPT_NO_HISTORY`), runs the plain database path there (migrate preview, a verified backup when something is pending, the
  expand migrations), then the real deploy, converge, seed, verify, accept and the contract migrations of any deploy.

The rollback target of the adopted release is the old stack's last release, never its stored bytes under the new name: a failed adopted deploy puts the
new stack in standby and resumes the old one from its standby record, and `stack rollback --env <env> --data-acknowledged --execute` does the same later
(`STACK_ROLLBACK_ADOPTED_DATA` without the acknowledgement, since writes made on the new stack stay on its volumes).

The order of one window: `stack prepare --env <env> --execute` beforehand (new volumes and releases base), then `stack backup` of the old declaration,
`stack standby --env <env> --renamed-from --execute`, `stack volume copy --env <env> --verify --execute`, `stack deploy --env <env> --adopt --image ...
--sha ... --execute`, `stack verify --env <env>`. The old stack, its volumes, secrets and release store stay untouched through the hold period;
`renamedFrom` is removed from the declaration when they are retired.

Why: a new stack name has no accepted release, so a plain deploy takes the first start, which refuses a populated database, and the only way around it
exposed a freshly seeded empty instance on the public hosts until the data was swapped in. Standby, copy and adopt keep the old stack the one
rollback target and never let two stacks route the same hosts.

Enforced by: the refusals above (stack/standby.mts, stack/volume.mts, stack/adopt.mts), `STACKS_DEPLOY_CONFIG_INVALID` and `HFS_STACKS_SHAPE` for the
declaration; the rest is held by review.

## PROJECT-STACKS-19 A Postgres major upgrade is a dump and restore into a declared new volume

An app never declares its own Postgres major: the one db image (`contexts/stack/pins.yaml`
`postgresql`, the StarCi PostgreSQL every app runs directly) moves every app to the next major together, and `stack db-upgrade` carries each environment's data across. A server of a new major does not
start on an old data directory, so the data is dumped by the old major and restored by the new one; the old volume is never written and stays the
rollback.

Both volumes come from the declaration, never from a guess. In a Swarm environment the new volume is the one the stack source mounts as the database's
data directory (one of `deploy.volumes`), and the old one is what it maps from:

```yaml
deploy:
  volumes: [shop-production-db-data, ...]
  dbUpgrade:
    volumes:
      shop-production-db-data: shop-production-postgres-data   # new: old (exactly one pair)
```

A stack renamed in the same window maps the database volume in `deploy.renamedFrom.volumes` instead (PROJECT-STACKS-18), and `db-upgrade` fills it in
place of `volume copy`. A dev (docker-compose) environment names exactly one of `local.dbUpgrade.from`, the old volume restored into the one its compose file
mounts, and `local.dbUpgrade.hold`, the volume that keeps the old data directory when the compose file mounts the old volume itself. Without a mapping the verb refuses and prints the YAML to add (`STACK_DB_UPGRADE_UNDECLARED`).

`stack db-upgrade --env <env> --image <db image@sha256> [--old-image <ref@sha256>] [--execute]` (a dev environment takes no `--image`: it reads the
compose db service's pinned image) is a dry run until `--execute`. Everything runs in throwaway containers with no network; no host psql is needed:

- **Preflight.** The old volume's `PG_VERSION` (read-only mount) against the target image's major (`STACK_DB_UPGRADE_ALREADY`, `_DOWNGRADE`); nothing that
  runs mounts either volume (`STACK_DB_UPGRADE_IN_USE`: `stack standby`, or `stack down` in dev); the new volume absent or empty. The old-major image is
  `--old-image`, else the image the old service ran when it is of that major, else the pinned official image of that major (`postgres-16`, or
  `postgres-16-alpine` for a data directory owned by uid 70). The superuser password is the sealed value the deploy grants the database service under the
  file its `POSTGRES_PASSWORD_FILE` names; a running secret of another version is `STACK_DB_UPGRADE_PASSWORD_DRIFT`.
- **Dump.** The old volume is copied into a work volume and the old major starts there (no TCP, a trust-only local hba), so the old bytes cannot change.
  Its own `pg_dumpall --roles-only` keeps every stored SCRAM or md5 hash, so no password rotates, and `pg_dump -Fc --create` dumps each database. A
  managed image may add extensions the official one lacks: a dump that needs a missing library names `--old-image`.
- **Restore.** The target image initialises the new volume with its own entrypoint, the environment's superuser and database and the sealed password
  (handed in on stdin, never in an argument, a file on disk or a log line), with no init script. The roles go first, then each database with
  `pg_restore --create --exit-on-error`; an extension the target image does not ship is `STACK_DB_UPGRADE_EXTENSION_MISSING`.
- **Proof.** Both clusters are inventoried alike: databases, extensions, the exact row count of every table, every sequence's position, the count of each
  kind of relation and of functions, the roles with their attributes and password hashes, the memberships. Any difference is `STACK_DB_UPGRADE_MISMATCH`
  and the new volume is emptied again; only an extension's version may change. The sealed superuser and app passwords then log in over TCP
  (`STACK_DB_UPGRADE_PASSWORD_DRIFT` otherwise). A declared role the source cluster does not hold yet is reported, not proven, and recorded in
  `absentLogins`: an equal restore cannot hold it either, and the migration that creates it is followed by the step that gives it its sealed password
  (dev: the migrate step of `stack up`; Swarm: the adopt step). Then the old volume's files, bytes, content and metadata digests must equal those taken before (`STACK_DB_UPGRADE_SOURCE_CHANGED`).
- **Record.** A Swarm run is one recorded attempt (kind `db-upgrade`) under the deploy lock, every step a journal phase and its `upgrade` record (volumes,
  majors, images, inventory, measures; names and digests only). A dev run writes the same document to its state directory under a lock file.

The switch:

- **Swarm, same stack.** `stack deploy --env <env> --adopt --image db=<the same image> ... --sha <sha> --execute`. It proves the stack has an accepted
  release, its database runs nothing, and the newest `db-upgrade` of its journal restored into the declared volume with this deploy's db image
  (`STACK_ADOPT_UPGRADE_*`). It then starts the database alone on the new volume, proves its migration history, runs the plain database path, gives the declared app role its sealed password (a migration of the
  release may have just created it) and deploys.
  A failure redeploys the previous release, which runs the old image on the old volume. `stack rollback --env <env> --data-acknowledged --execute`
  does the same later (`STACK_ROLLBACK_UPGRADED_DATA` without the acknowledgement: writes made on the new volume stay there). While `dbUpgrade` is
  declared and the database service still mounts the old volume, a plain deploy is refused (`STACK_DEPLOY_DB_UPGRADE_PENDING`): it would start an empty
  database on the new volume and serve it.
- **Swarm, renamed stack.** The adopted first release of PROJECT-STACKS-18.
- **Dev.** With `from` the restore lands in the declared volume and nothing more is switched. With `hold` the verb swaps: the old data directory is
  copied into the hold volume and proven equal, then the database volume is emptied and the proven restore copied in (`STACK_DB_UPGRADE_SWAP_FAILED`
  copies the hold back). Then `stack up --env <env> --execute`.

The old volume (dev with `hold`: the hold volume) stays until the owner retires it after the hold period; `dbUpgrade` leaves the declaration with it. ALTER SYSTEM
settings (`postgresql.auto.conf`) are not carried; the dry run names them. Known gap: the volumes must live on the node that runs the verb's containers,
as with `volume copy`, so a multi-node swarm whose database runs on another node is not covered; the counts compare rows, not their contents.

Why: an in-place `pg_upgrade` needs both majors' binaries in one image and rewrites the only copy, while a dump and restore into a new volume needs only
the two official images, rebuilds every index for the new libc and keeps the old volume as an exact rollback; the proof is what makes a switch safe.

Enforced by: the refusals above (stack/db-upgrade.mts, stack/db-upgrade-core.mts, stack/local-db-upgrade.mts, stack/adopt.mts), `STACKS_DEPLOY_CONFIG_INVALID`
and `HFS_STACKS_SHAPE` for `deploy.dbUpgrade`, `STACKS_LOCAL_CONFIG` for `local.dbUpgrade`; the pair and the comparison are held by
`packages/hfs/src/stack-db-upgrade.spec.mts`; the rest by review.

## Squashing a chain on an empty production database

An app whose production starts on an EMPTY database (no hosted data to restore) need not rewrite its chain: it squashes it.
Apply the whole active chain to a rehearsal database with `starci app db migrate`, so its history records it, then run
`starci app db baseline --squash --db-url-env <NAME> --stamp <ts14> --seed-tables <reference tables>` (add `--drop-extension`
for each extension the db image lacks beyond the default `pg_net,pg_cron`, and `--drop-pgmq-queue` for queues whose work
moved to BullMQ), read its report, and repeat with `--execute`. The verb writes the one baseline, the marked role section of
`db/bootstrap.sql` and the shared seed entry `reference` (`.starcistacks/seeds/sql/reference.sql`), archives the chain, and refuses unless the replay on the app's db image equals the
rehearsal minus what it drops; nobody writes a migration after it by hand. Production then takes `starci app db migrate` on
its empty database and the seed. The verb's flags and outputs are the hfs README's `db baseline --squash`.

## Resetting the chain to one baseline

An app whose environments hold no data worth keeping replaces its whole migration chain, archive included, by one
baseline (BE-PERSISTENCE-19 of [code/be/persistence.md](../code/be/persistence.md)). The owner confirms first that no
environment holds data to keep; then, in one branch:

1. **Declare it.** hfs.json `db.baselineReset: { baseline, ruling, date, reason }`: the baseline's path
   (`db/migrations/<ts14>_<name>.sql`), the id the app records the reset under, the day and why. The baseline file's
   header carries `-- starci:baseline-reset <ruling>`, and exactly one file carries it.
2. **Build the baseline by concatenating the active chain in stamp order**, each file after its own source line
   `-- starci:baseline-source <ts14>_<name>.sql` and its text whole and unchanged, then delete the older files and the
   archive. Never build it from a schema dump: a dump keeps tables and loses what the chain did besides, such as queues,
   scheduled jobs, grants, row-level-security policies and reference rows. While the reset is pending, every active
   migration of the base branch must be one source, equal to its committed text and in stamp order, and a source the
   branch brought (a file not yet on the base) may sit among them (`DB_BASELINE_SHAPE` otherwise, R213).
3. **Prove it on two scratch databases**: the old chain applied to one, the baseline to the other, both after
   `db/bootstrap.sql`, then compared object by object: tables and columns, partitions, indexes, constraints, functions,
   triggers, grants, row-level-security policies, queues, scheduled jobs and the reference rows. Any difference is a
   defect of the baseline, fixed in the baseline. The comparison is the app's own script: no harness verb runs it.
4. **Run the gates**: `starci app db drift`, the entity list against the new chain, then `starci app check --gate db`.
   The db rules judge the baseline as the chain it reproduces: a finding on a source equal to its file on the base is
   that landed file's known item, as it was before the reset (R431 key shape, R259 destructive and dynamic DDL); each
   source is judged as the migration it names, so a `*_contract_*` source keeps the contract proofs, the previous
   release's sources included; a source the branch brought and any line outside a source are judged in full.
5. **A drop whose readers still exist is not in the baseline.** A destructive migration whose target the code still
   reads, at HEAD or in the previous release, stays outside `db/migrations` as `db/pending/<kebab>.sql` (slot
   `app.db.pending`; `starci app db migrate` never applies it and no migration rule judges it) and enters the chain as
   `db/migrations/<ts14>_contract_<kebab>.sql`, stamped after the newest migration, once neither reads it
   (BE-PERSISTENCE-19). The reset moves no previous-release proof: the rollback target of the first deploy on an
   emptied database is still the release that ran before it, and a stack rollback restores its services on the reset
   database without migrating anything, so a drop of what that release reads waits for a release cut after the reset:
   release the reset first, then the contract file, in the next release.
6. **Every migration written after the cut is stamped after the baseline**, a branch cut before the reset included: it
   is restamped (`starci app db restamp`) when it rebases onto the baseline.
7. **Empty the databases that ran the old chain** before the next deploy: a database whose recorded history the new
   chain does not explain is refused (`STACK_DEPLOY_DB_FOREIGN_CHAIN`, [cicd.md](cicd.md)), and an empty one takes the
   first start.

Why: a chain that only ever ran on throwaway data costs every later replay and review its whole length, and one
baseline that equals it is cheaper only when the equality is proved rather than assumed. R213 and R257 accept the
removal of the older chain while the declared baseline is not yet on the base branch, and the source lines let the
rules prove textually that the baseline adds nothing to the landed chain but what the branch brought
(`packages/hfs/runtime/scripts/hfs/rules/database-reset.mts`); step 3 is held by review.

Known gap: `starci app db baseline --squash` does not serve this reset: it refuses a chain whose sources are untracked
or differ from the committed history, and it archives the old chain where the reset deletes it, so the baseline is
built by hand as step 2 says. Known gap: no rule reads a pending file of step 5 until it enters the chain: the branch that
moves it is the first to parse it and to prove its targets unread. Known gap: the source check
compares text, not meaning: a source whose last statement lacks its `;` runs into the next source, which only the
proof of step 3 sees. Known gap: there is no verb that resets a local stack: the data volumes of a dev stack that ran
the old chain are removed by hand before `starci app stack up` builds it again.

## Read with

[stacks.md](stacks.md), [production.md](production.md), [secrets.md](secrets.md).
