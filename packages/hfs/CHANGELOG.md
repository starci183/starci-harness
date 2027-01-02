# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 6.20.22 - 2027-01-03

- Changed: the comment of the template `account-doors.port.ts` says only how the doors work today. App follow-up: `starci app sync` writes the file again.
- Changed: the pins name `@starci/grammar` 0.68.13. App follow-up: none.

## 6.20.21 - 2027-01-03

- Changed: the pins name `@starci/grammar` 0.68.12. App follow-up: none.

## 6.20.20 - 2027-01-02

- Added: `images.yml` builds a Dockerfile that declares `ARG APP_COMMIT` with the commit it is built at, so a running image can say which code it is (`@starci/monitor` reads `APP_COMMIT`). It is no part of the source key: a reused image keeps the commit that built it, the same source but maybe an older commit than its `sha-` tag. App follow-up: `starci app sync` writes `images.yml` again; to use it, `ARG APP_COMMIT=unknown` and `ENV APP_COMMIT=$APP_COMMIT` last in the final stage of the Dockerfile.

## 6.20.19 - 2027-01-02

- Changed: the pin of `@starci/grammar` is 0.68.11. App follow-up: none.

## 6.20.18 - 2027-01-02

- Changed: the pins of `@starci/gallery` and `@starci/grammar` are 0.2.10 and 0.68.10. App follow-up: none.

## 6.20.17 - 2027-01-02

- Changed: the pin of `@starci/grammar` is 0.68.9. App follow-up: none.
- Added: `@SameHostOrigin({ takesCookie: true })` in the back end skeleton (`platform/http-security`): a door that takes its own page only may say that it reads a cookie of its own, and then takes a request that carries one. The page still has to be an `https` page of the very host; without the word such a door refuses every cookie as before, and no other door changes. App follow-up: `starci app sync` brings the new `origin.guard.ts`; an app that has the decorator takes `SameHostOriginMark` and `SameHostOrigin` of `http-security.decorators.ts` from the skeleton with it.

## 6.20.16 - 2027-01-02

- Changed: the pins of `@starci/jest-preset` and `@starci/test-world` are 3.2.1 and 2.4.0. App follow-up: none.

## 6.20.15 - 2027-01-02

- Changed: the pin of `@starci/grammar` is 0.68.8. App follow-up: none.

## 6.20.14 - 2027-01-02

- Changed: the pin of `@starci/grammar` is 0.68.7. App follow-up: none.

## 6.20.13 - 2027-01-02

- Fixed: `app stack status` and `app stack verify` of a dev environment name no gallery that nobody started. `up` leaves it out on purpose, and the table still called it a failure. App follow-up: none.
- Changed: the pin of `@starci/grammar` is 0.68.6. App follow-up: none.

## 6.20.12 - 2027-01-02

- Changed: the pins of `@starci/grammar` and `@starci/eslint-grammar` are 0.68.5 and 0.68.1. App follow-up: none.

## 6.20.11 - 2027-01-02

- Changed: the pin of `@starci/grammar` is 0.68.4. App follow-up: none.

## 6.20.10 - 2027-01-02

- Changed: the pin of `@starci/grammar` is 0.68.3. App follow-up: none.

## 6.20.9 - 2027-01-02

- Changed: the pin of `@starci/ai-router` is 0.15.0. App follow-up: none.

## 6.20.8 - 2027-01-02

- Changed: the pin of `@starci/eslint-canon-be` is 3.29.3. App follow-up: none.

## 6.20.7 - 2027-01-02

- Changed: `starci app db migrate` refuses with `DB_MIGRATION_NAME` a migration whose stamp is no UTC time (a minute 60, a month 13), before it asks the database anything. Only the structure check said so. App follow-up: none; `starci app db new` stamps a migration.
- Changed: the pins of `@starci/grammar` (0.68.2) and `@starci/auth` (0.11.2). App follow-up: none.

## 6.20.6 - 2027-01-02

- Changed: the pin of `@starci/grammar` is 0.68.1. App follow-up: none.

## 6.20.5 - 2027-01-01

- Fixed: the doors `/auth/reset` and `/auth/confirm` ask no least length of the token of a link, and at most 2048 characters. A link the mail program cut short answered 400, which no page knows; it is now looked up and answered as any link that is not one. App follow-up: an app with the sign-up by mail takes the two managed files the app check shows.

## 6.20.4 - 2027-01-01

- Added: the law `app-unmonitored` (`HFS_MONITOR_MISSING`, a warning). Every program of `be/apps` registers `MonitorModule` of `@starci/monitor`, a Next app starts it in `src/instrumentation.ts` and `src/instrumentation-client.ts`, and a prod unit on Docker Swarm names each part of the monitoring centre: numbers (Prometheus), logs (Loki), traces (Tempo), errors (`GLITCHTIP_DSN`), the measurers of its PostgreSQL, Redis, MinIO and Qdrant, the probe from outside and who is told. On Kubernetes a values file of the unit sets `monitoring.enabled: true`. App follow-up: register what is missing, or name the program in `unmonitored`.
- Added: `unmonitored` of `application-stacks.yaml`: a program that cannot be watched, with its reason (`personal-machine`, `child-process`, `foreign-code`) and, where there is one, the program that measures it. App follow-up: none.
- Added: the measurer of a Redis takes a password: `exporters: [{kind: redis, service, password: {member, key}}]`; it now has a health check. App follow-up: none.
- Changed: a new app, and a program added to one, starts monitored; each part stays off without its setting. App follow-up: none.

## 6.20.3 - 2027-01-01

- Fixed: `starci app check --gate hfs --files` judges the `shape.yaml` and `shape.json` beside a named file. A wrong record passed there and was first refused by the check of the whole repository. App follow-up: none.
- Changed: the pins of `@starci/grammar`, `@starci/eslint-grammar` 0.68.0, `@starci/eslint-canon-fe` 9.23.6, `@starci/stylelint-canon` 2.10.15 and `@starci/gallery` 0.2.9, and of `@starci/jest-preset` 3.2.0. App follow-up: none.
- Fixed: the progress of the `test` gate counts the spec files Jest has finished, where it stood at 0 until the run ended. A step that cannot count, as the `hfs` gate or the `test` gate beside a CLI before 2.2.1, says `running` and for how long. App follow-up: none.
- Removed: the priority of the steps of `app check`, which the CLI no longer reads, and the list of generated files that went into the keys of kept results. App follow-up: none.

## 6.20.2 - 2027-01-01

- Changed: the pins of `@starci/grammar` 0.67.2 and `@starci/gallery` 0.2.8. App follow-up: none.

## 6.20.1 - 2027-01-01

- Changed: the pins of `@starci/grammar` 0.67.1 and `@starci/gallery` 0.2.7. App follow-up: none.

## 6.20.0 - 2027-01-01

- Changed: `starci app check` keeps nothing of a run. The `test` gate runs every unit spec each time, as the other gates judge everything each time: it runs the app's Jest once in the form of a CI shard, merges the coverage report with `@starci/jest-preset/merge` into `be/coverage/lcov.info` and judges that. The lines, functions and branches are the same as before; the hit counts are now Jest's own. The records of the unit specs, their store, their keys and the counts of reused specs are gone. A red exit of Jest that no spec explains is an error.
- Removed: `--fresh` of `starci app check` and `starci app check --release`: every run is one. App follow-up: old: `starci app check --fresh` in a package.json script, a hook or a workflow; new: `starci app check`; edit: delete the flag, which is refused as `unknown flag --fresh`.
- Removed: `heavyMemoryMiB` of `.starcistacks/application-stacks.yaml`, the memory figures of the check's commands. The memory a deployed service reserves and is limited to stays as it is. App follow-up: old: a block `heavyMemoryMiB:` in that file; new: none; edit: delete the block, which the `hfs` gate refuses as `$.heavyMemoryMiB: unknown key`.
- Changed: a command handed to starci-harness says what it is, where it runs, its environment, its time budget, its output limit and its workers, and no longer a cache mode, a folder to measure or whether it may be stopped to be measured. `managed/format` and the rules pass take their threads from the cores alone, at most four and two. App follow-up: none.
- Changed: the fast checks of an urgent release run each time; a green row an earlier run of the release check left for the commit is not taken. The rows of one release run that `app check` already judged still take its verdict. App follow-up: none.
- Removed: the export `@starci/hfs/install-record`, which nothing outside the package reads. App follow-up: none.
- Fixed: `starci app db migrate --execute` and `db post-cutover` apply every pending file through one start of psql, where each file cost one: seconds each when the client is a throwaway container. Each file keeps a transaction and a connection of its own with its row in the ledger; the first red file ends the run, the ones before it stay applied and recorded, and the message names the file, its line and how many came before it. App follow-up: none.
- Fixed: `HFS_DIST_DRIFT` takes the harness's own variables in a rendered chart (`STARCI_…`, as `STARCI_LOCAL_ROOT` of a job that runs its image, and `CI`) as declared, from the one list `ENV_PLAIN_UNREAD` already leaves alone. App follow-up: none.

## 6.19.6 - 2027-01-01

- Changed: `BE_SCHEMA_PLACE` tells the parts of a schema file from logic: a table of zod schemas, an arrow function whose written result is a `z.ZodType` and a constant the file's own schemas read are parts of the declaration. What reads the world, parses, throws or computes a value for others stays refused, and a chain that parses, which passed for a schema, is refused now. App follow-up: old: `export const readOrder = order.safeParse(input)` in `<name>.schema.ts`; new: the schema alone there; edit: move the parse to the reader that imports the schema.
- Fixed: a spec that names zod is no schema: `BE_SCHEMA_PLACE` leaves `*.spec.ts` alone. App follow-up: none.
- Changed: `HFS_NIVOOS_UNDECLARED` names a root package on the nivoos SDK that holds an entry `<name>.package.ts`, a cell or a flow. A library on the SDK builds no seed: it is a plain root package. App follow-up: old: such a library under hfs.json `sides.nivoos.packages`, without an entry to build; new: not listed there; edit: take its line out and run `starci app sync`.
- Changed: `BE_TRANSPORT_SHAPE` takes a GraphQL type that two or more features use, straight or through another type or a mapper of the folder, in `be/src/modules/platform/graphql/<name>.type.ts`; one of a single feature or of none stays refused there. App follow-up: move a type the finding names to the feature it names, or delete it.
- Fixed: a stand-in door of a spec is no door: `BE_TRANSPORT_SHAPE` and `BE_DEFAULT_DENY` leave the decorators of specs alone. App follow-up: none.
- Added: `HFS_LOCKFILE_STALE`: the `hfs` gate refuses a tracked `package-lock.json`, the root one or a nested one, whose own entries state other ranges than the `package.json` files they stand for, which `npm ci` refuses only at install. App follow-up: old: a lock left behind its manifest; new: a lock that states its ranges; edit: `npm install --package-lock-only` in the folder the finding names, and commit the lock.
- Fixed: `HFS_DEP_VERSION_SKEW` reads a root lock of any size; above 1 MB it looked for no nested copy and said nothing.
- Fixed: `HFS_PACKAGE_UNUSED` reads the manifest of a back-end app with what the shared modules it ships use. App follow-up: none.
- Changed: the pins of @starci/grammar 0.67.0, @starci/eslint-grammar 0.67.0, @starci/eslint-canon-fe 9.23.4, @starci/stylelint-canon 2.10.14 and @starci/gallery 0.2.6. App follow-up: none.

## 6.19.5 - 2027-01-01

- Changed: the pins of @starci/grammar 0.66.3, @starci/eslint-grammar 0.66.1 and @starci/gallery 0.2.5. No rule changed. App follow-up: none.

## 6.19.4 - 2027-01-01

- Fixed: `TYPES_PACKAGE_BUILD_FAILED` tells the last lines of the build itself, not the ones npm closes with, which say where it ran and not why.
- Changed: the pins of @starci/grammar 0.66.2, @starci/gallery 0.2.4 and @starci/eslint-canon-fe 9.23.3. App follow-up: none.

## 6.19.3 - 2027-01-01

- Changed: the pins of @starci/grammar 0.66.1 and @starci/gallery 0.2.3. No rule changed. App follow-up: none.

## 6.19.2 - 2027-01-01

- Changed: the `hfs` gate reads and parses each file once and judges the sides of an app on two threads more, as far as the cores and the free memory allow. On an app of 14,600 files it takes 24 to 34 seconds where it took 108, on a small one 5 where it took 17, with the same findings and no more memory. App follow-up: none.
- Changed: `FE_SOURCE_FORM` tells a component's place by what it uses: one that uses something of its app stays in the app, one that uses nothing of it lies in the shared package. App follow-up: none.

## 6.19.1 - 2027-01-01

- Changed: the boot proofs of `starci app ci boot` start an app of kind `cli` or `client-cli` as nest-commander does, with its module around the app's root; what an app prints while it is composed no longer hides the answer. App follow-up: none.
- Changed: `BE_BOOT_ENTRY_UNJUDGED` is an error: an entry nobody could judge is no proof. App follow-up: give `boot.env` the stub values the entry reads.
- Changed: the two managed tsconfig files of the back end leave `fixtures/e2e/packages` out where an app has such packages. App follow-up: `starci app check`, then make the two files what it says.
- Fixed: a request hook that reads page after page with `swr/infinite` is a request hook (`FE_HOOKS_ARE_HOOKS`). App follow-up: none.
- Fixed: a clock time on a drawn page, a brand file or a debt file is no cron line, and a loop that pauses under ten seconds brings a process back and is no schedule (`HFS_HOST_CRON`, `HFS_DEPLOY_SCHEDULER`). App follow-up: none.

## 6.19.0 - 2027-01-01

- Removed: the gallery of screens, the root folder `gallery/`: its slots, managed files and `managedWhen: screen-gallery`, the checks of `screen.yaml`, `explain.md`, `links.json`, `flows.json` and `.starcistacks/canvas/design.json` with their codes, and the `pick` key of a `shape.yaml`. App follow-up: delete the root `gallery/`, `design.json` and every `pick` of a `shape.yaml`, then `starci app sync`.
- Removed: the dotenv sealed member `<member>.enc`; a member is `<member>.enc.yaml`, and the sops-free bootstrap sealer writes sops YAML. App follow-up: before this release's `hfs`, move each `.enc` member to `.enc.yaml` with the previous one (`starci app secret split --execute`).
- Removed: `packages/<name>/slots.yaml`, the `ext/hfs/`, `ext/lint/` and `ext/checks/` spellings of an extension and `rules/<name>.mts` under the engine's old folder. App follow-up: declare a package's slots in `ext/manifest.json` `packages`; extension files stand under `ext/rules/{hfs,eslint,project}/`.
- Removed: the refusals written for a form that is gone (`db.appRole`, `db.destructiveRulings`, `db.baselineReset`, `starci.errorBase`, `app check --level`, per-database files, `reads` and `refs` of a project check): each is now an unknown key, an unknown flag or the ordinary line. App follow-up: delete any you still have.
- Removed: the backfill files of the inbox pattern (`client-outcome-backfill`, `delivery-claim-backfill`, `delivery-claim-release`). App follow-up: none.
- Changed: `HFS_BYPASS_MARKER` reports every suppression comment of a TypeScript source too: Sonar, coverage and Prettier ones beside those of ESLint and TypeScript. App follow-up: fix the cause and delete the comment.
- Changed: a path the shape refuses gets one line; only the findings about a secret, money, customer data or a server stay beside it. App follow-up: none.
- Changed (back end, app root): a required or unknown file, folder or app is told by the slot alone, one line for an unknown folder. Removed: `HFS_ROOT_ENTRY_FORBIDDEN`, `HFS_ROOT_ENTRY_MISSING`, `HFS_SRC_LAYOUT_INVALID`, `HFS_APP_LAYOUT_INVALID`, `HFS_MODULE_TIER_INVALID`, `BE_FEATURE_LAYOUT_INVALID`. App follow-up: none.
- Changed: spec placement, spec index, test infrastructure, module composition and the SSE door each have one judge. Added: `BE_TEST_INFRA`, `BE_UNIT_SPEC_MISSING`, `BE_SPEC_INDEX_MISSING`, `BE_MODULE_COMPOSITION`, `BE_DOOR_UNTYPED`. Removed: `BE_SSE_DOOR_PLACEMENT`, `BE_REST_ROUTE_UNDECLARED`. App follow-up: none.
- Changed: cron lines, sealed files and plaintext secrets have one judge each, which holds what the removed ones held. Removed: `HFS_AGE_KEY_CUSTODY`, `HFS_SECRET_PLAINTEXT_FILE`. App follow-up: none.
- Changed: a driver an `@starci` package wraps is one `BE_INFRA_OWNER` line naming the package, in `be/packages` too; `child_process`, `execa`, `cross-spawn`, `prom-client`, `@sentry/node` and `@opentelemetry/sdk-node` are in the table. Removed: `fetch`, `setTimeout`, `setInterval` as keys, `HFS_PACKAGE_BYPASS` and `HFS_PACKAGE_OWNER` for a plain driver import of the back end. App follow-up: none.
- Changed: the in-process event bus is `BE_EVENT_IN_PROCESS`, a declared log push with no transport is `BE_LOG_PUSH_MISSING`, a feature that imports a feature is `BE_FEATURE_IMPORTS_FEATURE` alone, a sibling app `BE_SERVICE_ISOLATION` from the tier rule. Removed: `BE_KIND_ISOLATION`, `BE_CONFIG_OWNER`, `BE_PERSISTENCE_NO_RAW_SQL` (the lint canon holds the last two). App follow-up: move to the `@starci/eslint-canon-be` of this release.
- Changed: every page, layout, overlay and block of the web has its `shape.yaml` (`shape.json` stays optional), no push leaves without them, a push of `dev` included, `starci app add page|overlay|layout|block` and the app scaffold write them, and no slot holds a record under `src/app`. App follow-up: write the missing shape.yaml (the push names them); a record beside a route moves to its page's folder.
- Changed: a folder of the source is a domain. `cache/` is `check/` (the steps of `app check`); `runtime/scripts/hfs/` and its `rules/` are sorted into `slot`, `check`, `app`, `be`, `fe`, `database`, `secret`, `stack`, `gallery`, `ci` and `test`. The paths under `@starci/hfs/runtime/` move with them. App follow-up: none.
- Removed: every rule and finding code that judged a plain fault or a body and not the mold: missing doc paths, commands and rule names in docs, corrupt text, workflow step context, swallowed flow failures, the exit of a cli or a worker, uncreated database functions, GraphQL documents against the snapshot, deep Grammar imports.
- Removed: `BE_PUBLIC_CONTRACT_FORM` (`no-inline-object-type` and `explicit-handler-return-type` of the back-end canon hold it), `HFS_DUPLICATE_CODE`, `HFS_DUPLICATE_SYMBOL`, `FE_CROSS_APP_DUPLICATE`, `HFS_FEATURE_FILE_BUDGET` and the number of names a public entry may export.
- Changed: an import is told once: past another owner's entry is `ARCH_OWNER_EXPORT_BYPASS` everywhere (`FE_COMPONENT_DEEP_HOOK_IMPORT` is gone), and an import its tier refuses is not told of the entry too.
- Changed: `HFS_DOC_NOT_ENGLISH` is one finding a document, with the number of its lines.
- Removed: the rule rows of the catalog (`catalog/rule`, `knowledge/hfs/rules.json`, `HFS_RULES_INVALID`). A law stands once, in the check that holds it, with its words in `failure-codes.yaml`, which no longer carries `causes_vi`, `owner` or `kind`. A citation of `design-truths.yaml` names a finding code in kebab-case. App follow-up: none.
- Removed: the catalog of the harness's own checkout, the prose files of the catalog, `items` of the CI standard, the unread fields of the pins, the Sonar gate, the Grammar families and the peer integrations.
- Removed: helpers and exports nothing imports, among them the slice and dashboard verdicts of the Sonar gate.
- Added: a spec holds two sets equal: the codes the code raises and `failure-codes.yaml`.
- Removed: the verbs `uiaudit` and `shape` with the code that wrote audit rounds, crops and review briefs, since `starci test ui-audit` and `starci test ui-review` are gone. The `review` of a `shape.yaml` is still read and judged by its form. App follow-up: none.
- Removed: `sides.be.receiptPorts` of `hfs.json` and the rule parameter `paramNames`; no rule read them. App follow-up: delete `receiptPorts` from `hfs.json`; a declaration that names it is refused as an unknown key.
- Changed: the description of a finding in the Sonar report is its English title. App follow-up: none.
- Fixed: `image-verify.yml` of an app with images is rendered without a doubled blank line, so it passes the app's own format check. App follow-up: `starci app sync`.
- Changed: the gate `oxlint` holds 29 rules, the same for both sides; `react/rules-of-hooks` judges the front end alone. A component handed over as a prop and a `switch` with a `default` pass. App follow-up: none.
- Removed from the gate `oxlint`: what the compiler already refuses (`no-unused-vars`), taste, and what refused right code: `require-await`, `no-await-in-loop`, `no-empty-function`, `no-unnecessary-type-parameters` and `jest/expect-expect`.
- Changed: `explicit-export-surface` is said once for each declaration. Removed: `runtime/scripts/hfs/function-budget.mjs`.
- Removed: `FE_SOURCE_LAYOUT_INVALID`, `FE_ROUTE_HANDLER_FORBIDDEN`, the helper-folder and surface branches of `FE_SOURCE_FORM` and the stray files `FE_HOOKS_ARE_HOOKS` listed: a stray file is one finding of the slot manifest (`FE_SLOT_FILE_ROLE`, or `FE_PACKAGE_SHAPE` in a shared package). App follow-up: none.
- Changed: the `fe.hooks` slot allows `index.ts`, `use<Name>.ts`, `<domain>.shared.ts` and `<reader>.server.ts`, and no `use*.server.ts`. App follow-up: rename a hook file or reader that does not fit.
- Changed: a stylesheet of the app outside `brand.css`, `*.fragment.css` and `app/globals.css` is the slot's finding; `FE_GLOBALS_NOT_ONE` keeps only an import of a package's sheet from code, and `FE_GLOBALS_IMPORTS_MISSING` no longer takes `layers.css` or a theme for the Grammar's sheet. App follow-up: import the Grammar's stylesheet in `globals.css`.
- Removed: `HFS_REQUIRED_FILE_MISSING`; a missing required file is `HFS_MIN_INSTANCES` or the slot's own finding, and `src/proxy.ts` is required by the `fe.app.next` slot. App follow-up: add `src/proxy.ts` to a Next app that lacks it.
- Changed: a path in a forbidden slot is one finding, the slot's own code, not also a side-root or app-root finding. App follow-up: none.
- Removed: `FE_ROUTE_DEFAULT_EXPORT`, `FE_ROUTE_CLIENT_BOUNDARY`, `FE_ERROR_BOUNDARY_MISSING`; the default export of a route file is `FE_SOURCE_FORM`, a required boundary is the slot's. App follow-up: none.
- Changed: `FE_TRANSPORT_OWNER` no longer judges other HTTP libraries or a second client's construction; `FE_STACK_FORBIDDEN` holds the library, the import is told once. App follow-up: none.
- Changed: the stack list is the one home of forbidden packages: `framer-motion`, `motion`, `react-spring`, `gsap` are forbidden, a graph library is imported by the Grammar alone, more HTTP, GraphQL and i18n alternatives are listed; `HFS_PACKAGE_BYPASS` no longer repeats them on the front end. App follow-up: remove those libraries and reach motion and graphs through `@starci/grammar`.
- Changed: `why:` and `pattern:` left the stack list. App follow-up: none.
- Changed: a missing `next-intl` is `FE_STACK_CORE_MISSING`; `vi` must be among the declared locales (`FE_I18N_LOCALE_MISSING`); `FE_I18N_PLACEMENT` keeps the catalog shape and the proxy that imports the routes barrel. App follow-up: declare `vi`.
- Removed: `FE_I18N_CATALOG`, the `vietnamese` subset and CSP halves of `FE_FONT_LOAD`, `FE_PUBLIC_BUILD_ARG_MISSING`: plain faults the build or the page shows. App follow-up: none.
- Changed: `next/font` outside its two places is `FE_FONT_OWNER`; an import of a shape record is `FE_SHAPE_IMPORT`. App follow-up: none.
- Changed: in a leaf, branch, composite or frame a router, locale or data import is told once, by `FE_COMPONENT_WORLD_OWNERSHIP`; `FE_COMPONENT_API` leaves a deep import of another owner to `ARCH_OWNER_EXPORT_BYPASS`. App follow-up: none.
- Changed: `ARCH_GRAMMAR_CONTRACT_INVALID` judges the installed Grammar only; what the app declares and imports is `FE_STACK_CORE_MISSING` and `FE_GLOBALS_IMPORTS_MISSING`. App follow-up: none.
- Removed: the framework-pinned list and `ARCH_KNOWLEDGE_UNAVAILABLE`, which nothing raises. App follow-up: none.
- Changed: the unit specs keep their records on the computer that ran them, outside git: one compressed file for each spec that passed, shared by the worktrees of a repository, deleted when no run used it for 14 days (`check/spec-store.mts`). A record that is missing or does not read means the spec runs. CI reads and writes none: it runs every spec. No record of an older release is read. App follow-up: none; the first `app check` runs every spec once.
- Removed: the committed check cache whole: `.starcistacks/cache/` with its records, baselines and fingerprint, the nightly `cache-verify.yml`, `app check --fresh-gate`, `--verdict`, `--compute-diff`, `--save-baseline` and `--cache-status`, their failure codes, and the lines of the managed pre-push hook, `.gitignore` and `.gitattributes` that served it. No gate but the unit specs keeps anything. `--fresh` runs every unit spec again, the release check with it too, and is refused beside a `--gate` that runs none.
  App follow-up: `git rm -rq --ignore-unmatch .starcistacks/cache .github/workflows/cache-verify.yml`, delete what is left of `.starcistacks/cache`, `starci app sync`, and commit. Until then `STACKS_UNDECLARED_ENVIRONMENT` and `HFS_DEPLOY_SCHEDULER` name the two. Take the removed flags out of scripts.
- Added: `image-verify.yml` (slot `app.ci-image-verify`), the nightly proof of the images and of their pins, which stood in `cache-verify.yml`. App follow-up: `starci app sync` renders it.
- Changed: the Sonar and Codecov predictions read the coverage of the unit run they stand beside. Removed: the Codecov prediction of the `project` change, whose base was the committed records of the specs; Codecov itself still judges it. App follow-up: none.
- Removed: `app coverage merge --records`. App follow-up: none.
- Changed: `app check --gate hfs` judges molds only: where a file lies, its name, the form of its class, its members, its injections and its imports. It reads every source file once a run, joins them in memory and keeps no verdict; there is no TypeScript program in it. App follow-up: none.
- Removed: the hfs rules that followed values and types through files, and those against plain faults: unused files, exports and symbols, owner cycles, a feature no app composes, an unresolved import, an i18n key. App follow-up: delete `be/i18n-dynamic-keys.yaml` and `fe/i18n-dynamic-keys.yaml`, whose slot is gone.
- Added: the gate `oxlint`, on for every app: Oxlint with its TypeScript 7 judge reads the rules that need types, one run a side, with one configuration of the harness. It keeps nothing. App follow-up: declare `oxlint` and `oxlint-tsgolint` in the devDependencies of the root at their pins, install, and run `starci app sync` for the CI step.
- Changed: `types` is TypeScript 7 (`@typescript/native`): every program is judged on every run, and nothing is kept. App follow-up: declare `@typescript/native` in the devDependencies of the root at its pin and install.
- Changed: `app check --gate lint --files` judges the named files alone, no longer those that import them. App follow-up: none.
- Removed: the local check daemon and the kept results of format and secrets. App follow-up: none.
- Removed: `app check` builds nothing. The `build` gate with its flags and records and the wiring step are gone; CI and the dev stack build, and CI keeps the typecheck script, the boot proof, the boot entries and the entity drift. App follow-up: remove `--gate build` where a script names it.
- Removed: the kept verdicts of the project checks, the nivoos packages, the distribution charts, the generated code, the built workspace packages and the Sonar scan: each runs on every run that asks for it, those that can side by side. The machine store of built packages is gone. App follow-up: none.
- Removed: `reads` and `refs` of `checks` in `ext/manifest.json`, which only decided when a verdict was reused; an entry that has them is refused with one line. App follow-up: delete both keys from every entry.
- Changed: the CI workflows restore npm downloads and Jest's transform cache, nothing else; every job installs, and the lint job no longer generates code and builds packages before the check does it. App follow-up: `starci app sync` renders the workflows again.
- Changed: a unit spec is keyed on the files its names come from, not on the barrel they are imported through, as `@starci/jest-preset` loads them: a change behind a barrel runs only the specs that use it. A spec with a mock keeps the barrel in its key. The report names a spec that is green only in an environment of its own.
  App follow-up: none; it needs the `@starci/jest-preset` of the same release.
- Fixed: `shape.json` may say `storage`, what the browser remembers when the app starts, as `@starci/gallery` 0.1.92 reads it; it was told as an unknown key. App follow-up: none.
- Fixed: a package of the author SDK under `be/src/tests/fixtures/e2e/packages/` is judged as a package: its steps are no job steps and its own media may lie beside it. App follow-up: none.
- Fixed: `null` or `undefined` beside a named type (`View | null`) is a named contract, for `BE_PUBLIC_CONTRACT_FORM`; `const { useRouter } = navigation` takes a hook and declares none, for `FE_CUSTOM_HOOK_LOCATION`. App follow-up: none.
- Removed: `starci app stack ingress` (plan, attach, takeover, publish) and the `deploy.ingress` block; `prepare --fix-live-restore` proves the hosts of the shared edge routes. App follow-up: none.

## 6.18.136 - 2026-12-31

- Fixed: a project check that declares `reads` is not reused over a change it was seen to read: what an unfollowed run did read, the files git does not track yet under `reads`, and what it found at an untracked path it only asked about, are in its key; nothing is kept of a run during which a file git does not track came, left or changed, or in which Node itself opened a connection, asked a name or sent a datagram. What another program asks of the network is not seen. App follow-up: a declared check that needs the network through another program leaves out `reads`; every declared check is judged once after the raise.
- Fixed: a check that finds nothing changed no longer makes itself stale: the analysis that reads the stack declaration does not hold the measured memory figures the check writes there. App follow-up: none; every gate judges once after the raise.
- Fixed: a check record that names a file, module or package that is gone is judged again; it stopped the step with `ENOENT`. App follow-up: none.
- Fixed: a run during which a file of an installed package, or one git does not track, was written or removed after it was read keeps no record; a removed one was recorded as absent and stood while it stayed away. App follow-up: none.
- Changed: a check with little to judge is faster: the coverage is merged only when a record or its output moved, a spec's inputs are hashed once, the code of the rules is parsed once, the printed code of an installed module is kept on the machine, generated files are listed once, and the rules read what the first half of the step already proved. App follow-up: none.
- Changed: `app check --gate lint --files` gives the recorded findings of a dependant the lint gate judged as it stands, and lints only the others; a file that only gains an export reaches those who take it, for the lint and types gates. App follow-up: none.
- Fixed: `app check --gate lint --files` with thousands of files gives them to the same children as the whole lint; one child's answer outgrew 64 MiB. App follow-up: none.
- Changed: the whole lint loads the type program of a side in one ESLint child instead of one child per 600 files. The child judges all files of the side; when its heap or its answer is half full it stops between two batches and names the files it left, and a fresh child takes those. The typed children of one side run one after another, the sides still beside each other. A large app needs far less memory; where the memory for many children was free, its lint can take longer. App follow-up: none; the lint judges every file once after the raise.
- Changed: the answer of an ESLint child holds the findings without the source text of the files. A file of a side that no child was asked for is an error that names it. App follow-up: none.
- Removed: the lint chunk of the memory plan (`lintChunk`, `lintReferenceHeapMb`, `lintSourceKiBPerFile`); the heap cap of an ESLint child alone says when it stops, and the lint ratchet keeps its own 600 texts a child. App follow-up: none.

## 6.18.135 - 2026-12-31

- Fixed: the check of a nivoos package calls `nivoos build <entry> --check --out <out>`, the verb the CLI has now; a CLI that refuses the call is reported as that, with the side to raise, and no verdict of the old call is reused. App follow-up: a nivoos CLI that knows `nivoos build --check`.
- Fixed: `HFS_DOC_PATH_MISSING` no longer takes a path the text gives to the harness (harness `charts/<name>/README.md`), a path in a source sample, the tail of an address, a build folder, a bare file name a tracked file bears, or the layout a published package describes for its reader, for a path of the repository. App follow-up: a README that cites a file of the harness links to it.
- Fixed: `HFS_SLOT_REQUIRED_MISSING`, `HFS_REQUIRED_FILE_MISSING` and `BE_FEATURE_SHAPE` no longer take a file that lies beside the folders of a slot for one of them; the file is judged for its place alone. App follow-up: none.
- Fixed: `BE_SPEC_WORLD_MISSING` and `BE_TEST_TOPOLOGY` report a spec of `be/` once, with its side. App follow-up: none.
- Fixed: `HFS_SERVICE_PLACEMENT` leaves a manifest that starts nothing and is data: of a test fixture, or of a folder a root package lists in its `files`. App follow-up: none.
- Fixed: `HFS_PLAINTEXT_SECRET` leaves the `secret` of `reach.hmacEquals`, which names a sealed field of the account. App follow-up: none.
- Fixed: slot `fe.gallery-source` holds the modules `gallery.config.ts` names for an app: `words.ts`, `words-<app>.ts`, `providers.tsx`, `providers-<app>.tsx`. App follow-up: none.
- Fixed: `HFS_BYPASS_MARKER` judges a file named after approvals or exceptions by its content where the product keeps data and words (`fe/gallery/shared/`, `src/`), read from the app or from a side; anywhere else the name still says it. App follow-up: none.
- Fixed: `BE_FAILURE_CLASS_BY_TEXT` leaves `src/tests/`, where a test world raises a fault by its code. App follow-up: none.
- Fixed: `FE_GRAPHQL_CONTRACT` reads a fragment an operation takes from another file by a relative import or re-export; it was reported as unresolved. App follow-up: none.
- Fixed: `HFS_UNUSED_FILE` roots `apps/<app>/src/openapi.ts` of a `rest` app, which `app emit` reads. App follow-up: none.
- Fixed: `STACKS_CODE_BIND_MOUNT` takes a volume of one container path (`/data`) for the anonymous volume it is. App follow-up: none.
- Fixed: `starci app db bootstrap` gives the readonly login the standing tables the first time only; a table a migration took from it was given back by every later bootstrap. App follow-up: none.
- Changed: the slot manifest, rule catalog and params are published from the package's own catalog; pins, comments and messages name the pages of 2.0.0.
- Changed: what the shape does not declare is refused by the general path and layout rules; the special refusals for the Work folder, the one-level `.starcistacks` layout, the primary database and the commit hook are gone, with their codes. Twenty rules about how a front end is laid out are gone; `fe-pane-grid` holds what two of the pane rules held; `capability-wiring` replaces the rule `starciwork-forbidden`.
- Removed: `database.adopt.legacyHistory` and the move of the shared ledger `supabase_migrations.schema_migrations` in `app db adopt`; a database with tables records its history in its own ledger or is refused.
- Changed: the templates mirror statics and media with `Cache-Control: no-cache`; their comments changed, so managed files differ.
  App follow-up: the list under 2.0.0 of the harness's CHANGELOG.md, steps 1, 4, 5, 6, 9 and 10. Start with step 1 (the shared ledger), before raising.

## 6.18.134 - 2026-12-31

- Changed: the gallery and its shape records are optional. A front end without a gallery, and a block, page, layout, overlay or route without a record, is no finding; a record that exists is judged as before. The `uiaudit` gate of the app check and its reminders are gone, and a new app gets no gallery site (contexts/media/gallery/adopt.yaml says how to ask for one).
  App follow-up: delete `gallery/routes.json` and `fe/gallery/routes.json`; take `uiaudit` out of `gates` and `branchProfiles` of the stack declaration.

- Changed: with `land.unchecked: true` in the stack declaration, the managed `ci.yml` has no push of `dev`, `cache-verify.yml` has no night run of `dev`, and the pre-push hook judges nothing on a push of `dev`. `main`, tags and releases are judged as before.
  App follow-up: an app with that switch takes the three managed files the app check shows.

- Fixed: a check record holds what the commit and its lockfile say, never how node_modules was installed or whether a dist was built, so a release in a fresh worktree no longer stops with RELEASE_TREE_DIRTY.
  App follow-up: none; the records that moved are judged again once.

- Fixed: a record names only the parts of the stack declaration its rule reads, so a measured memory figure makes none stale; a cache of a lint worker reads a changed file again; the text output of the check names the file and line of a lint finding.
  App follow-up: none.

- Fixed: a failed database backup names the folder or step, the user and what mends it, and `stack prepare` and `doctor` try the backup folders and look for `age` before a deploy. The default backup folder is `backups` under the releases base, which the deploy user owns (it was `/var/backups/<stack>`).
  App follow-up: none when `deploy.backup.dir` is declared. A unit on the old default finds new archives under `/srv/<stack>/backups`; those in `/var/backups/<stack>` stay and are no longer pruned. A CI key behind the SSH gate gets the named causes once the gate is installed again (`starci app stack ci-key --print-gate`).

- Changed: the spec run of the package ends a spec process that does not end and names it (SPEC_HUNG); its light spec files run in parts too.
  App follow-up: none.

## 6.18.133 - 2026-12-30

- Changed: Each spec of the package lies beside the code it guards, its fixtures under `test/`, and the ones that take long are `*.heavy.spec.mts`. The spec runner takes one group of them (`--group`) and one part (`--shard`). The published package ships no spec, no fixture and no script of its own.
  App follow-up: none.

## 6.18.132 - 2026-12-30

- Changed: Check tagged RETURNING statements in the test world and direct entity access on injected managers. Keep local card nesting with the local rule. Leave live checks of ports, pending migrations and repeated dead letters to the dev checkout. Lanes check migrations with starci app db drift.
  App follow-up: Use the owning service for foreign entity calls. Wrap UPDATE or DELETE with RETURNING in a CTE and select its rows in test-world SQL.

## 6.18.131 - 2026-12-30

- Changed: The rule catalog lists names in alphabetical order. Master Plan enforcement and exception citations resolve those names. Documentation checks validate rule paths and flag numeric citations.
  App follow-up: Replace numeric HFS references with the rule name in the catalog, including Master Plan `enforcedBy` entries. Cite documentation paths as `hfs/rule/<topic>/<name>`. Use `HFS_CI_LINT_GATE_MISSING` in filters for the missing CI lint gate.

## 6.18.130 - 2026-12-30

- Removed: the managed commit hook. An app has one hook, `.husky/pre-push`; an app that still holds `.husky/pre-commit` gets `HFS_MANAGED_FILE_DRIFT`, which asks for its deletion. Lint, format, secrets, bypass markers and managed files were already judged by `starci app check`. App follow-up: delete `.husky/pre-commit`, keep `prepare: husky`.
- Changed: the push gate scans every commit the remote does not hold yet, each by itself and on any ref, before git sends anything. A secret that one commit adds and a later one removes refuses the push: take it out of the commit that adds it.
- Changed: `starci app check` judges two things only the commit hook did, over the files a branch adds to its base: `BE_UNIT_SPEC_NOT_STAGED` and `HFS_WORK_AGENT_DATA`. App follow-up: none.
- Fixed: `HFS_APP_GALLERY_ROUTE_MISSING` reads every address of a page record: `at` of the record, of each view and of each single shape. One page that serves several routes no longer needs a record a route. App follow-up: none.
- Fixed: `app check --gate lint --side <side>` builds only the workspace packages that side reads. A front end package that does not build no longer leaves the back end without a lint. App follow-up: none.
- Added: `@SameHostOrigin()` in the back end skeleton (`platform/http-security`): a public form posted from a customer's own domain is taken only from an `https` page of the same host and never with a cookie (`contexts/code/be/api-auth/origin.yaml`). Every other door is judged as before. App follow-up: `starci app sync` brings the new `origin.guard.ts`; an app that opens such a door takes the decorator from the skeleton and exports it from its own `index.ts`.

## 6.18.129 - 2026-12-30

- Changed: HFS no longer judges what a migration drops or keeps, or how a chain is folded into one file; it checks that schema SQL lies in `db/migrations/<name>/`. `DB_MIGRATION_DESTRUCTIVE`, `DB_DESTRUCTIVE_RULING_UNPROVEN`, `DB_BASELINE_SHAPE` and `DB_ARCHIVE_MUTATED` are gone. App follow-up: delete `db.destructiveRulings` and `db.baselineReset` from `hfs.json`, and remove `db/pending/`: move a waiting drop into `db/migrations/<name>/` with a new stamp, or delete it.
- Changed: a landed migration may be deleted. One that is still in the tree keeps its text, and a landed version with other text is refused under any name, since `db migrate` compares versions only.
- Changed: `*_contract_*` is an offered name, no duty: a deploy to Swarm runs such a file after the release is accepted.
- Fixed: `register-once` (R45): where the one boot of an app chooses between compositions that no process loads together, a module is counted once in each; a module twice in one composition, or in two that share a process, is still refused.
- Changed: the pin of `@starci/eslint-canon-be` is 3.28.37 (`~3.28.37`). App follow-up: none.

## 6.18.128 - 2026-12-30

- Fixed: `HFS_DOCKER_ENTRY` follows the re-export of a `next.config.ts` (relative, a workspace package or an installed one, through any number of hops) and judges the file it leads to, so two Next apps can share one config as `FE_CROSS_APP_DUPLICATE` asks. A re-export that leads to no file, or back to itself, is a finding that says so. App follow-up: none.
- Changed: a shape record stands beside its component in `fe`, as `shape.yaml` and `shape.json`, and the root `gallery/` of a gallery of shapes is gone; `fe/gallery/` holds the site, its `routes.json` and the data shared by samples (`shared/`). The form of both files is in `modules/schemas/gallery-shape.schema.yaml` and `gallery-shape-data.schema.yaml`: no `schema:` line, one flat `review` (`by`, `at`, `seen`, `findings`, `ask`), views, no pictures kept. A mistyped key of a sample, an action that does nothing and a shared file nothing names are findings; so is code that imports a record. `fe/gallery/shared/answers.json` holds the default answers laid under every sample, judged by the names of `mock`. App follow-up: move each record beside its component, delete its `schema:` line and old `review` block, move the samples into the `shape.json` beside it and what several take into `fe/gallery/shared/`, give `fe/gallery/` its `package.json` and `gallery.config.ts`, and delete `gallery/`.
- Changed: `starci test ui-review <record> [--by <model>] [--again] [--out <file>]`, or `--all`, writes one brief of the records that wait for a look. App follow-up: none.
- Changed: the canon pin of @starci/gallery is 0.1.89, which draws every shape live from the code; the scripts of the managed `fe/gallery/package.json` run `starci test gallery`, the gallery bringing no command of its own; `starci test shoot` takes no `--shapes` or `--skeletons`. App follow-up: raise it, take the new scripts (`starci app sync`), and drop `publicReviews` from `gallery/vite.config.js` if it is set.
- Changed: pins @starci/eslint-grammar 0.64.24 (`~0.64.24`) and @starci/stylelint-canon 2.10.6. App follow-up: none.
- Fixed: R50 (`FE_SWR_MUTATION_RESOURCE_IDENTITY`, `FE_SWR_KEY_IDENTITY`) no longer asks a key for the parameters and locals of a function the fetcher hands on (the transport a stream reader sends through): its caller fills them. What such a function closes over is still asked for.
- Changed: the pin of `@starci/eslint-canon-be` is 3.28.36, which leaves `apps/<app>/dist` out of the lint; the molds of HFS leave it out too. App follow-up: raise the pin.
- Changed: the realtime config of the scaffold says what R155 already asks: an app that runs binds the Redis or the Postgres hub, with one replica too; the memory hub is for tests only.

## 6.18.127 - 2026-12-30

- Changed: pins `@starci/jobs` 0.1.6, whose `findDelivery` of `@starci/jobs/testing` answers what the delivery carries (`data`).

## 6.18.126 - 2026-12-30

- Fixed: R89 (`BE_PUBLIC_CONTRACT_FORM`) takes a type named from an `as const` list (`type Permission = (typeof PERMISSIONS)[number]`) for the named contract it is, alone, optional or inside `Promise` or an array.
- Fixed: R21 (`HFS_DUPLICATE_CODE`, `FE_CROSS_APP_DUPLICATE`) no longer compares the `next.config.ts` of a Next app: Next and the Docker rule both read it in the app itself, so it could not move to a package.

## 6.18.125 - 2026-12-30

- Added: a plain `starci app check` whose change touches an entity or a migration warns (`CI_PARITY_DB_SKIPPED`) that it compared neither: only CI and the release run `starci app db drift`.
  App follow-up: run `starci app db drift` before the push when it says so.
- Changed: pins `@starci/jest-preset` 3.0.2.

## 6.18.124 - 2026-12-30

- Fixed: R396 (`BE_REST_UNTYPED`) types a `text/event-stream` answer by `{type: string}`: it is text, no file, and was asked for the binary schema.
  App follow-up: an `@Sse` operation declares `@ApiProduces("text/event-stream")` and `@ApiOkResponse({ schema: { type: "string" } })`; one that declared `format: "binary"` drops the format, then `npm run contract:emit`.

## 6.18.122 - 2026-12-30

- Fixed: a `rest` contract may answer a file. R396 (`BE_REST_UNTYPED`) types a 2xx answer by each media type it declares: a JSON one (`application/json`, `*+json`) by a named schema, any other by `{type: string, format: binary}`, a text file too. Still refused: no content on a 2xx other than 204, a wildcard, a file without the binary schema, an unnamed JSON schema beside a file. So a 2xx that declares a non-JSON type beside its named JSON one now owes the binary schema there. R177 refuses a media type removed from a pinned 2xx answer. App follow-up: none, unless a route answers a file; then `@ApiProduces("<type>")` with `@ApiOkResponse({ schema: { type: "string", format: "binary" } })`, and `starci app emit`.

## 6.18.120 - 2026-12-30

- Added: the canon pin of `@starci/vendor-crypto` 0.1.0, the one door to MD5 and AES-CBC for a format an outside vendor's API demands. R279 counts it a pure library, so every provider folder that owes such a format and a domain module may import it. App follow-up: none, unless a vendor demands one of the two; then as `contexts/code/be/infra/vendor-format.yaml` says.

## 6.18.118 - 2026-12-30

- Changed: the canon pin of @starci/gallery is 0.1.86. App follow-up: raise it.
- Fixed: the migration runner `starci app add cli` writes runs its command through `@starci/execa`, which the verb adds to the dependencies, and `platform/database` may import it; the file started `node:child_process` itself, so every app with a command line was red on `HFS_PACKAGE_BYPASS` (R212), and on Windows `npm.cmd` did not start at all. App follow-up: in `be/src/modules/platform/database/migration-runner.service.ts`, look the program up with `resolveExecutable` (none found is the status `none`), start it with `run(command, args, { stdio: "inherit" })` of `@starci/execa` and refuse an `exitCode` other than 0; list `@starci/execa` at its pin in the dependencies of the root `package.json`.
- Added: `sides.be.signUp: "direct"` in hfs.json. Sign-up creates the account and answers the grant and the cookie of the login door; the doors resend, confirm, forgot and reset have no files. A taken address is refused with `IDENTITY_EMAIL_TAKEN`. When a verified Google or GitHub identity meets an account whose address nobody proved, its password, its profile, its sessions and its other credentials end in the transaction that makes the link. A login that was running meanwhile ends its own session only. Left out, or `mail`, every managed file renders as before. App follow-up: every app syncs its managed files, for the Sonar block names the file of the direct sign-up; one that takes it writes what `contexts/code/be/api-auth/sign-up-direct.yaml` names.
- Added: a slot may tie managed files to a condition of the declaration (`managedFilesWhen`), and a template may keep lines only while a variable has a value. App follow-up: none.
- Changed: the slot `be.integrations.mail` is owed only while sign-up goes by mail. App follow-up: none.
- Fixed: the data source double of a new app's wiring proof carries `driver`, which the database module reads; `starci app ci boot` (R272) was red in every new app. App follow-up: in `be/src/tests/fixtures/builders/api.builder.ts` and `cli.builder.ts`, write `value: { manager: {}, driver: {} }`.
- Fixed: what a framework build writes into a workspace package (`.next`, `next-env.d.ts`, other ignored output folders; `dist` still counts) moves no lint install key, so a front-end build no longer makes the push hook refuse the records the check wrote. App follow-up: none.
- Fixed: a deploy sees that a `replicated-job` service (such as `storage-init`) completed. `docker service inspect` fills defaults into the template (`DNSConfig`, `StopGracePeriod`, `Runtime`) that the task's own spec lacks, so the two never compared equal and the deploy ended in `converge: TIMEOUT` with the job done. App follow-up: none.
- Fixed: the production stack of a new app declares no secret by hand, so the first deploy no longer fails with `secret not found`; the object store's login is the sealed member `storage-root` (`MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`). `add queue` and `add job` grant the Redis password the same way. `secret init`, `secret audit` and the storage need read the members the deploy grants. App follow-up: in `prod/app`, take the `secrets:` blocks and the `<KEY>_FILE` lines out of the stack file, set `environments.prod/app.secrets: []`, keep `filePointers: true` grants, grant `storage` and `storage-init` the member `storage-root` and seal it with the values of `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY`; in KEYS.md name each member as `secrets/<member>` in its key's row.
- Added: `application-stacks.yaml` takes `land: { unchecked: true }`: the lanes of the app may land on `dev` before their full check, where the computer that lands them says the same. App follow-up: none, or add the key together with this version of the pin.

## 6.18.117 - 2026-12-29

- Changed: R212 allows the test entry `@starci/jobs/testing` to the test world of a back end. App follow-up: a test world that opens `bullmq` itself uses this entry and takes `bullmq` out.
- Changed: R23 follows the GraphQL modules that each HTTP app registers, through its composition groups. An import from an entry that also exports GraphQL no longer counts as a registration. App follow-up: where R23 now names a missing `be/contracts/<app>/schema.graphql`, run `npm run contract:emit` and commit it; where it says that a composition cannot be read, mend that file.
- Added: a client CLI may stay private and be handed out by a server of the app (`archiveServer`, R397). The packer checks the npm integrity and the version of the executable, and writes the download with its version and SHA-256. App follow-up: a private client CLI declares `archiveServer` and takes the pack script and the image steps from the finding; a client CLI on npm changes nothing.
- Changed: the queue scaffold lays the migrations 4 and 5 of `@starci/jobs`. App follow-up: an app that uses `@starci/jobs` takes the two migrations of its changelog.
- Fixed: the packer R397 orders for a private client CLI (`scripts/pack-<client>.mts`) is taken by the slot of `scripts/` and runs commands through `@starci/execa` (R212). It empties the download folder first and passes on what `npm pack` said. App follow-up: replace the script with the text of the finding and list `@starci/execa` in the dependencies of the root `package.json`.
- Added: `local.custody` takes the kind `ai-client-key`, so `starci app secret init` makes and seals the `STARCI_AI_KEY` of a dev environment without showing it. App follow-up: declare it in the `ai` member where a dev environment runs the gateway.
- Changed: the pin of `@starci/ai-router` is 0.12.0, which takes keys that change while the app runs, and the truth of the AI gateway registers that live form then. App follow-up: raise the pin; an app that makes its router again after a key change registers `AiRouterModule` with a `source` instead.
- Changed: the table of canon pins is read only where a manifest is judged or written, and the rule digests ask this package's manifest for nothing. The scaffold, `add`, the managed render and the structure check take the table as a parameter; the default is the canon's. The specs that are not about its numbers run on a table of their own, so a raised @starci package runs only the specs that judge the canon's. App follow-up: none.
- Changed: R185: a stream read service of an SSE door may answer a `Promise` of an `Observable` beside an `Observable`, so it checks the reader's right before the stream opens (Nest awaits an `@Sse` result before it sends anything). A method that answers a `Promise` of something else, or a union with something that is no `Observable`, is refused; a union such as `Observable | string` passed before. App follow-up: none, or make each public method of such a service answer an `Observable` or a `Promise` of one.
- Changed: The slot `app.scripts.delivery` also takes `scripts/preload-*.mts`, a file the running image loads before the app (`NODE_OPTIONS=--import`), copied into the image by its Dockerfile. App follow-up: name such a file `preload-*.mts`.
- Changed: R21 `HFS_DUPLICATE_CODE` no longer compares the parameter list of a constructor whose every parameter is a parameter property without an initialiser: it declares what is injected. Constructor bodies, plain parameters and initialisers stay compared. App follow-up: none.
- Changed: R342 `BE_ENTITY_EXTENDS_BASE` accepts an entity that maps only one of `created_at` / `updated_at`, with `@Column({ ..., insert: false, update: false })` and no `default`: a table that lacks the other column. App follow-up: none, or give such a column both options.
- Changed: the pin of `@starci/eslint-canon-be` is 3.28.35. App follow-up: raise the pin.
- Changed: the words of R395, of the canvas slot and of the design findings say that `.starcistacks/canvas/` holds drawings made earlier and nothing new is drawn on it. No rule, path or finding changes.
- Changed: the harness slot of the model page pictures is `contexts/grammar/*/models/*.webp` (was `.../pages/*.webp`).
- Changed: pins `@starci/grammar` 0.64.139 and `@starci/gallery` 0.1.85.
  App follow-up: those of the two packages, in their changelogs.

## 6.18.116 - 2026-12-29

- Fixed: test suite YAML metadata adds no code exclusion patterns. App follow-up: none.
- Changed: declare the root example app in the harness slots. App follow-up: none.
- Changed: R47 checks index.yaml against the specs in its group, including in focused runs. App follow-up: document each sibling spec, when to rerun it, what to verify and when to add coverage.
- Fixed: private route types a Next build writes under .next no longer change the cached lint records of a push gate. Real workspace declarations still count. App follow-up: none.
- Changed: the pin of `@starci/auth` is 0.9.7, whose sign-out is finished later when the server did not hear it. App follow-up: raise the pin; a page may say while `signOutPending` is set that the session ends once the server is reachable.
- Changed: R212 checks runtime command drivers in the back end and standalone tools. App follow-up: declare @starci/execa where used and route subprocesses through it.

## 6.18.115 - 2026-12-29

- Changed: align the generated CLI catalogue and the Jest preset pin with on-demand world tests. App follow-up: update @starci/jest-preset to 3.0.0 with the CLI.

## 6.18.114 - 2026-12-29

- The slot `app.license` lets an open source app hold its `LICENSE` at the root. A side holds none, and no other name is taken. App follow-up: none.
- The recipients name the CI key of api-sim. App follow-up: none.

## 6.18.113 - 2026-12-29

- R452 accepts either `next.config.ts` or `next.config.mjs` for Nextra documentation sites. New sites use TypeScript. App follow-up: none.

## 6.18.112 - 2026-12-29

- Resident ESLint and TypeScript checks distinguish file and directory lookups. A file found where a directory was requested keeps the program warm until the requested kind appears. App follow-up: none.

## 6.18.111 - 2026-12-29

- HFS holds the mold of a file (its folder, imports, class, base, library, declarations that match another place); the lint canons keep the logic inside one file. The structure machine now judges what 80 and more canon rules judged, under the same rule ids in the editor. It is stricter than the canon was on some spellings: parentheses, bracket names, namespaces, renaming re-exports and path aliases no longer pass. App follow-up: raise both canons with this version; a disable comment for a rule that left the canon no longer has an effect, so mend the file or record the exception where HFS reads it.
- `starci app check --files` and `--compute-diff` judge the files that depend on a changed signature in types and lint, say where a named file is misplaced and which of its imports do not resolve, and say why a check worker gave no answer. App follow-up: none.
- A structure verdict is due again when the declarations of an installed @starci package or generated code git ignores changed, and is not kept over a question to git that no key holds. The resident lint and HFS workers see an imported file, a package.json or a file that was absent as they are now; a watcher ends with its folder. App follow-up: none.
- HFS reports every structure finding, those the lint showed before included, so `--gate hfs` lists more and `--gate lint` less. Generated code stays out of them, and a nivoos package keeps its specs beside its flows. App follow-up: none.
- Raising a package of StarCi runs again only the lint rules and structure steps whose own code moved. App follow-up: none.

## 6.18.110 - 2026-12-28

- Remove static database checks from APP CHECK, its cache, managed scripts and CI shards. Entity drift runs independently in CI. App follow-up: remove db:lint from package scripts, remove db-lint from custom release lists and update the managed workflows and pre-commit hook.
- Local HFS and lint comparisons skip unrelated StarCi library updates. Recreate the local comparison point with `starci app check --save-baseline` after upgrading.
- R212 checks production imports, driver aliases, module registration, workspace dependencies and backing services. File checks reuse the import graph. Unused packages warn. A new starter omits unused icon packages. The npm archive includes the file checks and resident worker. App follow-up: move raw queue imports to @starci/jobs in platform/jobs, move bus registration to platform/event-bus and declare the packages used by each workspace.

## 6.18.109 - 2026-12-28

- Local HFS checks limit reader diagnostics to affected imports and re-export chains. Local ESLint checks reuse worker setup and treat file names literally. App follow-up: none.

## 6.18.108 - 2026-12-28

- Local file diagnostics reuse graph lookups, owner metadata and unchanged package versions in managed workers. Each request checks file metadata and both npm records. Full checks keep their direct installation checks. App follow-up: none.

## 6.18.107 - 2026-12-28

- Local HFS file checks reuse the slot resolver, project layout and owner cycle index across body edits. A changed import or diagnostic location refreshes cycle witnesses. Graphs on disk are isolated by the HFS build. App follow-up: none.

## 6.18.106 - 2026-12-28

- The local HFS worker watches sources between `app check --gate hfs --files` runs. It verifies file metadata, hashes changed sources and reuses resolved imports when possible. A lost watch triggers a full reconciliation. App follow-up: none.

## 6.18.105 - 2026-12-28

- Local `app check --files` reuses managed workers for TypeScript, ESLint, unit tests and HFS. Run `starci app daemon restart` after rebuilding tools or `starci app daemon stop` to release them. Full checks and coverage keep their existing execution paths. App follow-up: none.

## 6.18.104 - 2026-12-28

- APP CHECK reports architecture in HFS and keeps editor rules in standalone ESLint. Local `--files` checks use a separate import index for tiers, owner entries and cycles. Types requests diagnostics for selected sources. Test prefers matching specs. Shared settings and coverage can expand the selection. App follow-up: none.

## 6.18.103 - 2026-12-28

- Run independent `app check --files` lint, type and unit checks concurrently under the CLI memory governor. Resolve repeated paths once per architecture pass and Jest dependencies once per project per selection. Per-gate timings can overlap. App follow-up: none.

## 6.18.102 - 2026-12-28

- `starci app check --save-baseline` snapshots local input hashes. `--compute-diff` compares tracked files and installed StarCi packages against this marker. `--cache-status` reports compatibility. App follow-up: none.
- `starci app check --gate <gate> --files <path>[,<path>...]` inspects tracked files locally across one or more gates. The PARTIAL report explains scope expansions and shows timings per gate. It uses no APP CHECK cache and supplies no verdict. App follow-up: none.

## 6.18.101 - 2026-12-26

- HFS reuses slot checks when only JSON spacing changes. DB checks follow database settings and migration history. The raw declaration remains subject to file checks and changes during a run cannot seed the cache. App follow-up: none.

- LINT follows the theme files declared for each source by the Grammar token rule. A theme edit no longer reruns the rule across unrelated apps. App follow-up: take `@starci/eslint-grammar` 0.64.21 with this release.

- The pre-push hook now documents how each gate reuses verified results. App follow-up: refresh `.husky/pre-push`.

- UNIT loads coverage data one record at a time when stamping results. Documentation and script checks reuse results when unrelated manifest fields change. Full-file checks still inspect the changed manifest. App follow-up: none.

- LINT runs again when the Node.js major release changes, since rules and configuration can depend on the runtime. App follow-up: none.

- LINT follows workspace aliases through enclosing TypeScript projects. A stale declaration no longer hides a changed source export. Stylelint violations are reported as findings while failed invocations still block reuse. App follow-up: none.

- TYPECHECK tracks missing paths, package entry points and implicit type roots. Workspace edits recheck the programs that read the changed files. Repeated diagnostics count separately. App follow-up: none.

- UNIT can reuse results after comment edits in literal Jest settings. Local Sonar predictions exclude cache output and respect the managed coverage and duplication scopes. Malformed findings invalidate cached results. App follow-up: none.

- A check discards all incompatible records when its cache format changes. Other gates keep their compatible results. App follow-up: none.

- TYPECHECK and unit tests compare the files they read in a stamped dependency. An edit to an unrelated file can reuse a result. Older packages keep whole-package checks. App follow-up: none.

- After a merge, lint can reuse a result for the current rules or declared inputs when the competing records agree on everything else. Conflicting results still require a new check. App follow-up: none.

- TYPECHECK tracks the files TypeScript actually reads, including imported declarations outside the configured roots. Changes to unrelated stylesheet contents and generated markers can reuse the previous result. The staged managed-file check also verifies the Git index, including retired files and nested locks. App follow-up: none.

- An installed package with a missing or mismatched manifest blocks reuse even when npm recorded the intended version in both locks. Static asset provisioning checks the pinned image and bounded retries separately from scheduled jobs. App follow-up: name CI environments as `<env>/<stack>` and store product Sonar references under `.starcistacks/<env>/<stack>/secrets/sonar.enc.yaml`.

- The staged lint ratchet reuses clean results when the staged text, installation, branch and lint inputs match. Files with findings or incomplete evidence still go through the full comparison. App follow-up: none.

- Dev stacks build custom Compose services on the local engine and push them to the declared loopback registry. Production application images require the declared VPS CI runner and registry.starci.org. App follow-up: set `images.devRegistry.host` to `127.0.0.1:5000` for custom dev builds, check the production runner and private registry settings, and regenerate the managed workflows.

- Static database checks update diagnostic text from stored path issues. Path rules, SQL analysis and structure checks can reuse their results independently. Git paths with Unicode characters contribute to the database baseline. App follow-up: none.

- Workspace lookups distinguish a package entry from a directory listing. Checks notice newly available imports and ignore unrelated output directories for entry probes. Library preparation tracks the inputs of each compiler in a chain of TypeScript commands. App follow-up: none.

- Unit checks report how many suites used each kind of untracked operation. A suite can appear in more than one count. App follow-up: none.

- Cache checks track which lint rules use each imported name. A wording-only edit with matching behavior rechecks earlier findings. A changed graph reporter or isolated file rule keeps unrelated results when its inputs are known. App follow-up: none.

- Local app checks retain type checks, static database checks and unit coverage. CI handles application builds, command entry points and database migrations. Release rows require their own evidence for these operations.
- Automatic checks follow workspace scripts, workflow directories, Node flags and arguments forwarded through npm. Workspace preparation rejects build scripts and lifecycle hooks that would run integration, e2e or contract suites. App follow-up: replace the old wiring step with `npx --no-install starci app ci boot` in the managed workflow. Remove build and wiring from cache verification shards and move any automatic world suites to local commands.

- Changed: independent boot checks share the CLI worker pool and report in declaration order. App follow-up: none.

- Fixed: a worker that loses an input during a check leaves no reusable verdict, even when another read could not be traced. App follow-up: none.

- Fixed: per-file rules reuse a path verdict across lockfile edits only when every rule needs the path alone. Grammar checks still track exports and required peers across package releases. App follow-up: none.

- Fixed: a wrapper around Node's file reader no longer makes a module load count as a separate read of its text. A malformed staged tsconfig keeps its own identity. App follow-up: none.

- Fixed: lint checks import resolution again when a new file outside the side can replace an existing import target. Rules whose imports cannot be followed also respond to changes in manifests and the app declaration. App follow-up: none.
- Fixed: a comment in a program's own tsconfig no longer reruns TypeScript, even after staging. Duplicate options, imports of the config as data and diagnostics that refer to its lines still count. App follow-up: none.

- Changed: a raise of `@starci/hfs` or of a lint canon, and a change of `hfs.json`, a tsconfig or a manifest, no longer judge the whole lint again: the rules whose code moved and the files the change reaches are judged. The lint's tools, its config modules, the app's own rules and the code that runs the lint still judge the whole side. App follow-up: none; the raise that brings this judges everything once.
- Changed: a change of a tsconfig, of a Prettier, Jest or `.editorconfig` setting, or of the shared settings packages no longer voids the types, format or unit-spec results whole: each record's own key holds them, so only what the change reaches runs again. The `scripts` of a manifest are apart from its shape and reach the lint alone. App follow-up: none; the raise that brings this judges everything once.
- Changed: `app check` has one level, and `--level` is refused in every spelling. A lane's gate, every push and a release judge the whole tree and reuse every record that still stands. The audit and the Sonar server are asked on a person's computer only with `--gate audit` or `--gate sonar`, and in CI on every push of `dev` and `main`. App follow-up: take the managed pre-push hook and `ci.yml`, and remove `--level` from scripts of your own; the first run with no records takes minutes longer.
- Changed: the project graph asks whether a file lies in a folder without resolving both paths for every pair (`isInside`), which was about two fifths of the time its build took in a front-end lint. The same answers, findings unchanged. App follow-up: none.
- Added: every app keeps its known debts in `.starcistacks/tech-debt/<id>.yaml`, one file a debt, of the schema `starci/tech-debt` (R467, `HFS_TECH_DEBT`). The check refuses another form, a path that is gone, a `review` the version has reached (it blocks every check, a landing too) and a `moved` that does not end at `review` with a why. The folder is required, and an app without debts keeps it with `.gitkeep` alone; the scaffold makes it. App follow-up: in the commit that raises hfs, make and track `.starcistacks/tech-debt/.gitkeep` (or the debts already written down), and add `!.starcistacks/tech-debt/*.yaml` to the managed block of `.gitignore`.
- Fixed: the lint cache of one side outlives a change that only the other side reads: a canon of one side, or a configuration file below `be/` or `fe/`, no longer voids the other side's records, so a back-end change no longer lints the whole front end again. App follow-up: none.
- Fixed: a raised version number alone (the app's own, or one inside `overrides`) no longer changes the shape of a manifest, which voided every family. App follow-up: none; the raise that brings this judges everything once.
- Changed: records a run did not judge stay, with the parts they were made under in `made-under.parts` beside them, and are judged by those; the next run names the part that moved instead of finding no records. App follow-up: none.
- Fixed: the temp file of a cut cache write is removed again.
- Fixed: each record says which fingerprint parts judged it (`under`), so records two branches join by merge are never served under parts they were not made with. App follow-up: none; records without it are judged once.
- Fixed: a note (`//name`) or the description of a manifest no longer changes its shape. App follow-up: none.
- Fixed: `starci app check` refuses an install that is not the one `package-lock.json` names (`CHECK_INSTALL_BEHIND`): a verdict judged on it stood after `npm ci`. App follow-up: run `npm ci` after a pull or a merge that moved the lock file. Behind its lock file the pre-commit lint ratchet only reports.
- Fixed: in a tree whose `node_modules` or workspace links lead into another tree, `starci app check` reads and writes no record and judges every gate (`CHECK_INSTALL_LINKED`): such a verdict named no package and stayed green after a raise.
- Changed: the boot proof, the database checks, the distribution checks, package builds and a Sonar verdict are kept by their own keys (the code of the judge and what it read), so a raise of `@starci/hfs` alone runs none of the boot proof or database checks again. App follow-up: none; the raise that brings this judges everything once.
- Changed: the structure and secrets checks are kept by their own keys too (the code of the judge and what each of them read), so a raise of `@starci/hfs` alone, or an edit of `hfs.json` or of a manifest, runs again only what read it. App follow-up: none; the raise that brings this judges everything once.
- Changed: the types, format and unit-spec results are kept by the code of `@starci/hfs` that judges them, the settings each program, file and project resolves to, the content of the packages read, and what a spec reads through `fs`. App follow-up: take `@starci/jest-preset` 2.14.0 with this hfs; with an older preset no unit spec is kept.
- Changed: a `@starci` package among what a record read counts by the content it ships, not by its version, in every gate that keys on the packages read; a package that says no content digest stays bound to its version. App follow-up: none.
- Changed: the night run of `cache-verify.yml` starts the run of `dev` when its own jobs have ended. App follow-up: take the managed file.
- Changed: a run says why a step judged again: every part of the fingerprint that moved is named, and the types, test, wiring, database and format steps name what their key read. App follow-up: none.
- Changed: the pin of `axios` is 1.23.0 (npm audit, 26 December). App follow-up: take `axios` 1.23.0 in each front end that lists it and in the lock.
- Added: `images.checks` of `.starcistacks/application-stacks.yaml` names per image a bash script the managed `images.yml` runs on the image it built, with its reference as the argument, before it pushes it (and on a reused digest before this commit names it). A red script leaves the image unpushed; a script that does not exist is refused (`STACKS_IMAGE_CHECK_INVALID`). A program can pass every test on the developer's Node and still die at start inside the image, which carries another patch release. App follow-up: none; an app that names no script builds as before.
- Changed: the base image of every Dockerfile is `node:22.24.0-alpine3.24`: 22.20.0 cannot import the named exports of a CommonJS package from a module under `--disallow-code-generation-from-strings`. App follow-up: change each `FROM node:22.20.0-alpine3.21` of the app to the new image.
- Added: the bundled canon pins name `@starci/steps` 0.1.1.
- Added: the managed `ci.yml` runs `starci app images verify` on every run and the managed `cache-verify.yml` daily: each pinned image is asked of its registry by manifest; a gone digest is red, a rebuilt tag or a silent registry only warns. App follow-up: sync the managed workflows; `ci.yml` stays red on a gone pin until it is repinned.
- Changed: `starci app check --staged` also judges the colour a canvas generator writes (R445, `FE_BRAND_CANVAS_LITERAL`), so it fails at the commit and not only at the push. App follow-up: none for a generator that passes the full check.
- Changed: the bundled canon pins name `@starci/auth` 0.9.6, `@starci/grammar` 0.64.138, `@starci/gallery` 0.1.83 and `@starci/heroicons` 0.5.3.
