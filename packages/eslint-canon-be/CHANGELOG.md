# Changelog

Versioned history starts at beta; earlier history is in git.

## 3.28.32 - 2026-12-26

- Added: `job-effect-piece` refuses a database call inside what is handed to `outsideCall` of `@starci/jobs`: a failing database would read as a request that was never sent.
  App follow-up: move the read before `outsideCall` (`beforeActing`), the write after `Effects.once`.
- Changed: `job-progress-shape` counts a guard registered by `useExisting` as well as `useClass` and lets that registered guard call `assertMayFollow` outside the door folder; `job-effect-piece` names `outsideWork` as the way out for an operation that keeps database work beside its request, and does not judge database calls inside it.
- Added: `job-progress-shape` holds the one job-progress door (a job with `progress` needs it, it needs such a job and a registered access guard, it alone follows jobs and calls nothing else) and refuses a hub call in `features/jobs`; `realtime-read-only` knows `JobFollow`, and `realtime-topic-scope` judges what a follow request names.
  App follow-up: none while no job declares `progress`.

## 3.28.31 - 2026-12-26

- Changed: the rules on jobs, outside acts and text for people know the types of `@starci/jobs` as they know those of an app's own `platform/jobs`, `platform/effects` and `platform/queue`: `FencedProcessor`, `JobStep`, `defineJob`, `JobProgressTopic`, `Effects`, `OutsideReads`. Without it an app that adopts the package would lose them in silence. App follow-up: none.

## 3.28.30 - 2026-12-25

- Changed: `third-party-import-owner` counts `@starci/monitor` among the shared words of a back end, as `@starci/common`: a metric is declared beside the code it measures.
- Changed: `spec-infra-double-from-kit` honours the `kit` of an entry. A spec answers `MONITOR` with `createTestMonitor()` of `@starci/monitor/testing`, not with `mock<Monitor>()`.
  App follow-up: none for an app without `@starci/monitor`; one that takes it writes that double in every spec that provides `MONITOR`.

## 3.28.29 - 2026-12-25

- Added: `worker-stall-limit` (R466, `BE_WORKER_STALL_LIMIT`). A BullMQ `Worker` names `maxStalledCount: Number.MAX_SAFE_INTEGER`, so that only the database ends a job (`contexts/code/be/jobs/start-count.yaml`). A type cannot hold it: BullMQ types the option as an optional number and gives up after one stall by itself.
  App follow-up: name it on every `new Worker(...)`. It is red in starci-next (`be/src/modules/platform/queue/bullmq-queue-transport.client.ts`) and green in nivoos v1.0.0.

## 3.28.28 - 2026-12-24

- Changed: the messages and comments name the truth that answers, `contexts/<folder>/<question>.yaml`. App follow-up: none.
- Fixed: `input-bounded` no longer accepts, or asks for, `@ValidateNested()` with `@Type(() => Object)`: with the validation pipe it refuses every filled object. The pair counts only when `@Type` names a class with validated properties; a free-form object owes `@IsObject()` and `@MaxJsonBytes(n)` of `platform/graphql`, a list of them also `@ArrayMaxSize` and `@IsObject({ each: true })`, a JSON value `@MaxJsonBytes(n)`. App follow-up: an app whose `platform/graphql` has no `MaxJsonBytes` adds it (the scaffold now writes `graphql.decorators.ts`), then changes each reported field.
- Changed: a TypeORM migration has no exemption left. `named-entity-manager-only` and `no-repository-class` judge a class implementing `MigrationInterface` like any other, and `no-runtime-schema`, `no-interpolated-sql` and `file-size-growth` judge a file in `persistence/migrations/`; the schema changes by `db/migrations/<connection>/*.sql`. App follow-up: none, no app has a TypeORM migration.
- Removed: `migration-down-reversible` (R74, `BE_MIGRATION_REVERSIBLE`). It judged TypeORM classes in `persistence/migrations/`, a folder the slots forbid; an app's migrations are SQL files in `db/migrations/`. App follow-up: none, no app names the rule.
- Changed: the README and the code comments name the managed templates where they named `starci app sync`.

## 3.28.27 - 2026-12-24

- Changed: built and tested against @starci/hfs 6.18.79; no rule changes.

## 3.28.26 - 2026-12-24

- Changed: built and tested against @starci/hfs 6.18.78; no rule changes.

## 3.28.25 - 2026-12-22

- Distinguish numeric enum tags from secret values when a member name ends in Token.

## 3.28.24 - 2026-12-22

Resolve global fetch and JSON calls, distinguish deferred transaction closures, require a numeric query bound through options and spreads, and scope synchronize to TypeORM.

## 3.28.23 - 2026-12-21

A declared combined webhook intake can return its typed receipt outcome directly after verification.

## 3.28.22 - 2026-12-20

- `file-size-growth` (R20 `HFS_SIZE_GROWTH`) reads the 2000-line file budget of @starci/hfs 6.18.42 (was 500): `size-budget.spec.ts` asserts the shipped budget is 2000 under `hardGrowth`, and its born and grew cases are sized against it (a file of 2001 lines is born over budget). No rule, level or option changed.

## 3.28.21 - 2026-12-18

- `imports-first` (R462, `HFS_IMPORTS_FIRST`) at error: every import of a module comes before its other statements (the directive prologue aside); compiled to CommonJS a statement above an import read its binding before it existed ("Cannot access 'clock_1' before initialization"). The fix moves the imports up and never moves another statement. The plugin entry imports its appended laws (A21, A06) at the top.

## 3.28.20 - 2026-12-17

- `no-non-ascii-source` (R89): a string or template literal that decodes, through a `\uXXXX`, `\u{...}` or `\xXX` escape, to a Vietnamese letter, an emoji, an ornament or any non-ASCII letter or combining mark is refused like the letter itself (message `escapedText`). Escapes that decode to a control, whitespace, zero-width or punctuation character, regex literals, JSX attribute text and `String.raw` text are not letters and pass; the catalog and i18n fixture slots stay exempt.

## 3.28.19 - 2026-12-17

- `rest-door-needs-a-reason` and `rest-route-declared` (R278): `PublicReason.PublicAsset` is a REST door reason for anonymous static files (a site's files for its visitors). It is evidence only when the door keeps the promise: `@Public({ reason: PublicReason.PublicAsset })` on the route or its controller, every route decorator `@Get` or `@Head`, no `@Body`/`@Session`/upload parameter, no `@Headers()` map or `@Headers("authorization" | "cookie")`, no read of an `authorization`, `cookie`, `cookies`, `signedCookies` or `session` member or header name anywhere in the controller, and no `CommandBus` or `EventBus` injected (the read side only).
- `auth-door-strict-rate-tier` (R42): a `PublicAsset` door stays on a per-address tier, the default or `RateTier.Strict`; `RateTier.Account` is refused (message `address`).

## 3.28.18 - 2026-12-17

- `empty-options-type` (R45): an exported options type of a `*.options.ts` that is `Record<string, never>`, a written-out `Record<never, never>` or an empty interface is `EmptyOptions` from `@starci/common`; the autofix rewrites the declaration and adds the type import.
- `no-shared-mutable-state` (R45): no non-`readonly` `static` class property and no assignment to a static member (`Class.field =`, `this.field =` in a static method or block, `this.constructor.field =`); `no-module-let` keeps the module-scope half. State lives on an instance made once per app and handed over by DI value.
- The `module-registration` message names `EmptyOptions` for a module with no options.
- `rest-door-needs-a-reason`, `rest-route-declared` (R278): `PublicReason.PodBearer` is REST door evidence when the route reads its bearer (`@Headers("authorization")` of `@nestjs/common`); without that read the reason proves nothing.
- `auth-door-strict-rate-tier` (R42): a `PodBearer` door is exempt from the strict tier but owes `RateTier.Account`, the per-identity tier (message `identity`); no tier, the default or the strict tier is refused.
- `no-ambient-clock` (R79), `no-ambient-id` (R142): a root package's one composition root, declared as `"starci": { "runtime": { "name", "file" } }` in its manifest (`@starci/hfs` 6.18.1), is exempt; every other file of the package stays judged.
- `no-module-ref` (R85): the message names the one legal lazy form, `LazyRef` / `@InjectLazy` of `@starci/nest-kit` 0.2.7; the rule stays strict.
- `input-bounded` (R42): a JSON scalar field of `platform/graphql` (`@Field(() => X)`, X a `GraphQLScalarType` declared there) is bounded by `@MaxJsonBytes(n)` of `platform/graphql` (positive integer literal); `@ArrayMaxSize` does not count there (the emitter refuses it on a scalar), message `json`.

## 3.28.17 - 2026-12-17

- Align `@starci/hfs` dependency range to `~6.18.0` for the `.mts` extension/script clean cut and narrowed `context-owner` `AuthGuard`/`CredentialGuard` check.

## 3.28.13 - 2026-12-16

- Exclude the five BE-side-only capability-ownership rules (`infra-import-owner`, `third-party-import-owner`, `no-direct-env-read`, `cli-owner`, `no-folder-reexport`) from `starciBePackagesConfig` (`tier === "package"`, `ownerOf(file) === null` per `@starci/hfs/runtime/scripts/hfs/view.mjs`), while keeping all five active at `error` on `starciBeConfig` (`be/`). Build `packageRecommended` after the appended A21/A06 registrations so `function-line-budget`, `edge-hardening`, `health-ready`, and `jwt-alg` are included.

## 3.28.12 - 2026-12-16

- Require ESLint `>=10` (`10.17.0`), align `@typescript-eslint/*` to `^8.76.0` and `typescript` to `5.9.3`, and read `context.filename` and `context.sourceCode` directly without legacy fallbacks.

## 3.28.11 - 2026-12-16

- Worker apps own message and queue transports (`composedBy: [worker]`) and background work (`BE_BACKGROUND_UNOWNED`); api apps serve doors only.
- Treat `server` apps whose declared `transports` include `http` or `graphql` as HTTP-serving apps in edge hardening (`BE_CORS_ALLOWLIST`, `BE_SECURITY_HEADERS`, `BE_TRUST_PROXY`), health signal checks (`BE_HEALTH_SIGNALS`), and REST transport detection (`servesRest`).
- Cover `@starci/bus` ownership (`platform/event-bus`, `integrations/bus`) and forbid direct `eventemitter2` and `nats` imports under `infra-import-owner` (`R90`).
- Remove `jobs-scheduler-owner` (`R335`, `BE_JOBS_SCHEDULER_OWNER`) and forbid `@nestjs/schedule` and `cron` everywhere in `be` under `infra-import-owner` (`R90`).
- Accept `cron` alongside `everyMs` on `QueueSchedulerDefinition` in app composition checks.

## 3.28.10 - 2026-12-16

- Describe ambient id and clock rules in present tense.

## 3.28.9 - 2026-12-11

- Changed: version only, for the lite-word removal and doc edits of h-no-lite and h-no-lite-2; no behaviour change.

## 3.28.8 - 2026-12-10

- Changed (h-multi-db, owner 2026-12-10, strict, no legacy): databases are named, none is `primary`. `must-inject-entity-manager` accepts only `InjectEntityManagerOf("<name>")` with the name a string literal that a declared database spells (it replaces `Inject<Conn>EntityManager`); `one-connection-per-database` now holds one injector, `InjectEntityManagerOf` of `platform/database/database.decorators.ts` (raw `InjectEntityManager`, `InjectDataSource` and `getEntityManagerToken` live there, in the cli and in the test database fixture), and `database.config.ts` reads only keys of a declared database prefix (`<NAME>_DB_URL` and its siblings, literal or `${prefix}_<NAME>`); `injector-shape` lets `InjectEntityManagerOf(name)` of the database capability take its one name parameter; `no-string-token` no longer asks for a `<conn>.connection.ts` constant (the `connection` message is gone). The entity registry is `<NAME>_ENTITIES` per database (`CORE_ENTITIES`); fixtures and specs use `core` and `database.decorators.ts`.

## 3.28.7 - 2026-11-27

- Released (train 2026-11-27): the `no-domain-error-logged` and `catch-must-account` `loggedAndThrown` rules of h-logging-enforce, listed under 3.28.6, landed after 3.28.6 was published (npm's 3.28.6 is commit 3627d3358 and lacks them); this version carries them.

## 3.28.6 - 2026-11-25

- Added (h-logging-enforce, BE-ERROR-4): `no-domain-error-logged` refuses a `Logger.error` whose cause is typed as a `DomainError` (built in place, held in a variable of that type, or narrowed by `instanceof`) outside `platform/errors`; and `catch-must-account` refuses, as `loggedAndThrown`, a catch that both logs through the `Logger` and lets a throw escape, outside `platform/errors`, `platform/logging`, `platform/cqrs` and `platform/jobs`.
- Added (h-coverage-tiers): `levels`, the level of every rule the config sets (its own and the borrowed ones), which the check cache of @starci/hfs replays findings at.
- Changed (h-coverage-tiers, owner 2026-11-25, PROJECT-LINT-6): the pure style rules ship at `warn` (`STYLE` of lib/config.ts): `@typescript-eslint/array-type`, `require-export-jsdoc`, `require-enum-member-jsdoc`, `require-public-member-jsdoc`, `no-restated-name-jsdoc`, `no-version-in-name`, `no-default-export`. Every bug and architecture rule stays `error`; the factory refuses a recommendation in which any rule is at another level than its canon level.

## 3.28.5 - 2026-11-25

- Back-end canon lint rules for apps on @starci/hfs.
- The rules read type arguments in the current parser spelling only (`typeArguments`).
