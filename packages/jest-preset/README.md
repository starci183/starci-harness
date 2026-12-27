# @starci/jest-preset

The jest config of a Nest repository and the one shared unit-test double kit (`mock<T>()`, `mockEntityManager`, `fakeTransaction`, `fakeQueryBuilder`, `queueQueryBuilders`, `fakeCache`, `fakeLock`, `recordingEventBus`, `recordingQueueOutbox`, `fakeInbox`, `builder`, `FakeClock`, `fakeIds` and the Outcome matchers). Install it from the npm registry at the exact version in the StarCi runtime's `contexts/package/stack/pins.yaml` (see [`packages/README.md`](../README.md)).

```js
// jest.config.js (a managed file: the managed templates render it, `starci app check` compares it; do not edit)
module.exports = require("@starci/jest-preset").starciJestConfig({
  coverage: { roots, roles, files, excludes },
})
```

The only option is `coverage`: the measured scope the managed template derives once from the slot manifest
(`scripts/hfs/coverage-scope.mjs`, R204 `HFS_COVERAGE_SCOPE_DRIFT`) — the measured roots, the roles a measured file carries,
the logic files a slot declares (`logic`) and the exclusions. A repository has no other jest setting to tune.

## What it sets

- **Four projects, one per test kind**: `unit` (`**/*.spec.ts`, which by the unit standard means one `<name>.<role>.spec.ts` beside each spec-required subject — a `*.service.ts`, a `*.cli.ts` of `src/features/cli` — and beside any other measured logic file that chooses one; `clearMocks`; the Outcome matchers are installed through `setupFilesAfterEnv`; ignores
  `src/tests/{world,integration,e2e,contract}/`), `integration` (`src/tests/integration/**/*.integration-spec.ts`), `e2e`
  (`src/tests/e2e/**/*.e2e-spec.ts`) and `contract` (`src/tests/contract/**/*.contract-spec.ts`). The last three compile against
  `src/tests/tsconfig.json`, start the one test world through `globalSetup`/`globalTeardown`
  (`src/tests/world/global-setup.ts`, `global-teardown.ts`) and run on the world runner (`world-runner.js`, `WORLD_RUNNER`): every
  spec file in a worker process of its own and never in band, so nothing the globalSetup or another file left on a process global
  (a framework registry such as `@nestjs/graphql`'s type metadata) reaches the file; on the data slots of `@starci/test-world` the app declares (`tests.<kind>.workers`, one file at a time when absent;
  `STARCI_TEST_WORLD_SLOT`), up to `min(workers, slots)` files at once, an exclusive spec alone afterwards, never two files on one slot,
  because the test world resets a slot's data when a file boots; and through the result cache ("Result cache and slots" below). The runner reads test-world state protocol 2 only: pin
  the two packages together (`contexts/package/stack/pins.yaml`); another protocol fails with `JEST_PRESET_WORLD_PAIR_MISMATCH`. Only the unit project has a `setupFilesAfterEnv`. The managed scripts select one
  project each: `test`, `test:integration`, `test:e2e`, `test:contract`; a contract spec skips itself without sandbox config.
- **No spec ends the run.** Every project loads `no-exit.js` through `setupFiles`: `process.exit`, `process.reallyExit` and `process.abort` throw `JEST_PRESET_PROCESS_ENDED` there, with the file and the test that called. Without it one `process.exit(0)` ends the whole run with code 0 and no report. Test an exit with a mock of your own (`jest.spyOn(process, "exit").mockImplementation(...)`, which replaces the refusal until it is restored) or in a child process. `process.exitCode` is untouched.
- **The three path aliases** `@features/*`, `@modules/*`, `@tests/*` (`MODULE_NAME_MAPPER`), the same ones the managed `tsconfig.json` declares.
- **No list: jest-preset compiles every ESM-only package it finds installed.** Jest's CommonJS runtime fails with "Unexpected token 'export'" on a package that ships ES modules only, so the `transform` and `transformIgnorePatterns` of every project compile such a package to CommonJS (ts-jest with `allowJs`, `.js` and `.mjs` files). The packages come from a scan of the install when jest loads the config: every `node_modules` from the back end's folder up (the workspace root's too) and each package's own nested `node_modules`. A package is ESM-only when some entry point (a subpath of `exports`, or `main`) names a runtime file and a `require` reaches no CommonJS file: the first matching `require`/`node`/`default` condition is followed, and its target is ESM by its extension (`.mjs`) or, for `.js`, by the nearest package.json `type` (`dist/cjs/package.json` makes a folder CommonJS); `.cjs` is CommonJS. Each subpath is judged alone, so an import-only subpath makes the package compiled. A path is judged at its last `node_modules` segment, so a non-hoisted ESM package under a CommonJS dependency is compiled. Names are regex-escaped into one alternation per run. `import.meta` in a compiled file is rewritten to the CommonJS file's own `{ url, filename, dirname }`. The scan is cached in `node_modules/.cache/starci-jest-preset/esm-<hash>.json`, the hash taken from the content of the nearest lockfile, so CI and watch mode scan once per install (no lockfile: no cache). Nothing is listed by hand and `starciJestConfig` has no option for it: a package that is still not compiled is a gap in `isEsmOnly`, fixed there. The specs `esm-dependencies`, `esm-detection` and `esm-old-list` hold it, and one of them loads every back-end `@starci` package of this repository through a real jest run (never Node's `require`, which loads ESM since Node 22.12), so a package that ships ESM only and is not detected fails `npm test`, the publish gate. The harness release check `starci check esm-dist` repeats that over each package's built `dist` after the build, which is where a drift between a manifest and the files shows (a `require` entry that is really ESM).
- **ts-jest with `diagnostics: false`** in every project. `isolatedModules: true` comes from `@starci/tsconfig` (ts-jest 29.4 reads it
  there; its own option is deprecated). Types are checked once, by `typecheck` (unit specs included) and `typecheck:tests`
  (`src/tests/tsconfig.json`), and `test:integration`/`test:e2e`/`test:contract` run `typecheck:tests` first, so no world spec
  runs on code that does not type-check.
- **Coverage of the measured logic, per-file floor.** `collectCoverageFrom` is one glob per `coverage.roots` entry covering `<root>/**/*.{<roles>}.ts`
  (the `ruleParams.be.logicRoles` of the rendered scope) plus each `coverage.files` entry (a logic file its slot declares), minus its `excludes`, `dist` and `coverage`, and `coverageThreshold` holds
  the rendered `coverage.perFile` (the per-file floor of the coverage tiers; its number is @starci/hfs knowledge/sonar-gate.yaml's, never this package's) on one union glob
  of those roots and files. Jest applies a glob threshold to each file on its own, so every file of a `ruleParams.be.logicRoles` role inside a measured slot, and every declared logic file,
  must reach the floor on every metric (an average never passes); a scope rendered without `perFile` is refused. The tier bars, which hold a group of modules as a whole, are R273's and
  Codecov's, since a jest glob key cannot hold a group. The
  managed `test` script runs the unit project with `--coverage` and fails below it. Coverage is measured by v8, which counts the
  real source. The unit project overlays `isolatedModules: true`, `importHelpers: true` and `sourceMap: true` on the repository tsconfig, so ts-jest
  transpiles each file without building a type program. `unit-metadata.js`, a ts-jest wrapper and after-transformer, maps
  only synthetic `typeof value === "function" ? value : Object` guards inside TypeScript's generated `__metadata("design:paramtypes", ...)` calls to the dedicated `unit-metadata.generated.js` coverage anchor. Their runtime guards remain unchanged, including
  the fallback to `Object` for an undefined or non-class dependency; generated branches are not attributed to source parameters.
  The wrapper restores that second source after ts-jest emits its map. The anchor ignores generated guards only and is omitted from LCOV. Application source calls and guards remain measured. Source maps are enabled even when the build config disables them.
  Source conditionals, including branches on the same constructor line, still count toward per-file coverage. Decorator helpers
  come from `tslib`, which the repository lists in its devDependencies (`UNIT_COMPILER_OPTIONS`). Reporters are `text-summary`,
  `text` and the bundled LCOV reporter (which gives same-named callbacks unique function identities): the run writes `coverage/lcov.info` under the repository (be/) root.
- **Sonar and Codecov import that lcov, scoped to the same measured files.** The managed templates render `sonar.coverage.exclusions` (the complement of the measured files: SonarQube has no coverage inclusions) and the `codecov.yml`
  status paths and components from the one derivation (`scripts/hfs/coverage-scope.mjs`), so jest, Sonar and Codecov measure the same files;
  the Sonar gate holds new code at the patch bar and every measured file at the per-file floor. `sonarExclusions()` still renders `sonar.exclusions`
  (`**/*.spec.ts,**/*.e2e-spec.ts,**/dist/**,**/coverage/**`). There is no coverage exclusion list.

## Result cache and slots (integration, e2e and contract)

The world runner runs the files of each kind on the workers the world published for it: the app declares them, `tests: { integration: { workers: n }, e2e: { workers: n } }` in
`.starcistacks/application-stacks.yaml` (an integer from 1 to 8; absent is 1, one file at a time), or a run asks for them with `STARCI_TEST_WORLD_WORKERS=<n>`
(`starci test integration|e2e|contract --workers <n>`). `@starci/test-world` provisions that many data slots and writes the workers of each kind in its state file; the runner runs
up to `min(workers, slots)` files at once, each in a process of its own on a free slot, never two on one slot. Jest's `--maxWorkers` is not read for a world run
(the harness sizes it for unit runs). A spec that declares `useTestWorld({ ..., exclusive: true })` (a latency budget, a soak, a load run; the runner reads the literal from
the file, `isExclusive`) runs alone, one at a time, after the parallel files of its kind have ended. An app, which has no world `globalSetup`, runs its integration,
e2e and contract projects on the same cache and exclusive handling without slots, one file at a time (`cache-runner.js`, `CACHE_RUNNER`).

Before a file runs the runner asks the cache, and a spec file whose inputs are unchanged since its last green run is not run: jest sees a skipped
file, the report says `cached` and the date of the green run. A new, changed or previously red file runs, and its green run is recorded; a red run removes
the record, so a red spec is never cached, and a file that passed only on a retry counts as red. The key of a spec is the digest of:

| input | what it is |
|---|---|
| `spec` | the spec file |
| `closure` | every local file its imports reach, resolved through the nearest `tsconfig.json` (aliases, `extends`), static, type-only, `import("...")`, re-export and `require` imports, JSON; a package is the lockfile's |
| `tree` | the application source it can reach: every code, configuration and data file of the jest root but the other specs, `src/tests/world/` and build output (dot folders, `node_modules`, `dist`, `coverage`) |
| `world` | the world declaration, `src/tests/world/**` |
| `lock` | the lockfiles of the jest root and the app root; records are used only on the install they name (below) |
| `stack` | `.starcistacks/application-stacks.yaml` (its `tests:` block included) and every `.starcistacks/<env>/` but its sealed `runtime/` |
| `images` | the image id docker holds for every tag, not pinned by digest, of the images the world says it started (`@starci/test-world` 2.2.12 and later; the record keeps the list); without the list, of every `image:` of the stack definition |
| `workspaces` | every file of each workspace package the lock file links, built output included; a package under `fe/` only when the back end imports it |
| `sandbox` | for a spec of a live provider, the digest of the value of every environment key it names; it stands in the combined key only, never in a record on its own |
| `versions` | the installed `@starci/test-world` and this preset, each by the content it ships and never by its version, and the version of Node |

and the kind. CRLF and LF hash alike (text is git's test: no NUL in the first 8000 bytes), so one commit keys the same on Windows and Linux. Without
`typescript` in the app there is no closure and the tree alone keys the spec.

- **`STARCI_TEST_CACHE=off`** (`--fresh`) ignores the cache and runs every file; a run that names spec paths (`jest <path>`, `--spec`) runs them whatever the
  cache says; both record the files that ran green. A run by folder (`--testPathPattern`) records like any other. A run with a test-name filter (`-t`) records
  nothing, an interrupted run records nothing for the file it was in, and a record whose inputs moved while the specs ran is taken back when the run ends.
- **The install**: when `node_modules` is not what `package-lock.json` names (npm's own `node_modules/.package-lock.json` tells), or leads into another tree
  (a linked `node_modules`, a workspace link), no record is read or written and each line says why and to run `npm ci`.
- **Live providers**: a contract spec, or any spec that calls `useSandbox`, is kept like the others, its sandbox account and address in the key by digest,
  never their value. Its `keys` must be a literal list in the spec itself, or it is never cached. A file that left a test unrun is not green: nothing is
  recorded and the line says `skipped`, `no sandbox`. No key can see a change at the provider: read the date beside `cached`, and run `--fresh` to ask again
  (before a version tag, for one).
- **Records** are in the app repository, `.starcistacks/cache/test/<kind>/<area>.jsonl` (the app root is the nearest folder holding `.starcistacks`; the area
  is the first folder of the spec below `src/tests/<kind>/`, `root` for a file directly in it), committed with the code like the check cache: one JSON line per
  spec with its app-relative path, `key`, the digests behind the key (`parts`, 16 hex each, so a run says what changed: `changed: closure, tree`), `result`
  (`passed`), `at`, the day of the green run, and `ms`, its duration (the two fields that are not a pure function of the tree); lines sorted by spec, keys sorted, LF. A record of
  a spec that no longer exists is dropped when its area is written.
- **Preflight**: a world's `globalSetup` (containers, migrations) runs before any runner could skip a file, so `@starci/jest-preset/world-cache` exports `preflight(root, kind)`, the cache's answer for every spec file of a kind with no jest process: `starci test integration|e2e|contract` asks it first and, when every file is cached, reports and starts nothing. A jest run that does not go through that verb (the app's `test:<kind>` script, jest itself, a selection of files) asks too: the preset's `globalSetup` calls the app's `global-setup.ts` only when a selected spec has to run, and the teardown follows it (`world-gate.ts`). A missing sandbox key, an unreadable record or any other doubt starts the world.
- **Report**: one line per file on stderr, `cached  <spec>  (green on 2026-12-27 in 4.2s)`, `ran     <spec>  (2.0s, changed: spec)`, `skipped <spec>  (no sandbox)` or `FAILED  <spec>  (...)`, and
  a summary with the counts, the time spent and the time the cache saved. `STARCI_TEST_REPORT=<file>` also writes `{ lines, summary }` as json.

## The unit standard in one page

Every spec-required file is unit-tested beside its subject — a `*.service.ts`, a cli command of `src/features/cli` — through `Test.createTestingModule`, with the doubles of this package and nothing else, and any other measured logic file may carry the same spec beside it:

```ts
import { Test } from "@nestjs/testing"
import { FakeClock, mockEntityManager } from "@starci/jest-preset"

const clock = new FakeClock("2026-01-01T00:00:00.000Z")
const entityManager = mockEntityManager({ findOne: [Accrual, null] })
const moduleRef = await Test.createTestingModule({
  providers: [
    CommissionService,
    { provide: entityManagerToken("core"), useValue: entityManager },   // exactly the constructor dependencies
    { provide: CLOCK, useValue: clock },
  ],
}).compile()
const service = moduleRef.get(CommissionService)
```

No `new` of the service, no `imports`, no `overrideProvider`, no `jest.mock`, no casts, no `Date.now()` and no `process.env`. The
full rules and the dependency-to-double-to-cases table are `contexts/code/be/test/`. Every
export below is on the package root (`@starci/jest-preset`); the sub-paths `./mock`, `./clock`, `./entity-manager`, `./ids`,
`./query-builder`, `./matchers`, `./cache`, `./lock`, `./event-bus`, `./queue`, `./inbox` and `./builders` exist as well.

## `mockEntityManager` and `fakeTransaction`

A strict, typed `EntityManager` double. Describe what the subject should see; every method is a `jest.fn`, and any method the
subject calls that the spec did not stub throws an error naming the method, so the absence of a stub proves the absence of that
database call. A wrong entity or SQL text throws too. `create(Entity, plain)` works without a stub.

```ts
import { mockEntityManager, fakeTransaction } from "@starci/jest-preset"

// [Entity, result], typed against the entity: `findOne: [Order, 5]` is a compile error
const em = mockEntityManager({ findOne: [Order, order], save: [Order, saved] })
expect(em.save).toHaveBeenCalledWith(expect.objectContaining({ status: "paid" }))

// a raw query: [sql, rows]
const reader = mockEntityManager({ query: ["select 1", [{ n: 1 }]] })

// lists: a list of pairs answers several calls in order
const two = mockEntityManager({ find: [[Order, [orderA]], [Order, [orderB]]] })

// a transaction: work runs with a scoped view; commits, rollbacks and writes are recorded
const tx = fakeTransaction(mockEntityManager({ save: [Order, saved] }))
await service.place(params)                       // service calls em.transaction(async (manager) => ...)
expect(tx.commits).toBe(1)
expect(tx.committedWrites).toHaveLength(1)        // after a throwing body: tx.rollbacks, tx.rolledBackWrites, tx.outcomes
```

The stubbable methods are `findOne`, `findOneBy`, `findOneOrFail`, `findOneByOrFail`, `find`, `findBy`, `findAndCount`,
`findAndCountBy`, `count`, `countBy`, `exists`, `existsBy`, `save`, `remove`, `softRemove`, `recover`, `insert`, `update`, `upsert`,
`delete`, `softDelete`, `restore`, `increment`, `decrement` and `query`. `fakeTransaction(em)` returns `{ em, outcomes, commits,
rollbacks, committedWrites, rolledBackWrites }`. A write is a write method, a `query` of a DML statement, or a `query` that calls a
migration's database function the way `callDbFunction` does (`SELECT * FROM "public"."inbox_claim_event"($1, $2)`, any schema but
`pg_catalog`); any other `SELECT` is a read.

## `fakeQueryBuilder` and `queueQueryBuilders`

The double of `createQueryBuilder(Entity, "alias")`, the builder a service reads with. Every chained method records
`{ method, args }` and returns the builder; a terminal (`execute`, `getMany`, `getOne`, `getRawMany`, `getRawOne`, `getCount`,
`getManyAndCount`) resolves the answer the spec gave it, and a function answer is called when the terminal runs.

```ts
import { mockEntityManager, queueQueryBuilders } from "@starci/jest-preset"

const em = mockEntityManager()
const [open] = queueQueryBuilders(em, [{ getMany: [order] }])   // one fake per createQueryBuilder call, in order
await service.listOpen(owner)
expect(open.callsOf("where")).toEqual([["o.ownerId = :owner", { owner }]])
```

## `fakeCache(clock)`, `fakeLock(clock)`, `recordingEventBus()` and `recordingQueueOutbox()`

```ts
const clock = new FakeClock("2026-01-01T00:00:00.000Z")

const cache = fakeCache(clock)     // JSON round trip; TTL from the clock
await cache.set({ key, args: ["u1"], value: profile })   // the typed-key port: get/set/del({ key, args, value })
await cache.get({ key, args: ["u1"] })
await cache.set("raw-key", value, 60_000)                // the cache-manager shape: get(text), set(text, value, ttlMs)
cache.has({ key, args: ["u1"] })                          // a live entry exists
cache.ttlOf({ key, args: ["u1"] })                        // seconds left (rounded up), null when absent or expired
cache.keys()                                              // the texts of the live entries
clock.advance(301_000)                                    // entries with a 300 s TTL are now expired

const lock = fakeLock(clock)       // acquire, contention, release, expiry, growing fence
const grant = await lock.acquire({ name: "writer", holder: "a", ttlMs: 30_000 })   // null when held by another
lock.isHeld("writer"); lock.holderOf("writer"); lock.fenceOf("writer")
await lock.release({ grant })

const bus = recordingEventBus()   // publish(event, tx): the EventBus port
bus.events          // what the outbox would hold: the first publication of each (event name, event id)
bus.writes          // every event published, duplicates included
bus.entries         // every publication with its tx and `inTransaction`
bus.allInTransaction; bus.eventsOf(OrderPlacedEvent); bus.clear()
bus.setPendingRetries(2)                    // what pendingRetries(eventClass) answers
bus.queueDeadLetters(letter)                // what deadLetters(eventClass) hands out; bus.requeued keeps requeue(id) calls
bus.failNext("publish", new Error("down"))  // the next call of that operation rejects once

const queueOutbox = recordingQueueOutbox()  // write(tx, queue, payload): the QueueOutbox port
queueOutbox.jobs; queueOutbox.jobsOf("mail"); queueOutbox.entries; queueOutbox.allInTransaction

const inbox = fakeInbox()                // the delivery side, the twin of the recording outboxes
await inbox.claim("acme-pay", "e-1")     // true the first time, false for the same pair until it is released
await inbox.release("acme-pay", "e-1")   // gives the claim back: the next claim answers true
inbox.seen("acme-pay", "e-2")            // a redelivery: the next claim of the pair answers false
inbox.claims; inbox.claimed; inbox.released; inbox.failNext("claim", new Error("db down")); inbox.clear()
// claimRow: the EntityInbox claim that inserts the receipt row only for the winning claim and answers its id
await inbox.claimRow("webhook.acme-pay", "e-3", tx, { entity: AcmePayInboxEntity, row: (deliveryId) => ({ deliveryId }) })  // "receipt-1"
inbox.receipts                           // every inserted receipt: id, source, eventId, entity, row, tx, inTransaction
inbox.receiptExists("webhook.acme-pay", "e-4") // the receipt row is already there: the winning claim inserts nothing, answers undefined

const clientInbox = fakeInbox(clock)     // the driven clock stamps client claims for retention tests
await clientInbox.runClient({ principalId: "p-1", operation: "checkout.place", idempotencyKey: "key-1", request: { quantity: 2 } }, tx, async () => ({ kind: "ok", value: { orderId: "o-1" } }))
clientInbox.clientEntries               // every client claim with its tx and inTransaction flag
await clientInbox.sweepClients(cutoff, tx)
clientInbox.sweeps                      // every sweep attempt's cutoff, tx and inTransaction flag, failures included
```

Client repeats replay the stored JSON outcome, including a refusal; a different request for the same namespace and key
rejects with `IDEMPOTENCY_KEY_REUSED`. Concurrent repeats wait for the first effect. A rejected effect gives its claim back.
Delivery `release` preserves client receipts and their outcomes.
The double records the transaction passed to it; a later outer transaction rollback needs real database integration proof.
Without a clock, client claims use the Unix epoch. The sweep removes one bounded batch of completed expired client claims
and preserves delivery claims.

## `builder`, `fakeIds` and the Outcome matchers

```ts
import { builder, fakeIds } from "@starci/jest-preset"

const options = builder<CommissionOptions>({ bps: 3000, enabled: true })   // a function returning the defaults with overrides applied
const disabled = options({ enabled: false })
const ids = fakeIds()             // ids.next() === "00000000-0000-4000-8000-000000000001", then ...0002; ids.issued, ids.reset()

expect(outcome).toBeRefused("COMMISSION_SELF_REFERRAL")                     // { kind: "refused" } with this code
expect(outcome).toBeRefused({ code: "PLAN_LIMIT", params: { max: 3 } })    // and these params
expect(outcome).toSucceedWith(accrual)                                      // { kind: "ok" } whose value equals `accrual`
```

The matchers are installed in the unit project only (`setupFilesAfterEnv`); their types are declared globally by importing the
package.

## `mock<T>()`

Replaces `{ ... } as unknown as T`.

```ts
import { mock } from "@starci/jest-preset"

const repo = mock<UserRepository>({ name: "users" })       // overrides may be partial
repo.find.mockResolvedValue({ id: "a" })                   // typed against UserRepository["find"]
const service = new UserService(repo)                       // assignable wherever a UserRepository is required
expect(repo.find).toHaveBeenCalledWith("a")
```

Every property read yields one stable `jest.fn()`, created on first read. The double is not thenable, so returning it from
an async function does not hang; `then`, `toJSON` and Symbol keys read as absent. A value you pass in `overrides` wins. Wrong
stubs (`repo.find.mockResolvedValue(1)`) and members the type does not have are compile errors. Fixtures use it instead of
`as never` and `as unknown as`.

## `FakeClock`

The test double for the injected `Clock` port (`platform/clock`). Business code asks `clock.now()` instead of reading
`Date.now()` or `new Date()` ambiently (`no-ambient-clock`, `@starci/eslint-canon-be` R79 `BE_AMBIENT_CLOCK`); a spec
drives time explicitly instead of sleeping for real or racing the wall clock.

```ts
import { FakeClock } from "@starci/jest-preset/clock"

const clock = new FakeClock("2026-01-01T00:00:00.000Z")   // starts at a chosen instant; no argument starts at real now
const service = new PlanService(clock)

clock.advance(60_000)          // move the clock forward (or back, with a negative value) without a real sleep
clock.set("2026-06-15T00:00:00.000Z")   // jump to a chosen instant, e.g. to drive a scheduled job
expect(clock.now().toISOString()).toBe("2026-06-15T00:00:00.000Z")
```

`FakeClock` satisfies the `Clock` port structurally (`{ now(): Date }`); no cast is needed to inject it in place of the
real clock.
