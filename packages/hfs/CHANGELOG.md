# Changelog

Versioned history starts at beta; earlier history is in git.

## 6.18.98 - 2026-12-26

- The boot proof says more inside its guard (no exception text): each of its own refusals is its own reason with what to do, and another failure names the error class, the provider and token Nest names, its module and the source file, each held to its shape.
- A new app root overrides `ws` 8.23.1 (GHSA-37g9-w4hg-h9qr under `@nestjs/graphql` 13); an existing app adds the override itself.
- `db.baselineReset` takes one entry or a list, at most one for each database folder, so that several chains are folded together. A pending reset leaves the chain of a database whose own reset is already landed under the immutability rules. App follow-up: none.
- Added: `starci app add job-progress` writes the one job-progress door (`features/realtime/job-progress`), `domain/job-follow` (access rule, mark, guard) and what the api app registers beside them: `followAccess`, the guard after `AuthGuard`, the error kinds and messages of `@starci/jobs` (without them a refused follower is answered 500, not 403). As written a caller follows its own jobs only. `platform/jobs` of a new app no longer passes on follow types; the command adds them, with its own `InjectJobFollow`.
- Added: the front-end template says when the back end could not be reached, and offers a retry (`contexts/code/fe/transport/auth-client.yaml`). The managed `modules/auth/client.ts` implements `onUnreachable`; the skeleton's contracts, session slice, session effect, `useRetrySession` and `SignInForm` show how an app uses it.
- Pins `@starci/auth` 0.9.5, where a back end that cannot be reached no longer reads as signed out. An app that takes it without the steps below shows an empty sign-in page while its back end is away.
  App follow-up, all in one change with `@starci/auth` 0.9.5:
  1. take `modules/auth/client.ts` as the template has it (a managed copy).
  2. add `onUnreachable(listener: (unreachable: boolean) => void): () => void` to `AuthClient` in `modules/auth/contracts.ts`, and implement it in every other client of that interface.
  3. in the session effect subscribe to it too, and keep the flag beside the session status.
  4. on every surface that waits for `signed-out` or for the first answer: while the flag is set, say the server could not be reached and offer a retry that calls `refreshAccessToken`; a sign-in form stays on screen.
  5. where nothing is drawn while the first answer is outstanding: after one second mark the answer late (`sessionLate` of the skeleton) and draw the sign-in form without it.
- Changed: the bundled canon pins name `@starci/grammar` 0.64.137, `@starci/gallery` 0.1.82, `@starci/eslint-canon-be` 3.28.32, `@starci/ai-router` 0.11.1 and `@starci/auth` 0.9.5.
- Changed: `starci app add queue`, `add job` and `add worker` write code that stands on `@starci/jobs` and no copy of the platform any more. A new app gets one thin `platform/jobs` (its settings, one registration, its `Inject...()` decorators), the migration of the package, and its own queue and job. The templates went from 4,806 lines to under 1,000, of which 658 are that migration.
- Changed: the first queue or job of an app gets both migrations of `@starci/jobs` 0.1.1, `<stamp>_jobs.sql` and `<stamp>_jobs-retry.sql`.
- Changed: the bundled canon pins name `@starci/jobs` 0.1.1 and `bullmq` 6.9.0; `db.baselineReset` with a list reports a stray marker once.

## 6.18.97 - 2026-12-26

- Changed: `starci app add queue`, `add job` and `add worker` write code that stands on `@starci/jobs` 0.1.0 and no copy of the platform any more. A new app gets one thin `platform/jobs` (its settings, one registration, its `Inject...()` decorators), the migration of the package, and its own queue and job. The templates went from 4,806 lines to under 1,000, of which 658 are that migration.
- Changed: a queue keeps the `defineJob` of its jobs in `<queue>.contracts.ts`; `<queue>.jobs.ts` had no allowed suffix. The producer module of a generated queue is `<Queue>ProducerModule`, so that a job and its queue may share a name.
- Changed: `add queue` and `add job` refuse with `HFS_ADD_JOBS_OWN_PLATFORM` in an app that still has a `platform/queue` of its own: two outboxes on one database would each miss the jobs of the other.
- Fixed: a generated worker names its options in an interface of its own, and `cli queues` its own decorators, as the lint of the back end asks; what keeps it from starting is logged through a `Logger` (`starci-be/catch-must-account`). The spec of the templates now type-checks and lints what `add job` writes.
- Changed: `cli queues close-sent`, the step after a restore, closes nothing and fails with `JOBS_CONFIG_CLOSED_JOBS` until the app names `closedJobs` at `JobsModule.register` of its cli: how its staff hear of each closed job. `starci app add` says so when it writes the command.
- Removed: the slot `be.platform.queue` and the templates of `platform/outbox`.
- Added: the pin of `@starci/jobs`; `bullmq` is its dependency and no longer one of a new app.
  App follow-up, for nivoos and starci-next: adopt the package in one change of its own, by the changelog of `@starci/jobs`. Until then the copies in the app go on working and stay judged. miamia: none.
- Fixed: a back end of the skeleton no longer loses the lines waiting in the pipe when it stops or crashes: `drainOutputAtExit` waits for them, 5 s at most. A reader of the output that stops never holds the process: past 16 MB per stream lines are dropped and counted (`code/be/logging/line`). A stop signal ends the first process of a container with status 143 (130 for SIGINT).
- Changed: a push of the skeleton logger to Loki carries level, event, time, correlationId, errorName and errorCode alone (`code/be/logging/loki`).
  App follow-up, for every back end that holds the skeleton logger: take `json-logger.service.ts`, `loki-transport.adapter.ts`, `process-output.adapter.ts`, their specs, `logging.log-events.ts` and `index.ts`, and call `drainOutputAtExit` in each server `main.ts` with what closes the listener and then the app, as the template does (`app.close()` alone in a process without a listener, `drainOutputAtExit(logger)` in a command line). The drain needs `@starci/monitor` 0.1.2 in an app that takes the monitor: an older one loses the error that ends the process. A service in `logPush` then shows no error message or stack in Grafana.
- Changed: the bundled canon pins name `@starci/grammar` 0.64.136, `@starci/gallery` 0.1.81, `@starci/monitor` 0.1.2, `@starci/jobs` 0.1.0, `@starci/eslint-canon-be` 3.28.31, `@starci/ai-router` 0.11.0 and `@starci/test-world` 2.2.11.

## 6.18.96 - 2026-12-26

- Changed: errors and web vitals of a front end go through `@starci/monitor` (`contexts/code/fe/error/tracker.yaml`), a back end measures itself with the same package (`contexts/code/be/monitor/start.yaml`). The pin of `@sentry/nextjs` is gone, and an app that imports it, `@sentry/browser`, `@sentry/react` or `web-vitals` is red.
- Changed: the bundled canon pins name `@starci/nest-kit` 0.2.10 (NIVO takes it only with or after its mend of an act whose answer was lost), `@starci/test-world` 2.2.10 and `@starci/bus` 0.2.2.
  App follow-up, for a front end that reports errors: call `startBrowserMonitor` in `instrumentation-client.ts` and `startNextMonitor` with `reportRequestError` in `instrumentation.ts`, and delete `sentry.server.config.ts` and `sentry.edge.config.ts`.

## 6.18.95 - 2026-12-26

- Changed: the bundled canon pins name `@starci/gallery` 0.1.80 and `@starci/bus` 0.2.1 (0.2.0 with its requirement on `@starci/nest-kit` 0.2.9; 0.2.0 and `@starci/hfs` 6.18.94 were never published). App follow-up: take this version with everything under 6.18.94 and `@starci/bus` 0.2.1 where bus 0.2.0 is named.

## 6.18.94 - 2026-12-25

- Added: the logger of the skeleton (`platform/logging`) takes the option `fields`, read for every line as it is written, and reads the running correlation id with `currentCorrelationId` (`correlation.policy.ts`). An app that wires it into the monitor exports it from the entry of `platform/logging`; the skeleton exports nothing no file imports. `LoggingModule.register({ ...options.logging, fields: traceFields })` stamps `traceId` and `spanId` of `@starci/monitor`; the caller's own fields win and the redaction covers both.
- Added: the logger of the skeleton (`platform/logging`) takes the option `fields`, read for every line as it is written, and exports `currentCorrelationId`. `LoggingModule.register({ ...options.logging, fields: traceFields })` stamps `traceId` and `spanId` of `@starci/monitor`; the caller's own fields win and the redaction covers both.
  App follow-up, for an app that takes `@starci/monitor`: copy the five files (`logging.options.ts`, `json-logger.service.ts`, `correlation.contracts.ts`, `correlation.policy.ts`, `index.ts`) with their specs, for the slot is the app's own.
- Fixed: `ENV_PLAIN_UNREAD` and `ENV_SEALED_UNREAD` (R248) reported `APP_ENV`, `METRICS_PORT` or `GLITCHTIP_DSN` where the app hands its environment to `parseMonitorConfig` of `@starci/monitor`, which reads them. App follow-up: none.
- Added: an entry of `ruleParams.be.specDoubles` may name the `kit` its double comes from. `MONITOR` is answered by `createTestMonitor()` of `@starci/monitor/testing`.

## 6.18.93 - 2026-12-25

- Changed: the database alone counts the starts of a job and ends it (`contexts/code/be/jobs/start-count.yaml`). In the templates of `platform/queue` and `platform/jobs` the row counts `starts`, the worker names no stall limit of its own, and a delivery that cannot write its claim or its park waits and uses up no try. A job whose worker kept dying was given up by the broker and its row stayed `running` for good; a database that was away for five tries lost the job.
- Changed: the outbox follows a job until it ended (`contexts/code/be/queues/job-end.yaml`). A row is open until its job is done or parked; the relay asks the broker for every open row again and hands over what it lost. Added with it: `queue_follow`, `queue_end`, `queue_close_sent`, `job_row_over`, and `cli queues close-sent`, the step after a restore of the database.
- Fixed: a parked job could not be resumed. Its new delivery had the id `<jobKey>:r<n>`, and BullMQ refuses a custom id with a colon; the refusal was only logged. The id is `<jobKey>.r<n>`, the tick of a scheduler is written without colons, and a resume a person asked for throws when its hand-over fails.
- Fixed: a job that ran longer than its lease was claimed a second time while its first worker still ran. The runner renews the lease while the job runs (`job_heartbeat`), so `platform/jobs` now needs the timer: a worker registers `RetryModule`, and `platform/retry` exports `CancelTimer`.
- Added: R155 asks for four more scenarios of `fenced-job`: `stopped-worker-parks-once`, `database-away-loses-no-job`, `broker-loses-its-data-runs-once`, `resumed-job-runs-again`.
  App follow-up, for starci-next (nivoos v1.0.0 has it; miamia has no queue):
  1. take `platform/queue` and `platform/jobs` of the templates, with their specs.
  2. migrate every schema that holds a `queue` and a `jobs` table to the columns and functions of `queue-outbox.sql.tpl` and `jobs.sql.tpl`; a row whose job is done or parked is set as ended there, every other sent row stays open.
  3. write one integration spec for each of the four scenarios, on the real broker and database.
  4. run `cli queues close-sent` in the restore road, before anything starts.

## 6.18.92 - 2026-12-25

- Pins Grammar 0.64.133 and gallery 0.1.79. App follow-up: in the changelog of `@starci/grammar`.
- Fixed: a step of `app check` that throws is one error finding of its family, `HFS_STEP_FAILED`, which names the step and the error, and the findings of all other families are printed and stored. The run ended with exit 2 and the bare error, and every finding made until then was lost. The four parts of the `checks` step (project checks, nivoos packages, boot entries, distribution) keep theirs in the same way. No report profile lets the finding pass. Only a refusal of the queue, or a child that was only measured, still ends the run without a report.
  App follow-up: none; such a run now exits 1 with a report, where it exited 2 without one.
- Removed: the field `next` of the sign-in start in the back-end template (`dto/google-start.request.ts`, `dto/provider-start.request.ts`); `returnTo` is the one field (`@starci/auth` 0.9.4).
  App follow-up: take both files as the template has them (they are managed copies), with `@starci/auth` 0.9.4 in the same change. A request that still sends `next` is refused by the app's validation.
- Pins `@starci/auth` 0.9.4.

## 6.18.91 - 2026-12-25

- Pins Grammar 0.64.132 and gallery 0.1.78.
- Fixed: the GraphQL clients of the front-end template sent a mutation up to three times when no answer came (the network, a timeout of 15 seconds, a broken gateway), so a slow answer could send a customer the same message again or buy twice. Only a query is asked again now; a mutation, and whatever is neither, is sent once and its failure is told. A call refused because the session is over still goes again once with a fresh token (`contexts/code/fe/transport/sent-once.yaml`).
  App follow-up: in every front end, `modules/api/graphql/clients/links/retry.ts` as the template has it: `retryIf` answers true for `operation.operationType === OperationTypeNode.QUERY` alone (from `graphql`, a dependency of the app). A button whose write ends without an answer says so and is pressed by the person again; one that charges, sends or creates carries its idempotency key.

## 6.18.90 - 2026-12-25

- Pins Grammar 0.64.131, gallery 0.1.77, eslint-grammar 0.64.20 and stylelint-canon 2.10.5.
- Changed: the front-end template gives the Grammar root the app's router (`contexts/code/fe/i18n/navigation.yaml`); it had neither `navigate` nor `useHref`, so every press on a link of a component loaded the whole app again. The new `components/providers/RoutedRoot` mounts the root with the new hook `useGrammarRouting` (`hooks/i18n`); `app/[locale]/providers.tsx` nests it, the providers stand around the chrome too, and `modules/routes` builds the `navigation`. The spec that builds a new app reads its English pages: every internal link keeps the language.
  App follow-up, measured in a running miamia:
  1. add `hooks/i18n/useGrammarRouting.ts` and `components/providers/RoutedRoot` as the template has them, and `navigation` where the app has none.
  2. mount the one `GrammarRoot` in the client providers, inside next-intl's, with `navigate` and `useHref`; remove the one in the shell, and let the providers stand around the shell.
  3. hand components the plain path of `modules/routes`; one with a locale in front gets it twice.
  miamia `fe/apps/web` and nivoos `fe/apps/admin` need all three; nivoos `fe/apps/web`, `fe/apps/launch` and `fe/apps/landing` pass `navigate` and lack `useHref`, which an app without a locale in its addresses (`localePrefix: "never"`) does not need; starci-next `fe/apps/app` has the hook and hands it to a `RouterProvider` of its own: the root takes it instead.
- Changed: the toast runner of the template (`modules/toast`) takes the action's own words, `errorMessage` and `hint` beside `successMessage`, and shows them as the title and the line under it. It titled every toast "Lỗi" or "Thành công" over a general sentence. The general words stay as the fallback, without `successTitle` and `errorTitle` and with `defaultHint`. A new try closes the toast of the action's last failure.
- Fixed: a call that nobody answered carried the text of the exception as its `message`, and the toast showed it ("Failed to fetch"). The `message` is empty now, and the reader gets the action's line and what to do next.
  App follow-up, together with the toast switch below, in miamia `fe/apps/web`, nivoos `fe/apps/admin` and `fe/apps/launch`:
  1. take `modules/toast/api.ts` and `hooks.ts` of the template, and in `app.toast` drop `successTitle` and `errorTitle`, add `defaultHint`, and write `defaultError` as a line ("Chưa thực hiện được").
  2. in `modules/api/graphql/clients/response.ts` give a transport failure an empty `message`.
  3. give every call of the runner its `errorMessage`, in every language.
  An app that writes to `toastQueue` itself (nivoos `fe/apps/web`) has only the words to look at.
- Removed: `templates/fe/common/app-layout.tsx.partial`, which no template used. App follow-up: none.
- Added: `.starcistacks/uat/` is a Work folder of an app, with one journey a file (`uat/<journey>.yaml`), tracked by git; no unit may be called `uat`. `HFS_STACKS_SHAPE` holds the shape.
- Changed: the managed `.gitignore` lets those files through, by the line `!.starcistacks/uat/*.yaml` after the one of `writing/`.
  App follow-up: write the line into `.gitignore` with the raise of the pin; until then `HFS_MANAGED_FILE_DRIFT` is red.
- Changed: the managed `.husky/pre-commit` ends at the first batch of 50 files that is red, or whose build or tool was refused. It ran every other batch first and failed only then: a commit of nivoos lost an hour to one refused batch of nine.
  App follow-up: write the new template into `.husky/pre-commit` with the raise of the pin; until then `HFS_MANAGED_FILE_DRIFT` is red.
- Fixed: the managed `.gitignore` names `node_modules.starci-*/`, the old install that a stopped `starci npm ci` leaves until the next one.
  App follow-up: write the line into `.gitignore` with the raise of the pin; until then `HFS_MANAGED_FILE_DRIFT` is red.
- Removed: the handling of `HOST_HELD` and its exit 75. The queue of the host has no limit to the wait, so nothing gives that code; `HEAVY_DEFERRED` is the one refusal of the queue, and it ends a check before any other failure. App follow-up: none.
- Changed: the front-end stack no longer says that app code never imports the vendor packages; it leads to `contexts/code/fe/imports/vendor-owner.yaml`, which says what may be imported and where. No check changed.
  App follow-up: none.
- Changed: the front-end template takes the toast of the Grammar, where it took HeroUI's against `contexts/code/fe/form/toast.yaml`. HeroUI's toast covered the bottom bar of a phone, was out of reach behind an open dialog and had a look of its own. `modules/toast/api.ts` writes to `toastQueue`, and `AppProviders` mounts the one `Toaster`, so every page has it, a sign-in or a public page too. The slot `fe.modules.toast` holds `index.ts`, `api.ts` and `hooks.ts`; `toast.tsx` is refused.
  App follow-up: miamia `fe/apps/web`, nivoos `fe/apps/admin` and `fe/apps/launch`, starci-next `fe/apps/app`:
  1. delete `modules/toast/toast.tsx`; in `modules/toast/api.ts` replace `toast.success(title, { description })` by `toastQueue.add({ title, description, tone: "affirmative" })` and `toast.danger(...)` by the same with `tone: "negative"`, with `toastQueue` from `@starci/grammar/common`. `useGraphQLWithToast` and the runners keep their signatures.
  2. in `components/providers/AppProviders` replace `<ToastProvider />` by the template's `<AppToaster />`, beside the SWR scope and inside the Grammar root, and remove any other `Toaster` of the app, as the one in `features/layouts/AppLayout` of starci-next.
  3. add `region`, `dismiss` and `more` to `app.toast` in every language, as the template has them.

## 6.18.87 - 2026-12-25

- Removed: the reading of a `shape.yaml` of `schema: 1`. A record of any other number than 2 is told that it needs `schema: 2`. App follow-up: none, every record on the apps' dev is schema 2.
- Changed: `HFS_APP_GALLERY_SHAPE_INVALID` requires of every record `purpose`, and of every part drawn there `component` (one name) and `pick` (a choice and its row, a list of them, or `none` with a `why`), in every environment.
  App follow-up: write them before raising the pin. Read on their dev: nivoos 665 of 665 records (3999 parts), starci-next-app 132 of 132 (921 parts), miamia 25 of 40 (1 without purpose, 11 parts without `component`, 12 with a list in it, 51 without `pick`).
- Changed: `HFS_APP_GALLERY_SHAPE_MISSING` asks for a record of every page, layout and overlay that draws something, as of every block, in every environment and in an app with no `gallery/shapes` yet. A new app starts with the records of its own units, and no `screen.yaml`.
  App follow-up: record them or name them under `with`. Read on their dev: nivoos 3 (ConsoleLayout, PublicLayout, ThreadListHostOverlay), starci-next-app none, miamia 8 pages. A unit that `add page`, `add layout` or `add overlay` writes is red until its record is written.
- Removed: the reading of a `screen.yaml` of `schema: 1`, and the code `UI_PLACE_MISSING` that listed such a file. A file of any other number than 2 is `HFS_APP_GALLERY_SCREEN_INVALID` and is told it needs `schema: 2`, with the place of each region.
  App follow-up: miamia rewrites its 20 files of `schema: 1` before raising the pin; nivoos and starci-next-app keep no `screen.yaml`.

## 6.18.86 - 2026-12-25

- Changed: the front-end stack that `FE_STACK_FORBIDDEN`, `FE_STACK_UNLISTED`, `FE_STACK_CORE_MISSING`, the scaffold and the lint read is built from `contexts/package/stack/fe.yaml`; `runtime/knowledge/hfs/fe-stack.yaml` was a second list kept by hand, and differed in six concerns. The file keeps its name in the package. Each message names the truth that teaches the library, where it named a rule that is gone.
  New in the list: `rich-text` (the `@tiptap/*` packages) and `visual-effects` (`@starci/visual-effects`), which forbids `canvas-confetti`, `react-confetti`, `js-confetti`, `party-js`, `tsparticles`, `@tsparticles/react` and `react-rewards`. Gone: `pdf` with the pin of `pdfjs-dist`, since the Grammar has no PDF part any more; an app that shows a PDF declares its library in `extraPackages`.
  App follow-up: no app turns red (judged on the dev of nivoos, miamia and starci-next-app: 0 findings each). In `hfs.json` `sides.fe.extraPackages`, nivoos may delete its ten `@tiptap/*` entries and starci-next-app its `@starci/visual-effects` entry: the list holds them.
## 6.18.85 - 2026-12-25

- Changed: the layout lens of the UI audit and `FE_CONTROL_HEIGHT` ask for controls 40 tall on a desk and 44 on a phone, where they said 40 everywhere. App follow-up: none.
- Pins Grammar 0.64.128, eslint-grammar 0.64.19 and eslint-canon-fe 9.22.29.
## 6.18.84 - 2026-12-25

- Changed: `HFS_DIST_DRIFT` and `HFS_DIST_CHECK_FAILED` judge a chart with the values of every k3s unit that installs it (`deploy.k3s.values`), and name the unit; before, a name only a unit sets was never seen. A values file is one that lies directly in the chart's `ci/`; a file in a folder below it is not read as values.
  App follow-up: starci-next-app declares `MINIO_IDLE_TIMEOUT` in `KEYS.md` of prod and of staging, in the commit that raises the pin: two findings without it. miamia and nivoos have no new finding.
- Changed: the lint of the fast level judges, beside the changed files, every file that imports a name whose type the lane changed, through re-exports too. A signature that broke the type-aware lint of a file nobody touched was found by the CI of `dev`. Over 29 landings of nivoos that is 8 files more at the median and 166 at most. A type that reaches a file only through the signature of another file is still the full lint's to find. App follow-up: none.
- Fixed: `HFS_DOCKER_ENTRY` took the value of an option of Node (`--import`, `--require`, `--conditions`) for the file the image runs. App follow-up: none.
- Fixed: the hook of a push of `main` refused with `BRANCH_MAIN_NOT_ON_DEV` when the local `dev` was old. It asks the remote for its `dev`; the local one decides nothing, and a remote that cannot be read refuses the push. App follow-up: none.
- Fixed: `HFS_STARCIWORK_FORBIDDEN` names the folder `.starciwork`, and the Dockerfiles a new app starts with name the rules that judge them, where both named something that is gone. App follow-up: none; an app keeps the Dockerfiles it has.

## 6.18.83 - 2026-12-25

- Fixed: `FE_STATE_PAGE_NOT_SHARED` did not know the page of a failure, whose notice draws no picture, and compared every file the boundaries reached instead: boundaries that share one notice through different pages were red. The page scope of the notice alone decides now. Read on the dev of the apps, nivoos and miamia have no finding before or after.
- Changed: `@starci/jest-preset` is 2.13.0: `process.exit`, `process.reallyExit` and `process.abort` throw in a spec.
- Fixed: this package's own spec run lost results on Linux without a word, since `--test-force-exit` ends a process before its last lines are written. They are written at once now, and a file that did not come to its end, or holds no test, is red and named.
- Note for whoever sets `TMPDIR` or `HOME` to a deep folder: a Unix socket's path holds at most 107 characters. `ssh-agent` puts its socket under `HOME` in a recent OpenSSH and under `TMPDIR` in an older one, and refuses to start when the path is longer; the image job then builds on the runner instead of the remote builder.
  App follow-up: raise `@starci/jest-preset` to 2.13.0 with this version. Read on their dev, no spec of nivoos, miamia or starci-next-app ends its process, so none should turn red.

## 6.18.82 - 2026-12-25

- Fixed: the first commit of a scaffolded app was refused with `BE_UNIT_SPEC_NOT_STAGED` where git could not make it during the scaffold (no `user.name`): `pool-guard.policy.ts` and `log-redaction.policy.ts` came without a unit spec. The skeleton brings both, and the finding names no command that is gone. App follow-up: an app that takes over one of the two files takes its spec with it; nivoos has `pool-guard.policy.ts` without one.

## 6.18.81 - 2026-12-24

- Changed: a rule and a slot are one file each in the harness (`contexts/hfs/rule/`, `contexts/hfs/slot/`); the package carries them as one bundle its build writes (`scripts/bundle-catalog.mjs`). `runtime/knowledge/hfs/rules.yaml` and `slots.yaml` are gone. App follow-up: none, no app reads them.
- Changed: every message, managed file and schema names the truth that answers (`contexts/<folder>/<question>.yaml`) where it named a page that is gone. App follow-up: `starci app check` prints the managed files that differ: the CI, cache-verify, k3s and desktop workflows, `.husky/pre-commit`, `.husky/pre-push`, `sonar-project.properties` and `.gitignore`. Take their text in the commit that raises the pin: the old `.husky/pre-commit` calls `starci app sync` and `starci slot run`, which this CLI does not have, so every commit would fail.
- Added: `statics/` holds the WebVTT captions of a film, `<film>.<language>.vtt` beside `<film>.webm` or `<film>.mp4` (R438); under any other name, or without its film, it is `HFS_STATICS_FILE_KIND`, and captions beside the code are `HFS_STATIC_ASSET_OUTSIDE_STATICS` (R439). A new app loads them in dev and keeps them as text in git. App follow-up, before the first captions: add `-o -name '*.vtt'` to the `find` of `storage-init` in each dev compose file (nivoos has two, miamia and starci-next-app one), else dev serves none and says nothing; add `statics/**/*.vtt text eol=lf` to `.gitattributes`; nivoos also adds `text/vtt vtt;` to the `types` of `.starcistacks/images/statics/nginx.conf`. A video with captions from another origin takes `crossOrigin="anonymous"`, and then the film loads only from a store that allows the origin of the page: nivoos (dev self-hosted) and starci-next-app (dev) name their origins in `MINIO_API_CORS_ALLOW_ORIGIN` and check that each address their pages are opened from is in it. miamia names none, so its store allows every origin: nothing is missing there, it is only untested.
- Added: `platform/graphql` of a new app exports `MaxJsonBytes(n)`, the bound of a free-form JSON value (R42), and R25 accepts it before its first consumer. App follow-up: nivoos, miamia and starci-next-app have a `platform/graphql` without it; an app adds `graphql.decorators.ts` and its export with its first free-form field. nivoos has 42 fields `input-bounded` now reports (40 objects, 2 lists; read on its dev at 400292f6f7), miamia and starci-next-app none.
- Changed: a required file that git ignores is named as ignored, not as missing.
- Changed: the managed `.husky/pre-push` makes one call, `app check --env prod --push-refs "$refs"`; the CLI reads the level from the pushed refs. App follow-up: take the hook in the commit that raises starci-harness: the old one calls `starci lane into`, which is gone.
- Changed: `--help` after an app command prints the lines of that command alone.
- Added: the slot `app.agent-bootstrap`, an `AGENTS.md` at the root of an app (required, tracked: `HFS_ROOT_ENTRY_MISSING` without it); `starci app scaffold` writes it. App follow-up: new file `AGENTS.md` with the text of `contexts/harness/state/app-bootstrap.yaml`, in the commit that raises the pin. It is loaded only when no `CLAUDE.md` stands beside it or in a folder above.
- Added: the `brand.md` a new app starts with asks for the one form its readers are addressed by. App follow-up: none; a sheet that does not say keeps the form its catalog uses.
- Fixed: `starci app secret server-key --rotate` wrapped only the unit of `--env` and then swapped the machine's one identity, so every other unit on that server could no longer be opened. It now wraps every unit of the repository sealed to the old key before the swap, takes the old recipient off all of them after, refuses before touching the server when the owner identity cannot open one of them, and names the units in the dry run. A unit of another repository cannot be seen: run `server-key --env <unit> --execute` there. App follow-up: an app that rotated a shared server's key earlier runs that for each unit left behind.
- Fixed: `BE_SSE_DOOR_PLACEMENT` no longer advises `starci app add realtime`, which the command refuses, and `BE_KIND_DECLARATION` and `BE_KIND_EMPTY` say what to declare instead of naming the command. App follow-up: none.
- Changed: `BE_SCHEMA_OWNER` sends a migration to `db/migrations/<connection>/<stamp>_<name>.sql`: a file in a `migrations/` folder of the back end and a class implementing `MigrationInterface` are refused wherever they sit, `persistence/migrations/` included. `BE_SOURCE_FORM` takes no migration name, and `BE_CONTEXT_COUPLING` reads no foreign key out of TypeScript: `DB_CROSS_SCHEMA_REFERENCE` judges it in the SQL. App follow-up: none, no app has a TypeORM migration.
- Removed: the event-bus pattern templates (outbox, relay, Kafka transport). `starci app add webhook` writes the event bus of an app. App follow-up: none, no command wrote them.
- Removed: R74 (`BE_MIGRATION_REVERSIBLE`) and the TypeORM migrations among the pattern templates: `be.persistence` forbids their folder. The inbox tables come from the SQL migration of `starci app add webhook`, the event bus is pgmq and has no outbox table, and the projection pattern carries its table as `db/migrations/<database>/<stamp>_create-<name>.sql`. App follow-up: none, no app has a TypeORM migration.
- Removed: `starci app check --release --full`, which changed nothing. The release check always runs every row; `--fresh` recomputes every family. App follow-up: none, no app passes it.
- Changed: `monitoring.alerts.telegram` of `application-stacks.yaml` needs `owner` beside `member`; a sealed `ALERTS_TELEGRAM_CHAT_ID` is read nowhere. App follow-up: none, no app declares `monitoring.alerts` on dev.
- Fixed: rethrown errors carry their cause: an unreadable `@starci/jest-preset`, a manifest outside the repository, a schema rollback that failed. The package lints its own source (`npm run lint`, in `npm test`).
- Fixed: on Windows a `tsconfig.json` that is no valid JSON no longer ends `starci app check` with TypeScript's "Debug Failure"; the check goes on and names the file.
- Removed: the design board (`gallery/board`, slot `app.gallery-board`, `HFS_APP_GALLERY_BOARD_*`). The canvas (`.starcistacks/canvas`) is the one drawing. App follow-up: none, no app kept a board.
- Changed: in a gallery of shapes a built page of `design.json` is judged by its record: `HFS_APP_GALLERY_DESIGN_PAGE_MISSING`, `_SHOT_MISSING` and `_CRITIQUE_MISSING` are not raised there.
- Changed: `enforcedBy` of a Master Plan rule takes an hfs rule id (`R<n>`) or `review`; a check preset name is `HFS_MASTER_PLAN_INVALID`.
  App follow-up: none where the plan names only those.
- Changed: the findings for a canon pin and for a managed file that differs from its template name `contexts/update/app/take-version.yaml`. App follow-up: none.
- Changed: `sync/` is `managed/`: it renders what an app must match and compares, and nothing in it writes into an app. The writer of managed files stands with the generators (`scaffold/write-targets.mjs`). `report/` is in `lint/`. The error codes `HFS_SYNC_*` are `HFS_MANAGED_*`. No app imports a moved path.
- Removed: what nothing reached: `scaffold/json-append`, the test-world renderer and `templates/be/test-world/`, the drawing tools of `runtime/scripts/work/`, the `scripts/gates/starcistacks*` gate with its helpers (R10 is held by the stacks checks of `app check`), the git pathspec guard of `runtime/scripts/guards/` (`release-push-gate.mjs` stays), `scripts/hfs/grammar-presentation` with the two Grammar playbooks and `knowledge/ui/presentation/`, `scripts/hfs/architecture.mjs` (the machine is `architecture/index.mjs`), and the copy of runtime files into the lint packages (`sync-bundles`, `runtime/bundle.json`).
- Removed: `.starcistacks/hosts/` is no reserved stack folder and no slot holds a host file: `starci host plan|apply` are gone.
- Changed: the harness design skill is named `/design` in comments and rule texts.
- Changed: the Work of an app lives in `.starcistacks/`. `concepts/`, `brand/` and `master-plan.yaml` keep their names, and `prompts/` is `writing/`, which only an app that writes content has. `concepts` and `writing` are reserved names: no environment can take them.
- Breaking: `.starciwork` is retired. A repository that still has it gets one `HFS_STARCIWORK_FORBIDDEN`, whatever the folder holds. The message says where each part goes, and the app is edited by hand.
- Breaking: `starci app stacks migrate` is gone. No command converts an app; its files are edited.
- `workspace.yaml` is gone: `hfs.json` names the project and its sides.
- Added: a base of `illustration.yaml` or `media.yaml` may be an art direction, field by field, in place of one `text`. Only `version` and `medium` are a must, and a base with a `text` gives the prompt it gave before. R437 judges a prompt file against the block the fields render to.
- `starci app draw` keeps the brand's margin: `margin: 10` on a base (or on one shot) is measured in the picture after Codex drew it, because a model does not hold one it is told. It writes a `.webp` under 2 MiB beside the original, with the app's own `sharp`.
- The scaffold no longer writes `brand/index.yaml`: the brand is `brand.md` and the sheets beside it.
- Added: `starci app draw <shot>` joins the brand with `.starcistacks/brand/shots/<shot>.yaml` and prints the prompt. `--execute` has the Codex CLI of this machine draw it, on the sign-in Codex already has, and writes the picture and its `.prompt.yaml` under `statics/` as a draft. It never draws over an approved picture. An app that wants it writes one shot a picture; nothing refuses an app that does not.
- The brand a new app starts with is an art direction for flat editorial drawing, with a first shot for the 404 page. An app that has a brand keeps it.
- `shape.yaml` holds the thinking that comes before the code: `purpose` (what the page is for), per part `component`, `pick` (the choice it was made by) and `not` (what was passed over, and why), and per shape `leads` (what the eye meets first). People read these fields. None is required, and only `pick` is checked: a text or a list of texts.
- A record may be written before its code: it is `planned` until a file or a picture of it exists. `starci app shape status` says `planned`, `none`, `waiting`, `open`, `needs-owner`, `stale` or `ok`, and `--proposals` lists what reviewers put to the owner.
- A review compares pictures: the brief hands the reviewer those of the record and of the other records at the same address. It no longer lists the components the code draws with. A round from before a reviewer wrote what it saw counts as `stale` and starts again.
- The brief points to `contexts/ui/pick`, one page per choice, from what a screen needs to its component. On a held set of 94 choices an agent with these pages took the right one 82 times (87 %), and 79 of 96 (82 %) with the pages before them; the 9 in 10 aimed at was not reached.
- Pins Grammar 0.64.127 and gallery 0.1.73; the `@dicebear` pins are gone, because Grammar no longer ships it.

## 6.18.80 - 2026-12-24

- Breaking: `heavyMemoryMiB` of `application-stacks.yaml` holds a number only for a program that asks a daemon to work (`docker`, `docker-build`, `docker-compose-up`); every other budget is by tool, folder and cache mode.
  App follow-up: delete the flat keys (`tsc.be.w2: 4096`); the nested ones beside them stay.
- Fixed: the header of `scripts/codegen.mts` names no removed command. App follow-up: its first line, like that of every managed file.
- Changed: the pre-push hook asks `starci lane into` for the branch lanes land into, without a way round for a CLI that lacks the command.
- Fixed: the machine registry of the harness home is found by `cli/package.json` and an `hfs.json` of kind `runtime`, no longer by `ops/checks.yaml` and `policy/quality.yaml`.
  App follow-up: raise the hfs pin, before the harness checkout loses `ops/` or `policy/`.
- Removed: `app sync`, `app shape migrate` and `app secret migrate`. No command converts an app to another form or writes its files from a template (HARNESS-CLI-10). `app check` shows what to edit: each managed-file finding carries `difference`, the diff from the file to its template, or the whole text of a file or block that is missing; it is printed whole, however many files differ. It now also reports a missing managed file and a deploy workflow no environment uses, which only `app sync` did. `app check --staged` compares the managed files, in the place of the hook's `app sync` line.
- Changed: `app secret split` takes one target for every key (`--group KEY=member` for each): it renames a member, merges it with `--into-existing`, or seals it again to its environment's rule. `app secret audit` prints the command.
- Changed: `app desktop init` creates the desktop files that do not exist and names the managed files left to edit; it writes over none.
- App follow-up, by hand, in the commit that raises the pin: delete the line `npx --no-install starci app sync || exit $?` from `.husky/pre-commit` first (the command is gone and the hook would stop on it); then apply what `npx starci app check` shows. The header line of the managed files and the marker lines of the `.gitignore`, README and Sonar blocks no longer name `app sync`, so most of it is one line a file; replace an older marked block, never keep two.
- New finding of R248, `ENV_PLAIN_UNREAD`: a plain key that a chart of `deploy.k3s` or its value files pass to a container of the app is named by the code of that service. Before, only sealed keys were judged, so a chart could pass `MESSAGE_NATS_URL` to code that reads `NATS_URL`. Not judged: a container whose image is no app of the repository, an app with an import that does not resolve, and the keys Node.js, npm, Next.js, the operating system, libpq, the AWS SDK, OpenTelemetry or the harness CLI read themselves.
- Breaking: the block `uat` of the runtime's `config.yaml` (`uat.maxConcurrent`) and `uatSettings` are gone, and an unknown key is refused by its name. No number limits how many UAT runs share a host; memory does.
- The bundled canon pins name `@starci/bus` 0.1.5 (a NATS outage is logged and readiness sees it).

- Changed: a check knows nothing of the host's memory. Work is split by a fixed measure (files and source size of an ESLint chunk, one program per `tsc`) and every child is handed to the CLI's runner at once with its kind; the one pool of the host decides how many run together. `heavyRoom` of the CLI's IO, `onAdmit` and `files` of a child request, `parallel` of `cachedLinters`, `concurrency` of the types family and `STARCI_TSC_HEAP_MB` are gone. A child's time budget is computed here from its file count and counts from its start.
- Changed: a child's result says how its run ended (`state`), when it ran and the workers it was given. A child that was only `measured` is neither a pass nor a fail: the check goes on to the next child, keeps no record or journal of it and ends `HEAVY_MEASURED`, never green; `stopped` and `lost` are incomplete.
- Fixed: the steps table counts a child from its admission. A child waiting in the queue read as one that ran, so the parallelism and the RAM peak of a step were too high on a busy host.
- Changed: `stack doctor` states the machine's RAM against what the environment asks for, not the RAM free at that moment.
- Fixed: `app emit` starts no worker for an app without an operation table, and one that finds no GraphQL server ends well and prints nothing. Both ended with exit 3 after no time, a failed run that never got a memory figure, so each waited for 8 GiB every time.
- Removed: `lint/chunk.mts`, which nothing used.
- Changed: the architecture machine and the unused-symbol rule run in node children of kind `tsc`, one per analysis and side, all handed to the runner at once. They built the TypeScript programs of both sides inside the check's own process.
- Changed: the architecture machine no longer needs what lint judged. Its record holds every violation of the side, and those the blocking lint of the run already reports are left out when it is read, so a run with lint and one without share the record.
- Changed: `app check` hands the CLI a plan and starts no process. Each step judges, and every command it needs is a command of the CLI (`npm exec`, `npm run`, `npm ci`) run by the CLI's one orchestrator. `main` takes the port `orchestrate` instead of `runHeavyNode` and `parityRunner`, and the check's own graph runner is gone.
- Changed: steps that do not wait for each other run together. The generated code and the built packages are made first, by the step `prepare`, so lint and the unit run read them too: in a fresh worktree they used to judge a tree without them.
- Fixed: `app check --gate lint` generates the app's code and builds its packages before it lints, as a run with `types` or `hfs` did; so do `--fix` and the lint ratchet. A fresh worktree got hundreds of `no-unsafe-*` findings for types that were not there.
- Fixed: a lint record holds for the generated files it read. The key left them out, so the errors of a lint without them were served after they existed, until `--fresh`. A workspace package counts in it by its sources too: its lockfile entry is a link, so an edit of its types left the lint of its importers as it was.
- Changed: when the generation or a package build fails, what reads its output is not judged and is named (`not judged: lint, ...`). The failure is the finding, and no branch profile turns it into a report. `types` used to report it, so a run without that gate did not say it.
- Changed: the rules of the structure step run in a node child of their own. They held close to 1 GB on a large app inside the check's own process, most of it outside the V8 heap.
- Changed: Prettier judges a long list in node children, 2000 files each. It ran in up to eight threads of the check's own process, whose memory nothing booked.
- Fixed: hashing a file reads it through one fixed buffer, and the last write of a run hashes each file once, not once per record. On a large app the check's own process grew by some 700 MB while it wrote its records.
- Changed: the steps table shows `took` and `waited`, so a step whose children stood in the queue no longer reads as a slow one.
- Changed: an ESLint child is `node <file>` with its heap set by the CLI alone; the preload of a bound run is in `NODE_OPTIONS`.
- Fixed: a child that reached the deadline its step set (the boot proof) is that step's finding. It was reported as an interrupted run, and the check ended without a verdict.
- Fixed: a workbench of a nivoos package counts as installed when npm's record of the install holds what its lockfile names, not when the record is newer than the lockfile. A workbench with no `package-lock.json` is a finding; it was installed at whatever versions the registry gave.
- Removed: the CPU lanes of a check. They bounded one check only; the one pool of the host decides for all of them, by memory alone.
- App follow-up: raise `@starci/hfs` and `starci-harness` together. In `.husky/pre-commit`, `starci slot run npm -- npx <program>` becomes `starci npm exec -- <program>` (`starci npm exec --kind build -- turbo run build` for the package builds). In `.husky/pre-push`, the separate `deps` calls go and the one check is `starci app check --env prod --level full --push-refs "$refs"`. A workbench of a package without a `package-lock.json` commits one.
- Pins Grammar 0.64.126 and `@starci/gallery` 0.1.72.

## 6.18.79 - 2026-12-24

- Changed: the k3s preflight names its probe pod with a suffix from node:crypto (Sonar S2245), not Math.random.

## 6.18.78 - 2026-12-24

- Fixed: a job whose worker died is not lost. A delivery that met the live claim of a dead worker was completed, and BullMQ dropped a job in silence after its second stop; the delivery is now put back until the claim ends (`job_held_until`), a stop counts as an attempt, and a job whose worker stopped on every attempt is parked with its alert. An app with an older jobs table takes `jobs-held-until.sql.tpl` as a migration.
- Changed: `JobsModule` and `QueueModule` take `schema`; the migrations, the worker and the cli are written with the schema hfs.json declares. `starci app add queue|cli` also writes what its files import.
- Fixed: a back-end cli command that fails exits non-zero. nest-commander swallowed the failure and the process exited 0, so a failed migration or seed read as done; the template logs it once and sets exit code 1, and the check refuses an entry that does not (`BE_CLI_FAILURE_EXIT`).

## 6.18.77 - 2026-12-23

- Fixed: a k3s deploy applies the seeds of its environment. Only the Swarm deploy ran the seed step, so an app that loads a pinned seed-standard came up on k3s without its content and nothing said so. `deploy.k3s.seed: {cronJob, database, memory?}` names what the step runs in; it runs after `helm upgrade` and before the checks, and alone as `starci app stack seed`. The content is read where the verb runs and streamed in; the server gets no repository credential.
- New refusals: `STACK_K3S_SEED_UNDECLARED` (preflight and deploy: a k3s environment loads a pinned standard and declares no `deploy.k3s.seed`), `STACK_K3S_SEED_POD`, and `STACK_SEED_NOT_APPLIED` (the import answered, and reading the stores back does not find the standard: no receipt is written).
- The managed `k3s-deploy.yml` hands the optional `SEED_STANDARD_TOKEN` to the deploy step, on the runner only: run `npx starci app sync --execute`.

## 6.18.76 - 2026-12-23

- Fixed: `DB_FUNCTION_MISSING` (R332) accepts a called function an active migration creates in any schema, such as a capability's own `core_jobs`, not only in a schema `hfs.json` declares.
- The bundled canon pins name `@starci/bus` 0.1.3 (consumers survive a NATS outage).

## 6.18.75 - 2026-12-23

- New check `DB_FUNCTION_MISSING` (R332): a listed database function the back end calls by name (`public.queue_write`, `${schema}.job_claim`) is created by an active migration, so a queue or jobs capability copied without its migration is refused. An app whose baseline predates the provider doors adds `templates/app/auth-provider-doors.sql.partial` as one migration.
- New check `BE_WORKER_START_EXIT` (R189): a worker's `main.ts` calls `process.exit(1)` when its start fails; `process.exitCode` alone leaves a process that looks healthy and consumes nothing. The worker `starci app add worker` writes already does.
- The bundled canon pins name `@starci/bus` 0.1.2 (consumer names with a dot on NATS).

## 6.18.74 - 2026-12-23

- A release tag run leaves a unit pending its cutover alone and names it; new `stack cutover`.
- New check `FE_FONT_LOAD` (R464): the typeface comes from the app's own origin through `next/font`, with the Vietnamese subset, and the page's policy allows it.
- `hooks/<domain>/<name>.server.ts` is a declared file of the front end's hooks (R285): the server read behind a public page's head and preview picture. A route file may import that file and nothing else of the hooks; it may import the SWR query of its domain.
- Pins Grammar 0.64.125, gallery 0.1.71 and eslint-canon-fe 9.22.25.

## 6.18.73 - 2026-12-23

- New slot `app.db.grants`, `db/grants/<name>.sql`: the grants between databases that no migration may write, in three forms (execute on a SECURITY DEFINER function of another database, usage on a schema, select on a table no declared database owns). `starci app db bootstrap` applies them last, and `app stack up` and `stack deploy` also after their migrations; a grant whose object is not made yet waits, and one missing from a fully migrated database fails. Checked by `DB_GRANT_SHAPE` (R255).
- The bundled canon pins name `axios` 1.21.0 (1.20.0 is refused by the audit: GHSA-6746-99mh-37fc, high), `@starci/eslint-grammar-core` 0.64.17 and `@starci/eslint-grammar-offset-pop` 0.64.7.

## 6.18.71 - 2026-12-23

- The managed sign-in entities (slot `be.identity.sign-in`) state the schema of the database that holds them, read from `hfs.json` `databases` (`identity`, else `core`), instead of `public`: an app whose identity service has its own schema reads its own session tables. An app on `public` renders the same files.

## 6.18.70 - 2026-12-23

- The shape review asks the shared questions in neutral words, then the questions of the app's own Grammar, read from its `hfs.json`.
- Pins Grammar 0.64.124.

## 6.18.69 - 2026-12-23

- The shape review asks whether an empty or failed notice alone in a big pane stands in its middle.
- The shape review asks for one title for one thing (HIERARCHY-2).
- Pins Grammar 0.64.123.

## 6.18.68 - 2026-12-23

- Pins Grammar 0.64.122.

## 6.18.67 - 2026-12-23

- Pins Grammar 0.64.121; `list-table.md`: an open row's detail is `DataTable renderDetail`, never content in a cell.

## 6.18.66 - 2026-12-23

- The canon pins take `@starci/grammar` 0.64.120 and `@starci/gallery` 0.1.66.

## 6.18.65 - 2026-12-23

- The managed `.gitignore` leaves out the pictures of the shapes (`gallery/shapes/**/*.png`), as it does the pictures of the pages.
- The canon pins take `@starci/grammar` 0.64.119 and `@starci/gallery` 0.1.65.

## 6.18.64 - 2026-12-23

- The canon pins take `@starci/grammar` 0.64.118 and `@starci/gallery` 0.1.64.

## 6.18.63 - 2026-12-23

- `starci shape review`: question 6 of the brief also asks what each chip is for (`chip.choose.repeat`).
- `npm run dev` of an app's `gallery/` builds the pictures and serves that folder; `npm run live` is the live server, localhost only. Run `starci app sync --execute` to take it.

## 6.18.62 - 2026-12-22

- Everything the gallery keeps is a shape: `shape.yaml` `schema: 2` declares its parts once, names its address and its sample in `gallery/data/`, and carries its review. `starci shape review`, `status` and `migrate`; `UI_REVIEW_DUE` reminds and never blocks (PROJECT-GALLERY-12). Screens are still read.
- New slot `app.gallery-data` (`gallery/data/**`); a changed `shape.yaml` of `schema: 2` may not drop a part its base version had (`HFS_APP_GALLERY_REGION_LOST`).
- A finding of a shape review may name its `root`: `page`, `grammar` or `law`, where it is fixed. `SlotView` takes `scope="page"` on the main read of a page: its failure is drawn at page size.
- Pin Grammar 0.64.116 and `@starci/gallery` 0.1.62.

## 6.18.61 - 2026-12-22

- `screen.yaml` takes `schema: 2`: every region names its place, and a region the old page had cannot vanish unsaid.
- The 404 and 500 templates name their `systemPage`; `slotOfSwr` and `slotOfReads` carry why a read failed (`@starci/next-data` 0.2.3) and `SlotView` draws its mark: offline, failed, forbidden or missing.
- The gallery by shape: `gallery/shapes/<kind>s/<Name>/shape.yaml` has its slots and its checks, `HFS_APP_GALLERY_SHAPE_INVALID` and `HFS_APP_GALLERY_SHAPE_MISSING` (R395, PROJECT-GALLERY-11).
- R367 takes `no-placeholder-as-data`.
- Pin Grammar 0.64.115, HeroUI 3.2.9 and React Aria Components 1.23.0.

## 6.18.60 - 2026-12-22

- Keep npm downloads local on self-hosted runners and restore the npm archive on GitHub-hosted jobs.

## 6.18.59 - 2026-12-22

- Group HFS, project and ESLint modules in `ext/rules/` while reading API 1 manifests in both layouts.
- Recognize manual CLI suites in automatic gates and give manual commits a valid process-specific slot holder.

## 6.18.58

- Restore the managed test:contract script for explicit runs of the fourth Jest project after test typechecking.

- Separate extension rules from project programs, key verdicts on their inputs, recognize FE test commands and delegate covered server directives and JWT policy to blocking lint.

## 6.18.57 - 2026-12-21

- Run release builds, the typecheck script and database drift directly when the app check skips its build family.

## 6.18.56 - 2026-12-21

- Run staged ESLint, Stylelint and prerequisite builds under the same host memory governor as app checks.

## 6.18.55 - 2026-12-21

- Report partial and full workloads separately to the memory governor and accept scoped memory budgets in application stacks.

## 6.18.54 - 2026-12-21

- Model the lazy factory provider of @starci/nest-kit when composing a GraphQL contract. Unknown provider factories still fail the read.
- Emit the same event contract for generic and bracket arrays of strings or numbers. Recognize the shared and block Fragment stylesheets in the front-end slots.

## 6.18.52 - 2026-12-21

- Accept optional per-command memory budgets in application stacks. Document the unchanged result of a declared combined webhook verifier.

## 6.18.51 - 2026-12-21

- Stop repeated catalog lookups after R280 reports a value-flow cap. Preserve the warning and the checks for symbols, error codes and the dynamic-key ledger. Reuse the write index without copying the source list on every lookup.
- Pin `@starci/test-world` to 2.2.7 so Nest boot failures reach the test worker with their original cause.

## 6.18.50 - 2026-12-21

- Remove embedded agent dispatch, provider reservations and obsolete worker configuration. New machine databases use the reduced v4 schema. Existing verified v3 stores keep their data.

## 6.18.49 - 2026-12-21

- The cache verification workflow installs Helm and kubeconform for charts, Terraform for modules and ShellCheck for deployment scripts in the hfs shard.

## 6.18.48 - 2026-12-20

- ESLint splits each side into batches limited by the configured file count and heap budget. When memory is scarce, fewer children run at once and pending batches start as children finish. This avoids oversized batches during multi-side and release checks.

## 6.18.47 - 2026-12-20

- The bundled canon pin of `@starci/test-world` is 2.2.6 (app names of a test world are kebab-case, h-test-world-app-names); no other change.

## 6.18.46 - 2026-12-20

- `http-security` is a per-connection platform capability (h-lane-http-security-per-connection): `perConnection` of slot `be.persistence` is `[event-bus, inbox, jobs, http-security]`, so each back-end service keeps the rate-limit windows of `platform/http-security` in its own domain database, as it keeps its outbox, inbox and jobs, with no connection to another service's database, and R35 (`BE_SCHEMA_OWNER`) no longer refuses its table registered on several databases. Any other capability whose table appears in more than one database is still refused. The list stays the harness's alone: no hfs.json key or app option extends it. The R35 and R178 laws (runtime and `contexts/hfs/rules.yaml`), the slot comment and the Vietnamese meaning of `BE_CONTEXT_PLATFORM_TABLES` and `BE_SCHEMA_OWNER` name the list and its reason; the slot manifest is 3.47.0 (minor: a check result can only turn green). `project-graph.contexts.spec.ts` of eslint-canon-be proves the http-security table on 4 databases passes and a domain table on 2 databases is still `BE_SCHEMA_OWNER`.

## 6.18.45 - 2026-12-20

- Every app has a dev environment (owner 2026-12-20: "app nào cũng có dev hết nhé"), also one whose unit runs several processes on several databases of one plain postgres (h-lane-dev-process-db). A unit's `local.database.holds` lists the hfs.json databases its database component holds (absent: every declared one): `stack up` sets up the four roles, the shared objects (db/bootstrap.sql) and the extensions of those only, adopts and migrates only those, change data capture and `db upgrade` reach only those, the live pending-migrations check reads only their ledgers, and `starci app db migrate|adopt --env <env>` migrates the held databases and refuses another (`STACK_LOCAL_DB_ROLES`), so NIVO OS's `dev/control` on `postgres:17-alpine` never meets core's pgvector. A process binds its own database with `local.processes[].database: {name, urlEnv}`: `stack up`, `stack restart` and the seed app commands hand it that held database's own app-role URL under `urlEnv` (`<urlEnv>_FILE`, a file of its own per process, or the variable with `database.urlAs: env`) and not the unit's `database.urlEnv`, which stays the URL of the runs that bind none. `database.urlEnv` names the URL key of a held database (or the unit holds one). R372 (`STACKS_LOCAL_CONFIG_INVALID`) refuses a `holds` or binding name hfs.json `databases` does not declare, a binding to a database the unit does not hold, a binding without the `database` block and an empty or repeated `holds`; R454's key inventory counts a binding's `urlEnv` as a key of its process. The schema, the R372 law and `contexts/project/stacks.md` ("The databases a unit holds, and each process its own", with the dev/control example) say so; `stack-local.spec.mts` and `stack-local-rules.spec.mts` prove it.

## 6.18.44 - 2026-12-20

- R93 (`ARCH_GRAMMAR_EXPORT_BYPASS`, `ARCH_GRAMMAR_CONTRACT_INVALID`) admits `<grammar>/layers.css`, the lock-layer order, beside the selected style entry when the installed Grammar exports it. stylelint `starci/globals-shape` (R61, stylelint-canon 2.10.3) requires that import first in every app `globals.css`, and R93 refused it, so no app `globals.css` could pass both; the order never replaces the style entry (h-grammar-layers-entry).

## 6.18.43 - 2026-12-20

- A k3s environment may declare `deploy.auto: true` beside `deploy.dispatch: {actors: [...]}` (owner 2026-12-20: a release reaches prod by itself, no human step; h-lane-auto-prod-deploy). R294 (`STACKS_DEPLOY_CONFIG_INVALID`) no longer refuses the pair as alternatives; both still need `deploy.remote` and custody `environment`. `starci app sync` then renders a `deploy-<env>-<stack>` job in ci.yml that calls k3s-deploy.yml with operation deploy after the green verdict and the images job, and the release tag run's `preflight-<env>-<stack>` job still runs before the images. The actor guard, the first step of every job of k3s-deploy.yml, admits a release tag push by a listed actor (`github.actor` and `github.triggering_actor`) for the preflight, and for the deploy only when the unit declares `deploy.auto` (`on_tag`). Any other event, operation or actor is refused before a secret is read, and a `dispatch` unit without `auto` still deploys only by a manual run. The deploy job runs its own preflight, then `stack deploy --rollback-on-fail`, which verifies the release, its workloads and every `deploy.verify.http` journey. The R294 law, the schema, `contexts/project/edition.md` and the k3s-deploy.yml header say so. `stack-k3s-release.spec.mts` and `stack-preflight.spec.mts` prove the rendered jobs and the guard.

## 6.18.42 - 2026-12-20

- The file line budget (R20 `HFS_SIZE_GROWTH`, `ruleParams.common.fileLines.soft` of `knowledge/hfs/slots.yaml`) is 2000 lines, up from 500 (owner, h-lane-file-lines-2000). The rule stays at error with its ratchet: a new file over 2000 lines is refused and a file over 2000 may not grow against its parent commit; `hardGrowth`, `functionLines: 80`, `featureFiles: 250`, the slot budgets and the runtime `diff` limits are unchanged. The loosening ceilings of `design-truths.yaml` (slots.yaml and runtime-slots.yaml) are 2000 and its pin is renewed; the slot manifest is 3.46.0 (minor: every repository pinned to major 3 stays green). `loosening-state.spec.mts` holds 2000 as the pin, 2001 above it as red and 500 as a tightening.

## 6.18.41 - 2026-12-20

- Pins raised in h-batch-34: @starci/grammar 0.64.112 (canon-pins.yaml).

## 6.18.40 - 2026-12-20

- `HFS_TEXT_CORRUPT` (R311): a question mark closing an acronym (`SSH?)`, `API?.`) ends a real question and passes; two or more capitals that are no Vietnamese syllable onset cannot be a syllable that lost its last letter. An onset run (`NG?.`, `TR?,`) and a lowercase word (`ssh?)`) are still refused.
- `app check --level dev` (lane lint): ESLint is named only the files its side's installed config lints (`lintScopeOf`, the canon scope a whole-side run enumerates), so a `next.config.ts` beside an app no longer comes back "File ignored because no matching configuration was supplied"; and the diff runs one child per workspace, one after another (`workspaceGroups`), so a child holds one workspace's TypeScript programs instead of every app's at once (a 3,600-file fe diff across five apps outgrew the 8 GB eslint cap, exit 134; the largest workspace alone peaks at 5.5 GB). A side whose scope cannot be read is a tool error and the run is red.
- Fixed (h-lane-sync-prettier-hang): the package's spec run (`scripts/node-test.mts`) can no longer hang. `sync-prettier.spec.mts` held a gate for about 50 minutes until its worker was killed: `node --test` was given no timeout and waits for ever for a test that never answers or a spec process whose event loop is held open after its tests passed. The run now passes `--test-timeout` (STARCI_TEST_TIMEOUT_MS, default 10 minutes) and `--test-force-exit`, so a stuck test fails at error level (`test timed out`) and a leaked handle ends the process; `sync-prettier.spec.mts` also fails its own tests after 2 minutes. `node-test-runner.spec.mts` proves both with a stuck-child and an open-handle fixture.
- Fixed (h-lane-cache-path-segment): `check-cache-test-family.spec.mts` no longer fails in a lane whose folder name holds `alpha` (`h-lane-cli-alpha-275`). It asserted that no closure entry of the gamma spec includes the text `alpha`, meant for the alpha domain module, and the entry for the jest-preset's setup file (`matchers.js`) is a path out of the app that runs through the lane folder. The check now matches the module as a path segment under `be/src/modules/domain` inside the app (`inModule`), and a spec proves a lane folder named alpha passes while a real alpha module file in the closure still fails.

## 6.18.39 - 2026-12-19

- Pins raised in h-batch-32: @starci/grammar 0.64.109 (canon-pins.yaml).

## 6.18.38 - 2026-12-19

- Pins raised in h-batch-31-2-1: @starci/grammar 0.64.108 (canon-pins.yaml).

## 6.18.37 - 2026-12-19

- Pins raised in h-batch-31-1: @starci/grammar 0.64.107 (canon-pins.yaml).

## 6.18.36 - 2026-12-19

- `grammar-vendor-parity`: aligned `WRAPPERS_SCHEMA` with `starci/vendor-wrappers`, fixed bare `data-grammar-*` attribute stamp matching against foreign `starci-*` component classes, and added value-verified `isVendorMirrorLock` inside `@layer starci-grammar-lock*` (resolving CSS custom-property aliases and neutral keyword resets with zero allowlists).

## 6.18.35 - 2026-12-19

- Pins raised in h-batch-29: @starci/eslint-grammar-common 0.64.10 (canon-pins.yaml), @starci/grammar 0.64.105 (canon-pins.yaml), @starci/stylelint-canon 2.10.3 (canon-pins.yaml).

## 6.18.34 - 2026-12-19

- Retargeted `R339` from retired `Mascot` (`FE_MASCOT_ASSET_SLOT_MISSING`) to `Illustration` (`FE_ILLUSTRATION_ASSET_SLOT_MISSING`, `illustration-asset-slot-required`) and synced `R338` to reference `Illustration` and framed `Image` (Q07 / `#29`).

## 6.18.33 - 2026-12-19

- Pins raised in h-batch-26: @starci/grammar 0.64.104 (canon-pins.yaml), @starci/stylelint-canon 2.10.2 (canon-pins.yaml).

## 6.18.32 - 2026-12-19

- Pins raised in h-batch-25: @starci/gallery 0.1.52 (canon-pins.yaml), @starci/grammar 0.64.103 (canon-pins.yaml).

## 6.18.31 - 2026-12-19

- Pins raised in h-batch-24: @starci/grammar 0.64.102 (canon-pins.yaml).

## 6.18.30 - 2026-12-19

- Pins raised in h-batch-23: @starci/grammar 0.64.101 (canon-pins.yaml).

## 6.18.29 - 2026-12-19

- Pins raised in h-batch-22: @starci/grammar 0.64.100 (canon-pins.yaml).

## 6.18.28 - 2026-12-19

- Pins raised in h-batch-21: @starci/grammar 0.64.99 (canon-pins.yaml).

## 6.18.27 - 2026-12-19

- Pins raised in h-batch-19: @starci/grammar 0.64.98 (canon-pins.yaml).

## 6.18.26 - 2026-12-19

- Pins raised in h-batch-18: @starci/grammar 0.64.97 (canon-pins.yaml).

## 6.18.25 - 2026-12-19

- Pins raised in h-batch-17-2: @starci/grammar 0.64.96 (canon-pins.yaml).

## 6.18.24 - 2026-12-19

- Pins raised in h-batch-17-1-1: @starci/grammar 0.64.95 (canon-pins.yaml).

## 6.18.23 - 2026-12-19

- Pins raised in h-batch-16: @starci/grammar 0.64.94 (canon-pins.yaml).

## 6.18.22 - 2026-12-19

- Pins raised in h-batch-15: @starci/grammar 0.64.93 (canon-pins.yaml).

## 6.18.21 - 2026-12-19

- Pins raised in h-batch-14: @starci/grammar 0.64.92 (canon-pins.yaml).

## 6.18.20 - 2026-12-19

- Pins raised in h-batch-13: @starci/grammar 0.64.91 (canon-pins.yaml).

## 6.18.19 - 2026-12-19

- Pins raised in h-batch-12: @starci/eslint-grammar-common 0.64.8 (canon-pins.yaml), @starci/grammar 0.64.90 (canon-pins.yaml).

## 6.18.18 - 2026-12-18

- Pins raised in h-batch-11: @starci/eslint-grammar-common 0.64.7 (canon-pins.yaml), @starci/grammar 0.64.89 (canon-pins.yaml).

## 6.18.17 - 2026-12-18

- Pins raised in h-batch-10: @starci/grammar 0.64.88 (canon-pins.yaml).

## 6.18.16 - 2026-12-18

- Pins raised in h-batch-8: @starci/grammar 0.64.87 (canon-pins.yaml).

## 6.18.15 - 2026-12-18

- Pins raised in h-batch-7: @starci/grammar 0.64.86 (canon-pins.yaml).

## 6.18.14 - 2026-12-18

- The rule catalog carries R462 `HFS_IMPORTS_FIRST` (`imports-first` of both canons). The runtime and verb sources that wrote an export or a declaration above an import (`db/migrate`, `engine/db/machine`, `rules/database`, `view`, `scaffold/add`, `stack/config`) and the front-end template `next.config.ts` now import first; no behaviour change. The stack pins and the bundled canon pins name `@starci/hfs@6.18.14`.

## 6.18.13 - 2026-12-18

- `starci app db drift` no longer reports a system-catalog table as missing: an entity whose schema is `pg_catalog` or `information_schema`, or whose unqualified table PostgreSQL resolves in `pg_catalog` (searched before the search_path), maps a table PostgreSQL provides and is not compared. A schema-qualified column type (`extensions.halfvec`) compares by its bare name, the one TypeORM accepts.

## 6.18.12 - 2026-12-18

- The bundled canon pins name `@starci/stylelint-canon@2.10.1` (`fragment-scope` refuses `@layer starci-*` and `@layer grammar-*` writes in app CSS).
- The bundled canon pins name `@starci/stylelint-canon@2.10.1`.
- Added (h-gx-a08-fast-gate-disables): diff-scoped lint in `app check --level dev` (changed TS/TSX, changed `fe/` CSS, plus `@starci/grammar` importers when Grammar is bumped), error-only lint gate (`--max-warnings=0`, no warn budget) in `app check` and `pre-commit`, HFS/CI disable grep gate refusing `eslint-disable`, `stylelint-disable`, `@ts-ignore`, `@ts-nocheck`, and `@ts-expect-error` in app source, and dropped the redundant `/* eslint-disable */` header from the GraphQL codegen template.
- The bundled canon pins name `@starci/grammar@0.64.83`, `@starci/gallery@0.1.34`, `@starci/eslint-canon-fe@9.22.18` and `@starci/eslint-grammar-common@0.64.6`, the versions their folders hold.

## 6.18.11 - 2026-12-18

- The bundled canon pins name `@starci/grammar@0.64.81`, `@starci/gallery@0.1.33`, `@starci/eslint-grammar-core@0.64.15`, `@starci/eslint-grammar-offset-pop@0.64.5` and `@starci/jest-preset@2.12.8`.

## 6.18.10 - 2026-12-18

- The bundled canon pins name `@starci/grammar@0.64.80`, `@starci/gallery@0.1.32`, `@starci/eslint-canon-fe@9.22.17` and `@starci/eslint-grammar-common@0.64.2`.

## 6.18.9 - 2026-12-18

- R61 names the new stylelint rule `palette-owner`: a brand package may publish an app palette under the prefix its `package.json` declares (`starci.brand.prefix`), defined only in its own brand.css as colours. The bundled canon pins name `@starci/stylelint-canon@2.10.0`.
- The bundled canon pins name `@starci/gallery@0.1.31`.
- The bundled canon pins name `@starci/grammar@0.64.79` (the workflow node anatomy of the graph ext).

## 6.18.8 - 2026-12-17

- The generated CLI catalog lists `starci check publish-shape` (and the verbs it was behind on): a publishable package ships no `file:`/`link:`/`workspace:` specifier in `dependencies` or `peerDependencies` and requires no private sibling.
## 6.18.7 - 2026-12-17

- The bundled canon pins name `@starci/eslint-grammar-common@0.64.1`, `@starci/eslint-grammar-core@0.64.14`, `@starci/eslint-grammar-offset-pop@0.64.4`, `@starci/eslint-canon-fe@9.22.16` and `@starci/stylelint-canon@2.9.17`.

## 6.18.6 - 2026-12-17

- The bundled canon pins add `@starci/eslint-grammar-common@0.64.0` (the Common layer's Grammar lint, which the family lint packages extend) and name `@starci/eslint-canon-fe@9.22.15`, `@starci/eslint-grammar-core@0.64.13` and `@starci/eslint-grammar-offset-pop@0.64.3`; the `grammar-lint` fe-stack concern lists the Common package, `eslint-grammar-common` joins the bundled-runtime packages and the lint fingerprint families, and the Fragment rules are cited as `starci-grammar/fragment-only-library` and `starci-grammar/fragment-css-import`.

## 6.18.5 - 2026-12-17

- R446 (`FE_GLOBALS_NOT_ONE`) lets a Fragment stylesheet, `<kebab-name>.fragment.css`, through: it is the app's own CSS of a Grammar Fragment region, not a second global sheet. Any other extra stylesheet is still refused.
- The bundled canon pins name `@starci/eslint-canon-fe@9.22.14`, `@starci/eslint-grammar-core@0.64.12` and `@starci/stylelint-canon@2.9.16`.
- The bundled rule catalog lists `fragment-scope` among the R61 enforcers.

## 6.18.4 - 2026-12-17

- `server-safe-entry` (FE_ENTRY_REACHES_CLIENT, R55) no longer refuses a `"use client"` module: that directive is a legal boundary a Server Component may render, so an entry may re-export its components and the walk stops there. It now refuses a hook call, `createContext` or a re-exported hook in a module reached without crossing a boundary, and a re-export of a non-component value (a plain function, constant or class) of a `"use client"` module, which a server caller receives as a client reference it cannot call.
- The bundled canon pins name `@starci/eslint-canon-fe@9.22.13`.
- The bundled rule catalog lists `empty-options-type` and `no-shared-mutable-state` among the R45 enforcers.

## 6.18.3 - 2026-12-17

- Extra package entries (FE-FOLDER-5): a UI package may declare `"./<name>"` in `exports` and write it as `src/entries/<name>.ts`. `frontend-source-layout` (FE_SOURCE_LAYOUT_INVALID) accepts exactly the declared entry files there; `package-shape` (FE_PACKAGE_SHAPE) judges the key, its `./dist/entries/<name>` targets and the source file; the new machine check `server-safe-entry` (FE_ENTRY_REACHES_CLIENT, R55) refuses an entry whose runtime import chain reaches a hook-using, `createContext` or `"use client"` module.
- The bundled canon pins name `@starci/eslint-canon-fe@9.22.12`.

## 6.18.2 - 2026-12-17

- The bundled canon pins name `@starci/eslint-canon-be@3.28.20` (`PublicReason.PublicAsset`; `no-non-ascii-source` refuses a letter written as a Unicode escape).

## 6.18.1 - 2026-12-17

- Require `@starci/seed@0.3.4`; the bundled canon pins name `@starci/common@1.0.4`, the dependents it forced and `@starci/eslint-canon-be@3.28.18`; the `empty-options-type` scaffold templates use `EmptyOptions`.
- The bundled canon pins name `@starci/nest-kit@0.2.7` (LazyRef).
- A root package manifest may declare `"starci": { "runtime": { "name", "file" } }`, its one composition root (`packageContract(file).runtime` of the packages view), validated like `outcome`.

## 6.18.0 - 2026-12-17

- Migrate all app/project script and extension slots, rules, templates, sync, scaffold, and docs from `.mjs` to `.mts` (`scripts/codegen.mts`, `scripts/{env-sync.mts,with-secrets.mts,set-secrets.ps1,build-*.mts}`, `scripts/integration/*.mts`, `browser/stack.mts`, `apps/<app>/bundle.mts`, `ext/checks/<name>.mts`, `ext/hfs/*.mts`, `ext/lint/*.mts`), keeping `.mjs` only for managed 1-line third-party tool configs (`eslint.config.mjs`, `stylelint.config.mjs`, `postcss.config.mjs`, `next.config.mjs`).
- Narrow the `BE_CONTEXT_OWNER` (`context-owner.mts`) multi-DB identity exception to imports of `AuthGuard`/`CredentialGuard` only, keeping general cross-context `domain/identity` imports rejected.
- Ship `templates/**/*.mts` in the published `@starci/hfs` tarball.

## 6.17.86 - 2026-12-16

- Add optional tracked HFS slot `app.gallery-shoot` (`gallery/{shoot.json,fixtures/**,screens/**/*.state.json}`) and optional ignored slot `app.gallery-session` (`gallery/.session/**`).
- Ignore `gallery/.session/` in `templates/common/gitignore.base`.
- Pin `@starci/gallery` to `0.1.30` (`@starci/gallery/shooter` and `@starci/gallery/shooter-cli`).

## 6.17.85 - 2026-12-16

- Pin `eslint` to `10.17.0` and align `@starci/*` canon pins with their package manifests.
- Keep idempotency knowledge and scaffold exports aligned with `JobPruneService`.

## 6.17.84 - 2026-12-16

- Add the `server` back-end app kind (`be.app.server`) with explicit `transports` declarations, HTTP/background transport helpers, and `templates/be/image/server/Dockerfile`.
- Add `@starci/bus`, `eventemitter2`, and `nats` to `infraOwners` and `canon-pins.yaml`.
- Replace `@nestjs/schedule`, `JobTickService`, and `job_ticks` in jobs templates with bounded `JobPruneService` and expose `JobPruneService` and `JOB_CLAIMS` in both full and `requestsOnly` modes.
- Support cron schedules (`{ cron, tz?: "UTC" }`) alongside interval schedules in `QueueSchedulerDefinition` and `BullmqQueueTransportClient`.
- Add `cli queues prune` to the scaffolded queues CLI group.
- Restrict Redis queue consumers to `worker` apps and scaffold `be/apps/worker` (`ensureWorkerApp`) on `add queue`, `add job`, or `add worker`.
- Upgrade the `be/apps/cli/Dockerfile` template and `imageFiles` to bundle `starci-harness`, `postgresql17-client`, and conditional runtime inputs (`application-stacks.yaml`, `db/`, and tracked `.starcistacks` seeds) so the `cli` image runs both app CLI commands and `starci app db` operations.

## 6.17.83 - 2026-12-16

- Run PostgreSQL and MinIO directly from their digest-pinned StarCi images across dev Compose, Swarm and k3s, and mirror `statics/` through a one-shot `storage-init` service on the pinned `mc`.
- Keep application-specific asset jobs (`images.jobs`) as the only extra image builds of the release and nightly verification workflows.
- Generate independent frontend and backend Dockerfiles with an optional development ingress template.
- Scaffold queue retention by kind and bounded cleanup of completed database jobs.
- Restore isolated coverage caches with the runner's ownership.

## 6.17.82 - 2026-12-15

- Require unversioned schema identifiers across HFS declarations, gates, queue messages, generated contracts and scaffolds.

## 6.17.81 - 2026-12-15

- Accept per-project k3s guest sizes, runner placement and remote BuildKit targets in the application stack declaration.

## 6.17.80 - 2026-12-15

- Resolve each unit's SOPS decryption identity by its GitHub Environment and reject ambiguous stores.
- Allow self-hosted runners to use a pinned Debian Node image for frontend compilers that need a newer glibc.
- Verify bootstrap role attributes inside drift and migration transactions for a byte-pinned historical role declaration.

## 6.17.79 - 2026-12-15

- Verify unchanged migrations moving from the flat chain into a named database. Recognize the historical application role guard only when the bootstrap guarantees the role already exists.

## 6.17.78 - 2026-12-14

- Changed (h-static-every-level, `cache/gate-cost.mts`, `cache/fast-level.mts`, `cache/hfs-family.mts`): the check levels split by cost, never by moment. Every gate family and every step of the check graph declares its cost (static: hfs, secrets, format, db, uiaudit; heavy: types, test, lint, wiring, sonar, build, audit, and the checks, coverage, ratchet and sonar-scan steps). Every static gate now runs at the fast level (`app check --level dev`, the pre-push hook of dev and lane/*, `lane gate`): the hfs rules (structure, sync, schemas, docs paths: HFS_PLAINTEXT_SECRET, HFS_DOC_PATH_MISSING, HFS_SLOT_UNDECLARED and the rest), the secrets, format and ui-audit families join db, types and the lane's tests. The structure pass at the fast level leaves its three heavy parts (the contract emit, the architecture machine, the unused-symbol analysis) to the main cut, serving their committed record while the side they key on is unchanged, and names what it left. `check-static-level.spec.mts` holds the law: every static family is in the fast level, every graph step declares a cost, every per-file rule has its staged judgement (`STAGED_FILE_RULES`). A release finding of a static gate the fast level did not run is a harness defect.
- Added (h-static-every-level, `stack/preflight.mts`): `starci app stack preflight --env <env>/<stack> [--tag|--sha|--image] [--execute]` proves a k3s cluster can take a release before anything is built: the server tools as the deploy user (helm, kubectl, the cluster, passwordless sudo or a readable kubeconfig, age for run-command; `STACK_PREFLIGHT_TOOL`), `helm template` with the value files on the server (`STACK_PREFLIGHT_RENDER`), the sealed keys of the Secrets the deploy makes (`STACK_PREFLIGHT_SEALED`), every Secret and key the rendered pod specs reference, optional and helm-hook ones included, against the chart, the deploy and the cluster read by key NAME only (`STACK_PREFLIGHT_SECRET_MISSING`, `STACK_PREFLIGHT_SECRET_KEY_MISSING`), and the probes of the new `deploy.k3s.preflight` (`{image, probes: [{name, url} | {name, tcp}]}`, R294 and the stacks schema) from a short pod inside the cluster (`STACK_PREFLIGHT_PROBE`).
- App follow-up: `npx starci app sync --execute` regenerates ci.yml (one `preflight-<env>-<stack>` job per k3s unit a release deploys, deploy.auto or deploy.dispatch actors; the images job needs them; the verdict judges them; CI_STANDARD `preflightJobPrefix`) and k3s-deploy.yml (operation `preflight`, and the preflight step before every deploy). An app declares its probes under `deploy.k3s.preflight`.

## 6.17.77 - 2026-12-14

- Changed (h-config-only-release, `cache/image-inputs.mts` `versionlessId`, `cache/artifact-key.mts` `artifact-key@2`): an image's source key reads the app root's `package.json` and its npm lockfile without their release number (`version`, and the lockfile's `packages[""].version`), so a release cut that changes only charts, values, sealed secrets or documents moves no key and the release's images job reuses every image by digest (`imagetools create`) instead of building it. Every other change of those files (a script, a dependency, a pin) still moves the key. A lockfile is an input only when a COPY, an ADD or a bind mount reads it (it was added to every image of the context root whether read or not, so a pin bump rebuilt a database or static image that installs nothing). The recipe bump re-keys every image once. Cost: an image no longer carries its release number in the root manifest; an app that shows its version takes it from the deploy (contexts/project/cicd.md "Image source keys").
- Changed (`sync/stack-images.mts`): each image of `images.yml` logs one line in its job and the run summary: `<repo>: reused <digest> (fingerprint match: source <key>), not rebuilt`, `<repo>: rebuilt (no build of the source <key> yet)`, or `<repo>: rebuilt (no fingerprint lookup: ...)`. App follow-up: `starci app sync` rewrites `images.yml`.
- Fixed (`cache/run.mts` `runStructureStep`, `cache/side-key.mts`, `cache/hfs-family.mts`): the architecture machine's record (its contract coverage) depended on whether the workspace packages a side reads through a `dist` had been built when the structure step ran, so a warm round on a fresh tree and the gate after it wrote two records under one key (the release then found its tree dirty). The structure step now runs the code generation and the package builds of the `types` step first (stamp-skipped, so `types` skips them after), a side's key holds the tracked sources of every built package outside it, and a run whose generation or build failed stores no whole-program record. Two runs on one tree write byte-identical records (`src/check-hfs-built-first.spec.mts`). Side keys change once, so the be/fe machine, unused-symbol, contract-emit, wiring and boot-entry records miss once.

## 6.17.76 - 2026-12-14

- Fixed (h-run-command-age-user, `stack/age-install.mts` `installAgeForUser`, `stack/run-command.mts`): `starci app stack run-command` stopped with `STACK_RUN_COMMAND_NO_AGE` (nothing run) on a k3s server whose deploy user has no passwordless sudo, because it installed age with stack prepare's root installer (the package manager, then the static binary into /usr/local/bin, both over `sudo -n`). run-command runs age as the deploy user only, so it no longer asks for root: an `age` already on PATH is used, else the pinned official static release (v1.2.1 linux-amd64, its sha256 checked before extraction, the same pin as the CI's install step) is installed without sudo into the user-owned `$HOME/.local/share/starci/bin`, and the remote script puts that folder at the end of PATH. A failed install still refuses `STACK_RUN_COMMAND_NO_AGE` before anything runs. `stack prepare` and `secret server-key` keep the root installer (root runs their age). The password's path is unchanged: made on the server, on the command's stdin, returned only age-encrypted.

## 6.17.75 - 2026-12-14

- Added (h-k3s-run-command): `starci app stack run-command --env <env>/<stack> --command <name> [--arg <key>=<value> ...] [--execute]` runs a one-shot command an app declares in `deploy.k3s.commands.<name>` (`{ deployment, container?, argv, args?: {<key>: token|text}, stdin: generated-password, recipients: [age1...] }`, judged by R294's normalizeDeploy and the stacks schema) inside the Deployment by `kubectl exec -i`, with a password made on the server on its stdin, and returns that password only encrypted with age (ASCII armor) to the declared recipients. The argv is fixed in the repository; only the declared arguments come from the caller, each checked against its kind (`token`: `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`; `text`: letters, marks, digits, single spaces and . _ -, at most 80) and passed as `--<key> <value>`, two argv entries; an undeclared command (`STACK_RUN_COMMAND_UNDECLARED`), an undeclared, missing or malformed argument (`STACK_RUN_COMMAND_ARG`) is refused before any server is reached. One remote `bash -s` script first proves that age encrypts to every recipient and that the Deployment exists (else nothing runs), makes a 32-character password from /dev/urandom, pipes it to the command from the builtin printf, masks it in the command's output (and then withholds that output), and only when the command exits 0 prints the armor; a failed command drops its password. The password is never an argument, an environment variable of the pod, a file, an output line or a CI log line, and it never reaches the CI runner. A dry run until `--execute`; age is installed on the server by the same installer as `stack prepare` when it is missing.
- App follow-up: the generated `k3s-deploy.yml` gains the operation `run-command` (inputs `command` and `args`, key=value pairs separated by spaces; the dispatch-actor guard and the GitHub Environment hold it as they hold a deploy) and writes the armor into the job summary. `npx starci app sync --execute` regenerates it; an app then declares its commands under `deploy.k3s.commands`.

## 6.17.74 - 2026-12-14

- Changed (h-cache-trust-app): a red `cache-verify.yml` no longer makes the release check (`starci app check --release`) run every family fresh when the verify proves itself red only because some families' checks failed. Each verify shard now runs `app check --env prod --fresh --gate <family> --verdict <file>` and uploads the file as the artifact `verify-verdict-<n>`, red or green: the sha, the family, whether the check passed, how many committed records it found forged (`HFS_CHECK_CACHE_FORGED`) and whether it left `.starcistacks/cache` different from its commit. On a red newest run the release check reads the run's shard jobs and every verdict (`release/cache-verify-verdict.mts`): when every verdict is clean and each red shard has a verdict saying its check failed, it reuses every other family and recomputes the red ones, plus the families that read their records (`FAMILY_READS`: `sonar` reads `test`), with the new `--fresh-gate <family>` (repeatable; recomputes only the named selected families from scratch while the run still judges every family it selects). The report names them and the L4 record keeps `cache: { use: "partial", because: "verify-partial", families }`. A forged or rewritten record (a replay that disagreed), a verdict that is missing, expired, unreadable, of another schema or another sha, jobs that cannot be read, a red shard no verdict explains, a failed job that is no shard, the verdict job or the image proof, or a red run no shard explains still runs `--fresh`: nothing is reused, as before. A spec fails when a module of `cache/` reads another family's record folder without being named in `FAMILY_READS`.
- App follow-up: `npx starci app sync --execute` regenerates `.github/workflows/cache-verify.yml` (the `--verdict` flag and the upload step); until it does, the app's red verifies have no verdict and the release check runs fresh as before.

## 6.17.73 - 2026-12-14

- Added (h-image-inputs-check): R461 `HFS_IMAGE_INPUT_MISSING` (`starci app check`, `runtime/scripts/hfs/rules/image-inputs.mts`): the COPY set of every tracked Dockerfile covers what its build reads, so a tight COPY list (the one that keeps an image's source key `in-<key>` still) never hides a missing file until the build or the container fails. The COPY set is the one the key reads: `cache/image-inputs.mts` now exports `contextReads` (the context files a COPY, an ADD or a bind mount reads, the .dockerignore applied), which `imageInputs` uses. What the build needs is derived from the repository: the install's manifests (the root package.json and lockfile, the manifest of each workspace dependency of an installed workspace), all the files of each workspace the image builds (its sources copied, a turbo `--filter`, every workspace when turbo runs without one, an import by package name) and of every workspace those depend on, turbo.json, the files the npm scripts (`pre`/`post` included, `-w` honoured), the workspaces' turbo task scripts, `tsc -p` and `node` of its RUN lines read (`cd` followed), each relative or tsconfig `paths` import of a copied source (read with TypeScript's pre-processor), each relative `extends` and `references` of a copied tsconfig, and hfs.json and statics/brand when it builds a workspace (R187; `IMAGE_ROOT_INPUTS`, which the scaffold's `imageFiles` now writes from). A file the .dockerignore leaves out of a folder or an import is one the image declares it never reads; tests are not followed. Each finding names the Dockerfile, the input (a workspace folder with its missing file count), and why the build reads it.
- Changed: `stack-workflows-rules.spec.mts` also renders the scaffolded Dockerfiles of the app (the Next one included) and runs the whole rule set over the whole tracked tree, so a template whose image misses an input is red there too.
- App follow-up: none for a canon app (its scaffolded images pass). An app whose Dockerfiles copy sources only to delete them (a manifests stage that copies `fe` whole) or that lists inputs by hand runs `starci app check` and adds the COPY lines the findings name.

## 6.17.72 - 2026-12-14

- Fixed (h-builder-ssh-per-job): the remote-builder step of `images.yml` shared its credentials between jobs. The self-hosted runners of one machine share a HOME; the step wrote `~/.ssh/starci-builder`, appended a `Host starci-builder` block to `~/.ssh/config` per job (107 by now) and its cleanup ran `rm -f ~/.ssh/starci-builder` and `docker buildx rm starci-remote`, so a sibling job that finished deleted the key a running job's `docker buildx build` still needed: ssh had no identity, closed the connection before authentication, buildx showed `#1 ... context deadline exceeded` and the retry wrapper burnt its three attempts on it. Every piece of state is now the job's own. The key is loaded from the secret into a private `ssh-agent` (`ssh-add -`, never written to disk; `SSH_AUTH_SOCK` and `SSH_AGENT_PID` reach the later steps through `GITHUB_ENV`); the ssh config, the pinned `known_hosts` and an `ssh` wrapper that names that config live in `$RUNNER_TEMP/starci-builder-ssh` (a runner's own directory; the wrapper goes first on PATH through `GITHUB_PATH`, since buildx runs the system `ssh`, which takes its options from no environment variable); the buildx builder is `starci-remote-<runner name>`, selected through `BUILDX_BUILDER` (no `--use`, which rewrote the default of the shared HOME). The cleanup step removes this job's builder, kills this job's agent (`ssh-agent -k`) and removes this job's directory; the fallback does the same. Nothing is written under `~/.ssh` any more and the old shared key file handling is gone, with no shim.
- Added: `stack-remote-builder.spec.mts` holds the rendered workflow to this (no `~/.ssh`, no `IdentityFile`, no `rm -f` of a shared key, cleanup touches only the job's directory) and runs the real rendered setup and cleanup of two jobs interleaved on one HOME with a real `ssh-agent`: after the first job's cleanup the second still holds its key, its config and its builder, and nothing was written under the shared HOME. `stack-workflows-rules.spec.mts` (every rule over every rendered workflow) still passes.
- App follow-up: `starci app sync --execute` re-renders `images.yml`. A runner machine keeps a stale `~/.ssh/starci-builder`, its `Host starci-builder` blocks and an old `starci-remote` builder until removed by hand; nothing reads them now.
## 6.17.70 - 2026-12-13

- Fixed (h-retry-bounded): the retry helper that 6.17.69 generated into `images.yml` looped `while true` with a `sleep`, which `HFS_DEPLOY_SCHEDULER` (deploy-scan) refuses in a deployment source: NIVO's `starci app check --env prod` was red on it after a sync. The helper is now a bounded loop over the literal delays, `for delay in 0 30 60; do ... done`, so three attempts and no endless loop; the messages and the cap are unchanged. The rule is untouched: it still refuses `while true`, `while :`, `while [ 1 ]` and `for ((;;))` with a sleep, and a spec now holds both the bounded `for` (clean) and the endless forms (refused).
- Added: `stack-workflows-rules.spec.mts` renders every managed workflow of representative apps (runner builder with the gha cache, remote builder, own-runner BuildKit, registry cache, k3s) into an app and runs the deployment scan and the whole rule set over them; any finding on a workflow fails (`CI_DECLARATION_DRIFT` aside, which compares with the fixture's own declaration). A template that fails an hfs rule can no longer land.
- App follow-up: `starci app sync --execute` re-renders `images.yml`.

## 6.17.69 - 2026-12-13

- Added (h-images-max-parallel): `ci.imageMaxParallel` in `.starcistacks/application-stacks.yaml` (a positive integer, default 4; the stacks schema refuses `0`, a negative, a fraction, a string): the image matrices of `images.yml` (`image`, `image-sealed`) render `strategy.max-parallel: <n>` beside `fail-fast: false`. NIVO v0.0.29 ran its 13 image jobs at once against the remote BuildKit and three failed at connection setup (`context deadline exceeded`, `error reading server preface`, `failed to list workers`) on an idle machine. `image-verify` and the chart job carry no cap: they open no builder connection through a matrix.
- Added: the image jobs retry only a TRANSIENT failure (owner 2026-12-13), in generated bash with no third-party action: the `npm ci`, the source key, the registry lookups and `imagetools create` calls (reuse, the other names, the release retag, the collect job) and the build. The tail of a failed attempt's output is matched against one constant, `TRANSIENT_FAILURE_PATTERNS` (network: ECONNRESET, ETIMEDOUT, EAI_AGAIN, socket hang up; the builder connection: context deadline exceeded, error reading server preface, failed to list workers, ssh connect failures; the registry: 502, 503, 504, toomanyrequests, 429); a match prints `::warning::` naming the attempt and the pattern, waits 30 s then 60 s and runs again, at most two extra attempts; anything else fails the step at the first attempt. The image job also sets `npm_config_fetch_retries=5` with a 20 s to 120 s back-off.
- Changed: the image build is a bash `docker buildx build` with every input of `docker/build-push-action` as a flag (`--file`, `--build-arg`, `--platform`, `--tag`, `--label`, `--sbom=true`, `--provenance=mode=max`, `--cache-from/--cache-to`, `--push`), because a `uses:` step cannot be looped and its output cannot be read. With `ci.imageCache: gha` the job first runs `crazy-max/ghaction-github-runtime` (pinned) so the bash build reaches the Actions cache; a registry cache needs none. `HFS_RELEASE_TAG_MISMATCH` judges the `--tag` flags of such a build as it judges the tags of the action (a commit name or the key step's `in_tag`, never a release name); R269 already read `docker buildx build --sbom=true --provenance=mode=max`.
- App follow-up: `starci app sync --execute` re-renders `images.yml`. The Dockerfile's own `npm ci` is covered by the retry of the build step, not by the npm environment (the job env reaches the runner's `npm ci`; a Dockerfile that wants npm's retries declares them itself).

## 6.17.68 - 2026-12-13

- Fixed (h-r459-private): R459 `DB_CROSS_SCHEMA_REFERENCE` exempted `private` as a shared schema, so a module calling `private.set_updated_at()` passed the check and a fresh single-database install failed with `permission denied for schema private` (an app's own migration creates `private`, `<db>_owner` owns it, so it belongs to that module). The built-in shared schemas are now the superuser bootstrap's own `SHARED_SCHEMAS` of `db/roles-sql.mts` (`auth`, `storage`, `extensions`, read from it, no copy) plus `pg_catalog` and `information_schema`. A schema a database's own migration creates (`private` included) belongs to that database, so another module's `private.fn()` is a finding; a module migration that creates a shared schema (built-in or `db.sharedSchemas`) is a finding too, since the bootstrap makes those. The failure message no longer says to keep a shared helper in schema private: a helper such as `set_updated_at()` lives in each module's own schema. `db.sharedSchemas` keeps its meaning (a schema the bootstrap makes). The rule text of R459 changed in both `rules.yaml` copies and BE-PERSISTENCE-29 says the same. Templates follow: the table migration calls `{{schema}}.set_updated_at()`, the core baseline of the app skeleton defines `public.set_updated_at()` instead of creating `private`, and the jobs migration calls `public.set_updated_at()`.
- App follow-up: an app whose module migrations call another module's helper (NIVO's licensing and launch call `private.set_updated_at()`) gets R459 findings; give each module its own `<schema>.set_updated_at()` in its baseline. A core baseline that creates `private` for core's own use stays legal.

## 6.17.67 - 2026-12-13

- Fixed (h-drift-bootstrap): `starci app db drift` applied an app's migrations to a bare database, so a chain that names the standard roles (`<db>_app`, `<db>_readonly`, `<db>_owner`) failed with `role "core_app" does not exist` on a database that had never been bootstrapped (green only on a warm one). The scratch database (the app's db image, or the empty database `--db-url-env` names, reached as a superuser) now gets the superuser step of `starci app db bootstrap` first, the same `bootstrapScript` with no copy: the four roles of every declared database, its schema and grants, the declared extensions, the shared objects of `db/bootstrap.sql` and the cdc role; each migration then runs in one transaction as its database's owner (`asOwner`, as `db migrate`), the cdc grants after the last file of a database. A bootstrap that cannot run is `DB_DRIFT_BOOTSTRAP_FAILED`. The drift fixture's `db/bootstrap.sql` is the standard one. No other verb applies an app's migrations to a scratch database (the squash replays the source's own roles).
- App follow-up: none; an app on `db drift` in CI needs a superuser `--db-url-env` (the scratch container already is one).

## 6.17.66 - 2026-12-13

- Changed (h-images-pin): the pins `images.minio`, `images.postgresql` and `images.mc` are the images the harness built itself (`images.yml`, public, anonymous pull checked): `ghcr.io/starci183/minio:RELEASE.2025-10-15T17-29-55Z-starci.2@sha256:0b365441aab4784a0bbfe3190a6be62d7cc1bb4a2d641979d06990740cf772ff` (run 49086159074), `ghcr.io/starci183/postgresql:17.11-starci.2@sha256:237841989904e76ef9bf6929696d7a08563646ba28ec4948d544ac148e086f1e` (run 49086161298) and `ghcr.io/starci183/mc:RELEASE.2025-08-13T08-35-41Z-starci.2@sha256:b5973039c37158ff8157fae942f4a5854ca34558c3eed91bac9ca3b66a8d14bd` (run 49074878806), replacing the starci.1 builds of the old repositories starci183/minio, starci183/postgresql and starci183/mc. Same upstream bits and recipes. `images/sources.json` records the harness repository, commit and run for each; hfs `DB_BASE_IMAGE`, `MC_IMAGE` and `STORAGE_IMAGE` render them. The minio chart (0.2.2) and the postgresql chart (0.1.1) default to them and list starci-harness in `sources`.
- App follow-up: `starci app sync --execute` re-renders the managed db and storage images and the dev compose storage service with the new digests.

## 6.17.65 - 2026-12-13

- Removed (h-drop-outbox): the package `@starci/outbox` (`packages/outbox`) is deleted from the harness, with its pin, its README rows and its check records; no app uses it (NIVO keeps its own in-app outbox table relayed to BullMQ). npm marks it deprecated, never unpublished. The rule law of R432 and its failure code text, and the contexts `jobs.md`, `infra.md` and `resilience.md`, no longer send an app to the package: the job outbox is the app's own table and its `platform/jobs`.
- App follow-up: none (no hfs template imported the package).

## 6.17.64 - 2026-12-13

- Changed (h-qdrant-pin): the pin `images.qdrant` is the StarCi image `ghcr.io/starci183/qdrant:v1.20.3-starci.2@sha256:eb88d3d8f008b0a5bcbfcfc266f173ea75811af582b4ac3771206fba465adaee` (built by images.yml run 49076996296, public, anonymous pull checked) instead of the upstream `qdrant/qdrant:v1.20.3-unprivileged`; same upstream bits, still uid 1000. `images/sources.json` records `published`. The qdrant chart (0.1.1) defaults to it (values, schema, Chart.yaml images annotation, README, helm unit test); its fsGroup 1000 and runAsUser 1000 are unchanged.
- App follow-up: none (hfs renders no qdrant image; an app that declares Qdrant installs the qdrant chart).

## 6.17.63 - 2026-12-13

- Added (h-image-qdrant): `images/qdrant/`, the Qdrant service image built from the harness like postgresql, minio and mc: `FROM` the official `qdrant/qdrant` `-unprivileged` image pinned by digest, uid and gid 1000, StarCi OCI labels; it is in `images.yml` and `images/sources.json`. A recipe not yet pushed has no `published` entry (service-images.spec skips it); no pin changes yet.
- App follow-up: none.

## 6.17.62 - 2026-12-13

- Fixed (h-cache-first-run): the first `starci app check` in a fresh worktree was red on FE_WIRE_GENERATED (R52) for a tree whose code was right. The generated GraphQL wire types and their `.schema-sha256` stamp are gitignored, and the hfs family runs before `types` (which runs the codegen) in the step graph. The structure step now runs the app's declared `codegen` first whenever the generated output is absent or its inputs changed (the stamp of `runCodegen`, shared with `types`, which then skips it), and the rule still judges the real disk afterwards. A failed generation is left to `types` (TYPES_CODEGEN_FAILED).
- Changed (check cache): a flush prunes what no family reads again. The record files of a folder no family writes any more are removed, and in the folders of the path-keyed families the run did not rewrite (hfs, secrets, format) the records of paths the tree no longer holds are dropped (cache/prune.mts). A folder the run replaced is untouched: it is exactly what the run judged.
- Added (h-artifact-key-images): `artifactKey({ kind, name, files, parts })` (`cache/artifact-key.mts`), the one content key of a built artifact over git blob ids (Windows and Linux agree), and the verb `starci app artifact key --kind image|chart --name <name> --file <Dockerfile>|--path <chart folder> [--build-args-file <file>] [--part name=value]... [--json]`, which prints it. An image's inputs are derived from its Dockerfile (`cache/image-inputs.mts`): the COPY/ADD/`RUN --mount=type=bind` sources with `.dockerignore` respected, the lockfiles, the base image digests (an unpinned base is refused `ARTIFACT_KEY_BASE_UNPINNED`, an ADD of a URL `ARTIFACT_KEY_REMOTE_ADD`). The CLI forwards the verb (`starci app artifact`, cli follows).
- Changed: the managed `images.yml` keys every image by that source. A run that pushes looks up `<repo>:in-<key>`: a hit tags `sha-<sha>` onto the digest already built and builds nothing, a miss builds and pushes `sha-<sha>` and `in-<key>` with the label `org.starci.source-key`. A release tag run therefore only retags what the candidate run built. Published names of one Dockerfile with the same build values build once and are tagged under every name (`aliases`). `images.yml` takes a `force_rebuild` input and `ci.yml` a `force_rebuild` dispatch input (on a `release/candidate-*` ref it rebuilds and pushes every image, running no check). Every image job now installs the app (`npm ci`) to run the verb; a key that cannot be derived is a notice and a build.
- Changed: `cache-verify.yml` gets the job `image-verify` (an app that builds images): one deployed image at random is built again with no cache and compared with the build the registry holds for its key (file paths and layer count); it is not part of the cache verdict. `HFS_RELEASE_TAG_MISMATCH` admits the key step's `in-<key>` tags and a retag of commit and source names without a release guard (a release name still needs it); `HFS_SBOM_MISSING` counts a build left out only by `steps.reuse.outputs.hit != 'true'`.
- Unchanged on purpose: the chart job (the chart version stays the release version; a chart key exists but a skip saves seconds inside a job dominated by the runner start).

## 6.17.61 - 2026-12-13

- Changed (h-images-in-harness): every StarCi service image is built from the harness repository, `images/<name>/` by `.github/workflows/images.yml`, instead of a repository per image; `images/sources.json` records `repository`, `recipe` and `workflow` of the harness and `published.built` (the repository, commit and run that pushed the pinned reference). `service-images.spec.mts` holds that shape. No pin and no hfs constant changed.
- Added (h-db-bootstrap-2): `databases.<name>.extensions` in hfs.json (a unique list such as `["vector", "pgmq"]`): the extensions that need a superuser. The superuser bootstrap (`starci app db bootstrap`, `stack up`, swarm deploy) creates each with `create extension if not exists ... schema extensions` (union over the databases of one PostgreSQL database; schema `extensions` is created, owned by the shared role and usable by PUBLIC) before any migration runs. `db migrate` and `adopt` refuse a fresh database whose declared extensions are missing (DB_SHARED_BOOTSTRAP_MISSING, naming the step); app-check DB_EXTENSION_ALLOWED now also flags a migration that creates a non-trusted extension (anything outside the PostgreSQL 13 trusted list) the app does not declare, so a baseline never fails with "permission denied to create extension".
- Changed: `<db>_owner` is BYPASSRLS by default (still NOLOGIN, never a login: only SECURITY DEFINER functions and migrations under SET ROLE use it). Under FORCE ROW LEVEL SECURITY a definer function owned by a NOBYPASSRLS owner saw no rows. `<db>_app`, `<db>_migrator` and `<db>_readonly` stay NOBYPASSRLS.
- Added: an optional fifth role kind `<db>_cdc` (LOGIN, REPLICATION, NOINHERIT, no other attribute), created only when the database declares `databases.<name>.cdc: { "tables": ["items", "<schema>.events"] }`. It gets CONNECT, USAGE on the schema and SELECT on exactly the declared tables (never a default privilege): the bootstrap grants the ones that exist, and `db migrate` grants again as the owner after it applied a migration. `databases.<name>.roles.cdc` overrides its name; the collision and role-literal rules know it. `starci app db bootstrap` plans and runs it, with its password from `<NAME>_DB_CDC_PASSWORD` when set; `stack up` sets a derived dev password and hands compose `<NAME>_CDC_USER` and `<NAME>_CDC_PASSWORD`, so a dev Debezium connects as the cdc role, never as postgres.

## 6.17.60 - 2026-12-13

- Fixed (h-db-shared-bootstrap): two declared databases in ONE PostgreSQL database (shop and billing, each its own schema and `<db>_*` roles) could not be installed fresh: `starci app db migrate` ran `db/bootstrap.sql` (the Supabase stub: schemas auth, storage, extensions, `auth.users`, grants) under `SET LOCAL ROLE <db>_owner` whenever the database's own ledger was empty, so the first database owned `auth.users` and the second failed on `alter table auth.users` and the grants. Those objects belong to the whole PostgreSQL database, so they are now the SUPERUSER bootstrap's, run once per physical database (db/roles-sql.mts `sharedBootstrapSql`): it ensures the role `starci_shared`, runs the file, hands every object of auth, storage and extensions to it and makes each declared owner a member (so each database's migrations still act as owner of them). `db migrate` and `db adopt` no longer run the file; when the shared objects are missing they refuse with DB_SHARED_BOOTSTRAP_MISSING and name the step to run.
- Added: `starci app db bootstrap --db-url-env <SUPERUSER_URL_ENV> [--database <a,b>]... [--execute] [--json]`: the superuser step a helm chart's bootstrap Job calls with the migrate image instead of hand-written role SQL. It runs, idempotently, the roles bootstrap of the SELECTED databases and the shared objects; a dry run (the default) touches nothing; --execute needs STARCI_DB_ARMED=1 unless the server is on the loopback. Databases may live on different servers: `--database` takes a comma list or repeats, nothing is created for a database that is not selected, a selected database whose `<NAME>_DB_URL` does not name the server and database the superuser URL reaches is DB_BOOTSTRAP_SERVER, and without a selection the verb proceeds only when every declared database provably shares that server (else DB_BOOTSTRAP_SELECTION). The migrator password is taken from the database's own URL (when it logs in as the migrator), the app and readonly passwords from `<NAME>_DB_APP_PASSWORD` and `<NAME>_DB_READONLY_PASSWORD` when set; the SQL goes through a private file, never argv, and no secret is printed.
- Changed (swarm `stack deploy`, `starci app stack up`): after the roles of every database they run the same shared bootstrap as the superuser, once.
- Changed (R-database access rules): `<db>_readonly` is a trusted reader like the app role: a SELECT policy whose roles are the readonly role (alone or with the app role) may accept every row (DB_POLICY_TAUTOLOGY), so FORCE ROW LEVEL SECURITY does not blind it; an INSERT, UPDATE, DELETE or ALL policy for it is judged like any other. The bootstrap emits no read policies (a policy on a new table would need a migration).
- App follow-up: `db/bootstrap.sql` header comment changed (`starci app sync --execute`); a helm chart's superuser bootstrap Job calls `starci app db bootstrap` (BE-PERSISTENCE-28).

## 6.17.59 - 2026-12-13

- Added (h-db-four-roles): every app database has four standard roles, derived from its hfs.json name by a pattern (`{db}_{kind}`, so `shop_owner`, `shop_migrator`, `shop_app`, `shop_readonly`; dashes of the name become underscores; an app may set `db.rolePattern`). `<db>_owner` is NOLOGIN and owns the schemas and objects; `<db>_migrator` logs in as a member of the owner and runs every migration under `SET LOCAL ROLE <db>_owner`; `<db>_app` has DML only; `<db>_readonly` has SELECT only. Roles belong to the database, not the server. `databases.<name>.roles` (any of `owner`, `migrator`, `app`, `readonly`) overrides single names for the transition of an app that runs under its own names: every name is still checked (valid, distinct, never `postgres`, `public`, `pg_*` or a platform role, one database each), it is the documented migration path and never a silent fallback. `db.appRole` is removed: hfs.json refuses it and names `databases.<name>.roles.app`.
- Added: a roles bootstrap (db/roles-sql.mts), run as the superuser, idempotent. It creates the roles (no SUPERUSER, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS; a new login role gets a server-generated password), gives the database's schema and the objects already in it to the owner, `REVOKE CREATE ON SCHEMA public FROM PUBLIC`, grants CONNECT, schema USAGE, readonly SELECT and sequence use, and creates the platform roles of the harness (runtime/scripts/hfs/platform-roles.mts, the roles `db/bootstrap.sql` grants to) and the declared scope roles. The sealed `database.appPassword` is set from custody in memory and never printed.
- Changed (swarm, `stack deploy`, the urgent floor, the first start): the bootstrap runs first as the container's own superuser, and every migration connects as `<db>_migrator` over the container's loopback (`withLogin`), never as `POSTGRES_USER`, which keeps the backup. New refusal STACK_DEPLOY_DB_ROLES_FAILED.
- Changed (`starci app db migrate`, any target, helm migrate Jobs included): a migration that connects as any role but the database's migrator is refused with DB_MIGRATE_ROLE; `adopt` writes under the owner as well.
- Changed (`starci app stack up`): the stack's superuser only bootstraps; no login is a superuser. Each declared database migrates and adopts as its own migrator, the app connects as `<db>_app`, dev passwords derive per role from the environment's database password (HMAC, no extra custody key), and `DATABASE_OWNER_URL_FILE` is the superuser connection (backup and restore). The earlier superuser login of the environment hands its objects to the first database's owner and is retired. The local `database` block no longer takes `appRole`; `appPassword` stays optional. After this release an existing dev stack runs `stack up` once before `stack db-upgrade`.
- Added: app-check rule DB_ROLE_NAME (R255): a migration that names a role literal (grant or policy `to`, `current_user = '...'`, `owner to`) that is none of its database's configured roles is a finding, and so is `create role` in a migration (roles belong to the bootstrap). Platform roles, declared scope roles, `public` and `pg_*` are not judged.
- Changed: the starter's `core` database uses `core_app` (baseline, account doors, test builders, KEYS.md, READMEs), and `add table`, `add webhook` and `add queue|job` write the database's configured app role. The package SQL of `@starci/auth` still names `app_be` and the starter holds it with that one name replaced; parameterising the package is a follow-up.

## 6.17.58 - 2026-12-13

- Added (h-db-no-cross-schema): two app-check rules that keep every database of hfs.json `databases` splittable into its own service (database per service, owner 2026-12-13). DB_CROSS_SCHEMA_REFERENCE (R459): a migration of database A that names an object in the schema of another declared database B (a foreign key `references b.x`, `from b.x` or `join b.x` in a view or function, a trigger on `b.x`, `insert into b.x`, a qualified function or type) is a finding naming the file, the line and both databases; comments are stripped, the archive is not judged, the schemas `private`, `extensions`, `pg_catalog`, `information_schema` and the new hfs.json `db.sharedSchemas` list are exempt, and `public` counts only when another declared database lives in it. BE_CROSS_DATABASE_SQL (R460, heuristic): a back-end source file of `be/src/modules/<layer>/<database>/` or `be/src/features/<kind>/<database>/` (specs and tests aside) whose SQL strings name a table of another declared database's schema; a module whose folder carries no database name is not judged. New page BE-PERSISTENCE-29 (contexts/code/be/persistence.md): modules talk through APIs or queue events, and with no cross-schema join or foreign key a split is a pg_dump of the schema plus a new URL.
- Added (h-db-rotate-login): `starci app stack rotate-login --env <env>/<stack> --role <login> --secret <name> --keys <KEY1,KEY2> --db-service <statefulset> [--superuser postgres] [--rename] [--skip-restart] [--execute]` rotates a database login's password on a k3s environment with no person and no agent seeing it. One remote script makes the password on the server, sets it with `ALTER ROLE` over the pod's local socket (the statement on stdin, statement logging off), rewrites the login of each named Secret key's URL and patches the Secret; the password is never an argument, a file, an output line or a log line, and the verb prints names only. The Deployments and StatefulSets that read the Secret are then restarted (`--skip-restart` leaves it to the operator). A dry run until `--execute`.
- App follow-up: the generated `k3s-deploy.yml` gains the operation `rotate-login` (inputs `role`, `secret`, `keys`, `db_service`, `rename`; the dispatch-actor guard and the GitHub Environment hold it as they hold a deploy), and the deploy job now runs only for `operation == 'deploy'`. `npx starci app sync --execute` regenerates it.

## 6.17.57 - 2026-12-13

- Added (h-db-schema-roles): app-check rule R458 DB_MIGRATION_PUBLIC_SCHEMA: a migration of a database whose hfs.json `databases` schema is not `public` that creates or alters an object written `public.<name>` (table, index, function, view, sequence, type, domain, trigger, policy) is a finding naming the file, the line and the module schema to write (a grant or revoke on schema public and extension function calls stay legal). On a deployed database the migrate role owns only the module schemas and PostgreSQL 15+ gives no CREATE on public, so nivoos v0.0.27 failed on `permission denied for schema public`. New page BE-PERSISTENCE-28 (contexts/code/be/persistence.md) explains the three roles (superuser, migrate, app), one schema per module database and roles/schemas/grants as a chart hook Job.
- Fixed (h-db-schema-roles): a failed psql of `starci app db migrate`, `adopt` and the other db verbs now reports the `ERROR:` lines with their DETAIL, HINT and LINE lines instead of the first stderr line; NOTICE and WARNING lines are dropped. The deploy of nivoos v0.0.27 showed only `NOTICE: schema "starci_migrations" already exists, skipping`.

## 6.17.56 - 2026-12-13

- Added (h-k3s-deploy-diagnostics): a failed `helm upgrade --atomic` of `starci app stack deploy` (k3s) now prints, read-only, the last 40 log lines of every failed Job of the namespace (a failed pre-upgrade hook such as the migrate Job survives the rollback) and the newest warning events, credentials inside URLs masked. nivoos v0.0.26 failed on `job nivo-control-migrate failed: BackoffLimitExceeded` with no way to read why.

## 6.17.55 - 2026-12-13

- Added (h-features-kinds): three app-check rules over `be/src/features/`. BE_KIND_UNKNOWN (R455): a folder of `features/` that is not a trigger kind of the slot manifest is a finding naming the folder and the kinds (it was skipped without a word, so `features/license/` shipped). BE_KIND_TRANSPORT (R456): a `transport/<protocol>/` folder holds only a protocol its kind accepts, read from the transport slots (api graphql, http, message; realtime sse, websocket, graphql; webhooks http; jobs queue; reactors and saga message). BE_SSE_DOOR_PLACEMENT (R457): `@Sse(` or a `text/event-stream` content type appears only under `features/realtime/<channel>/transport/sse/`, so an SSE controller in `features/api/<feature>/transport/http/` is refused.

## 6.17.54 - 2026-12-12

- Fixed (h-images-remote-cache): `ci.imageBuilder: remote` caches image layers in the registry (`<repo>:buildcache`). The GitHub Actions cache answered the remote BuildKit with an error page, and every image of nivoos v0.0.23 failed.
- Fixed: the image push expression reads `matrix.job == true`. An image that is neither deployed nor a job read `false || null`, and build-push-action refused the empty push.

## 6.17.53 - 2026-12-12

- Fixed (h-remote-builder-errexit, `ci.imageBuilder: remote`): the remote builder step of the generated `images.yml` switched errexit off with `set +e -uo pipefail`, which the app's own pre-commit check reads as HFS_BYPASS_MARKER, so an app could not commit the workflow sync renders (NIVO). The step keeps `set -euo pipefail`: every command that may fail already ends in `|| runner "<reason>"`, and the fallback removes the half-made builder only when `docker buildx inspect` finds it.
- App follow-up: `npx starci app sync --execute` regenerates `.github/workflows/images.yml`.

## 6.17.52 - 2026-12-12

- Fixed (h-ci-plan-node, app ci workflow template): the `plan` job of the generated `ci.yml` read the package version with `node -p` and the candidate run with `gh api`, but it has no `actions/setup-node` step and the self-hosted runner of the github-runner addon (the ghcr actions-runner image) carries neither node nor gh, so every release tag run failed in `plan` ("node: command not found", "the release tag does not match the package version") and no image was built (NIVO v0.0.22). The job now uses only bash, curl and jq: the version with `jq -r .version package.json`, the candidate run through `curl` on `$GITHUB_API_URL` with the job token.
- App follow-up: `npx starci app sync --execute` regenerates `.github/workflows/ci.yml`.

## 6.17.51 - 2026-12-12

- Fixed (h-queue-scheduler-declared, R268 `HFS_SCHEDULE_UNDECLARED`): a scheduler of the queue pattern is declared by its own source and no longer demands a `jobs.<id>` CLI entry (that shape is for external cron). Recognised: an object with `queue`, `job`, a literal nonempty `id` and a literal positive `everyMs`, typed `QueueSchedulerDefinition` (annotation, `as`, `satisfies`), passed to `addScheduler(...)` or listed in a `schedulers` option. A dynamic key or interval, a bare `{id, everyMs}` outside the pattern, a raw `setInterval` and `@Cron`/`@Interval` stay findings, and the external-cron path is unchanged.
- App follow-up: none; NIVO's door-event-scan, provider-poll, provider-health-usage and delivery-sweep findings disappear.

## 6.17.50 - 2026-12-11

- Fixed (h-unused-symbol-memo, R280 `HFS_UNUSED_SYMBOL`): the unused-symbol value flow no longer blows up on deep generic helper layers. `valuesOf` (unused-symbol-flow.mts) and `staticStrings` (unused-symbol-values.mts) walked every path of the call graph: a parameter resolves to every call-site argument and a call to every returned expression, and the cycle check was path-local, so a node reached by many paths was resolved once per path (exponential in the depth; NIVO's `starci app check` sat at "hfs structure start" for over 25 minutes). Both are now memoized per node within the analysis state. The open path keeps Tarjan's lowlink (unused-symbol-path.mts, shared with `ownerProperty`'s owner literals): a frame is kept when no cycle check inside it hit the frame itself or an ancestor, since only such a hit makes its leaves depend on the path, so a kept result is the same under every path and the verdicts match the walk of every path. A cycle wholly inside a frame's walk (NIVO's self-recursive `excerptOf` over a `jsonOf` shared by the whole backend) no longer stops the frames around it from being kept. `staticStrings` choices cut by its depth limit are kept per remaining depth. Leaves and string choices are deduplicated. On NIVO the analysis takes 25 s for be and 15 s for fe.
- Added (same lane): caps on one resolution, a backstop for pathological code (depth 256, 4096 leaves per node, 200000 steps per top-level call). Past a cap the node is an unknown leaf, which can only hide a catalog read, so the side's catalog-key verdicts are withheld (never reported as unused) and an `HFS_UNUSED_SYMBOL` warning (kind `value flow cap`) names the cap and the expression where it cut the walk; enum, queue and error-code verdicts do not use the value flow and stay.
- Added (same lane): the structure step of `starci app check` prints its running line while its synchronous rules work (`withRulePulse`/`rulePulse` in rule-memo.mts, pulsed per rule, per unit, per analysed source, every 1024 flow steps and between the phases and machine checks of the architecture machine; the step's 10-second throttle applies), so a slow run is visibly alive.
- App follow-up: none.

## 6.17.49 - 2026-12-11

- Changed, breaking (h-stacks-env-stack, PROJECT-STACKS-1, owner 2026-12-11 "dev/{stackA,stackB}", "allow bản mới nhất là array thôi nhé"): `.starcistacks/` has two axes. An environment is one of `dev`, `staging`, `prod`; a stack is what runs (lower kebab, e.g. `app`, `control`, `self-hosted`); a unit is `<env>/<stack>`, which is both the key under `environments:` and the folder `.starcistacks/<env>/<stack>/`. The declaration gains a required top-level `stacks: {<stack>: {summary}}`; a unit whose stack it does not declare is refused. A stack may run in some environments only, and promotion runs only where a stack has staging and prod units. A stack folder holding only `.gitkeep` is a placeholder and needs no declaration.
- Changed, strict, no legacy: the one-level layout is refused with no fallback reader and no warning-only mode. `infra/`, `runtime/`, `secrets/`, `seeds/`, `README.md` or `environment.json` directly under `<env>/`, a top folder that is neither an environment nor a reserved level (`production/`, `control/`), and a one-level key under `environments:` are HFS_STACKS_SHAPE findings naming `starci app stacks migrate`; the unit verbs (`stack`, `secret`, `db`, `data`, `ci`) refuse such an app with STACKS_LEGACY_LAYOUT before reading it. `--env` takes a unit id, or a bare environment when it holds exactly one stack (STACKS_UNIT_AMBIGUOUS otherwise).
- Added: `starci app stacks migrate [--map <old>=<env>/<stack>]... [--stack <name>] [--placeholder <stack>]... [--execute]`. `dev`, `staging`, `production`/`prod` map to `<env>/<--stack, default app>`; any other old name needs `--map` (STACKS_MIGRATE_MAP_MISSING); two old names on one unit are refused (STACKS_MIGRATE_COLLISION). It moves with git mv, rewrites the declaration (keys, a `stacks:` block, `environment:` references), `.sops.yaml` path rules, `.gitignore` custody rules and every tracked `.starcistacks/<old>` reference, sets `environment.json`, writes `.gitkeep` placeholders, and keeps every sealed member byte-identical without decrypting it (sha256 checked after the move, STACKS_MIGRATE_SEALED_CHANGED). It lists by name only the secrets and variables each renamed GitHub Environment must be given again. Dry until --execute.
- Changed (CI): the GitHub Environment of a unit is `<env>-<stack>` (`prod-control`, `dev-self-hosted`), parsed back by its fixed environment prefix. `stack-deploy.yml` and `k3s-deploy.yml` take `environment` and `stack` inputs (dispatch choices from the declared units), bind `format('{0}-{1}', inputs.environment, inputs.stack)`, and refuse an undeclared unit; ci.yml deploy jobs are `deploy-<env>-<stack>`; the sealed image job binds the release unit's slug; per-unit pause variables are `STARCI_DEPLOY_PAUSED_<ENV>_<STACK>`. The k3s dispatch gate (workflow_dispatch only, named actors, `v*` tag) is kept per unit.
- App follow-up: after upgrading, run `npx starci app stacks migrate` (with `--map` for any environment that is not dev, staging or production), read the plan, run it again with `--execute`, rewrite the placeholder stack summaries, run `npx starci app sync --execute`, create each GitHub Environment `<env>-<stack>` the plan lists and set the named secrets and variables on it, then delete the old Environments and the stale decrypted copies under LOCALAPPDATA.
## 6.17.48 - 2026-12-11

- Added (h-db-restore-size, R250 `HFS_DEPLOY_NO_LOGIC`, contexts/project/edition.md "An installer backs up, measures and restores through the migrate image"): the database verbs an installer needs without psql in its script, runnable from the `migrate` job image (`npx --no-install starci app db ...`).
  `db size [--database <name>] [--db-url-env <NAME>] [--json]` prints the bytes of every declared database (one row per physical database). `db dump --passphrase-env <NAME> --out <dir>` writes `<project>-<stamp>.starcidb`, scrypt + AES-256-GCM in authenticated chunks with the passphrase read from that environment variable (at least 12 characters; never an argument, never printed, never passed to a child process); without the flag the age dump is unchanged. `db restore <file> --passphrase-env <NAME> [--replace] [--execute]` decrypts and verifies the dump, refuses a target that is not empty (`DB_RESTORE_NOT_EMPTY`) or not the database the dump came from (`DB_RESTORE_WRONG_TARGET`) unless `--replace`, restores each physical database in one `psql -1` transaction (a replace drops the schemas, publications and event triggers inside it) and checks every table's row count afterwards (`DB_RESTORE_VERIFY`). Dry run without `--execute`; a deployed database needs `STARCI_DB_ARMED=1`. Every run ends with a `starci-db-result {json}` line on stdout (refusals too; `--json` prints one JSON answer), exit 0 done, 1 failed, 2 refused, 3 not armed.
- App follow-up: an installer replaces its `psql -Atc 'select pg_database_size(...)'` and its pg_dumpall/psql rollback with the three verbs above, run through `kubectl exec` into a pod of the migrate image (NIVO `deploy/k3s/nivo-install.sh`).
## 6.17.47 - 2026-12-11

- Fixed (h-hfs-dist-deps-db-schema, from NIVO's full-level findings, R453): the distribution check builds a chart's dependencies before judging it. A chart whose Chart.yaml declares dependencies (NIVO's `charts/nivo-os`, an umbrella over OCI and https charts with a tracked Chart.lock and the fetched `charts/*.tgz` untracked) was linted and rendered with an empty `charts/` and failed `HFS_DIST_CHECK_FAILED` ("missing in charts/ directory"). It is now judged in a temporary copy of the tracked `charts/` tree (a `file://` sibling resolves; the working tree is never written) after `helm dependency build` filled it from the tracked Chart.lock; a failed fetch is the new `HFS_DIST_DEPS_FAILED`, told apart as offline (a warning on a dev machine, an error in CI, like a missing tool) or a broken lock (out of sync, an unserved version: always an error), and the chart is then not linted. Nothing is cached, as before.
- Fixed (same lane, R259/R454): `DB_MIGRATION_DESTRUCTIVE` compares schema-qualified names. A drop of `licensing.deployments` was blocked by an entity of `launch.deployments`. A migration's unqualified name lives in the declared schema of its database folder (`db/migrations/<name>/`, hfs.json `databases`); an entity's table in the schema its decorator names (`schema` option or `schema.table`; else the one database of a single-database app; else any schema); a SQL source's in the declared schema qualifying it (unqualified matches any schema). A `-- replaces:` chain holds only inside one database and one schema.
- App follow-up: none; NIVO's two HFS_DIST_CHECK_FAILED and its DB_MIGRATION_DESTRUCTIVE on the licensing drop clear with this version. The drift of `charts/nivo-os` now runs on the full render (subcharts included) and reports what it was hidden behind.

## 6.17.46 - 2026-12-11

- Fixed (h-merge-staged-check, from the NIVO dev-green-2 incident): the staged guard of `starci app check --staged` (the pre-commit hook) judges a MERGE commit (MERGE_HEAD set) against the merged-in parent instead of against HEAD. A file whose staged content equals the parent's is not judged, and in a file that differs from it a plaintext secret (HFS_PLAINTEXT_SECRET) or bypass marker (HFS_BYPASS_MARKER) the parent's own version already carries (same code and text, any line) is not the merge's finding: it is on the merged-in branch, where that branch's gates own it. Before, a lane merging `dev` was refused for findings it did not write and re-applied its diff on a fresh dev. A conflict resolution that adds a secret or a marker, a second marker in a file the parent already marks, and a normal commit are judged as before. The new-logic-file-without-spec guard reads the files the merge adds to the parent too.
- App follow-up: none; the pre-commit hook calls `starci app check --staged` from the installed package.
## 6.17.45 - 2026-12-11

- Changed (train 2026-12-11 b): the canon pins name `@starci/stylelint-canon` 2.9.14, which adds `starci/radius-role` (an app tunes its corners only through `--radius`; a px, rem, em or % `border-radius`, another radius custom property and a corner token `@starci/grammar` 0.64.69 deleted are refused).
- App follow-up: `npx starci app sync --execute` renders the 2.9.14 pin; a stylesheet the new rule refuses drops its own corner and lets the Grammar part draw its role (`@starci/grammar` 0.64.69 notes).

## 6.17.44 - 2026-12-11

- Added (h-k3s-ci-deploy, R294, R251, owner 2026-12-11 "ci cd phải tuân thủ chứ?"): a k3s environment may declare `deploy.auto: true` and CI deploys it from a release tag `v*`, behind the required reviewers of its GitHub Environment. R294 admits it only with `approval: reviewers` and `deploy.remote` (STACKS_DEPLOY_CONFIG_INVALID otherwise). ci.yml gets a `deploy-<env>` job after the verdict and the images job that calls the new managed reusable `.github/workflows/k3s-deploy.yml` (slot `app.ci-k3s-deploy`, `managedWhen: [k3s-ci]`; sync retires it when no k3s environment declares auto): its jobs bind the Environment, open the sealed `vps-ci` transport with `SOPS_AGE_KEY`, and run `stack connect`, `stack deploy --tag <tag> --rollback-on-fail --execute` and `stack disconnect`; a dispatch deploys or rolls back by hand. ci-standard and R251 accept a `deploy-` job that calls k3s-deploy.yml.
- Added: `starci app stack deploy --env <k3s env>` takes `--tag v<version>` (every image `<repository>:<tag>`, the chart's `image.tag` the tag; `STACK_RELEASE_TAG_INVALID` for another shape, `--tag` with `--sha` refused) and `--rollback-on-fail` (a check that fails after `helm upgrade` runs `helm rollback` to the revision before it; a first install is left for the owner to read). Both are refused on a Swarm environment.
- Added (BE-PERSISTENCE-27): `starci app db adopt` takes a third road, declared history: `database.databases.<name>.adopt.appliedThrough: <ts14>` names the last migration applied by hand to a database without a ledger, and adopt records every active migration through it in one transaction, running none, guarded by the tables the chain leaves (`DB_ADOPT_HISTORY_MISMATCH`, `DB_ADOPT_THROUGH_UNKNOWN`). It needs no scratch container, so a chart's migration Job can run it.
- Changed (h-k3s-ci-auto, R294, owner 2026-12-11 "ok tạm thời trò bấm thay thầy đi"): GitHub Free refuses required reviewers on a private repository, so `deploy.auto` on a k3s environment no longer requires `approval: reviewers`: R294 admits it with `deploy.remote` and custody `environment` (a `ci-key` custody binds no GitHub Environment and is refused on deploy.auto). The Environment's `v*` tag rule holds every run; `approval: reviewers` still adds its reviewers, and the release summary of ci.yml names them only then.
- Added (h-k3s-ci-auto, R294, owner 2026-12-11 "Chỉ bạn được bấm"): `deploy.dispatch: {actors: [<login>...]}` on a k3s environment. Only a manual run of `k3s-deploy.yml` deploys it (no `deploy-<env>` job in ci.yml: a tag push builds and pushes the images and charts and deploys nothing); the run is dispatched on the release tag with the new input `tag` (`gh workflow run k3s-deploy.yml --ref v<version> -f environment=<env> -f operation=deploy -f tag=v<version>`), and the first step of every job refuses another event, a `github.actor` or `github.triggering_actor` outside `actors`, or a tag other than the run's ref, before any secret is read. R294 refuses an empty or malformed list, `deploy.auto` beside it, custody `ci-key` and a missing `deploy.remote`; a Swarm environment refuses the field.
- Fixed (h-buildkit-guard): the buildkit-host steps remove a stale builder entry with `if docker buildx inspect ...; then docker buildx rm ...; fi`, never `|| true` (the app's commit gate refused the render with HFS_BYPASS_MARKER).
- Fixed (h-k3s-ci-auto): the chart job of images.yml runs `helm dependency build` before `helm package` when the chart has a `Chart.lock` (an umbrella chart whose `charts/*.tgz` are not committed).
- Added (h-k3s-ci-auto): `ci.imageBuilder: buildkit-host`. On the app's own runner (`ci.runner` self-hosted or variable) each images job builds through the BuildKit daemon the runner names in `BUILDKIT_HOST` (`docker buildx create --driver remote`), with no fallback (a runner without it fails the job by name) and the builder entry removed afterwards; on the hosted image the runner's builder stays.
- App follow-up: an app that wants CI to deploy a k3s environment declares `deploy.auto: true` and `deploy.remote` on it (`approval: reviewers` where the plan allows required reviewers), seals `vps-ci` for that environment, sets the `v*` deployment-ref rule (and the reviewers) on the GitHub Environment and its `SOPS_AGE_KEY`, then runs `npx starci app sync --execute`; an app on its own runner with BuildKit declares `ci.imageBuilder: buildkit-host`.

## 6.17.43 - 2026-12-11

- Fixed (h-prepush-nonff): the managed `.husky/pre-push` exits 0 without running a check when git hands it no refs. Git sends the hook no refs for a push it rejects itself (non-fast-forward), and the hook's level loop used to end at `seen=none` and fall through to the full level, which ran the whole repository's full-level debt and ended "push red" without ever naming the rejection; git now reports its own rejection. An empty input never selects a level. New failure code `LANE_PUSH_NOT_FAST_FORWARD` (the CLI's refusal of a lane push whose remote branch is no ancestor).
- App follow-up: `npx starci app sync --execute` re-renders `.husky/pre-push`.

## 6.17.42 - 2026-12-11

- Changed: the bundled canon pins follow the patch bumps of eslint-canon-be 3.28.9, jest-preset 2.12.4, nest-kit 0.2.4 and object-storage 0.3.3.
- Changed (h-base-images-charts): the managed `.starcistacks/images/db/Dockerfile` is one `FROM ghcr.io/starci183/postgresql:17.11-starci.1@sha256:...`, the StarCi PostgreSQL: the same Docker Official postgres 17.11 server with pgvector 0.8.7 and pgmq 1.13.1 built in from their pinned upstream source (sha256 verified). The app's db build no longer runs apt or downloads anything, so PGDG dropping a package build can no longer break `db drift`, `db baseline --squash` or `stack up`. `PGVECTOR_PACKAGE` and `PGMQ` are removed; `DB_BASE_IMAGE` is the new reference and `DB_BASE_MAJOR` its major. The db verbs' `docker run --rm` psql and pg_dump use it too.
- Changed: the managed `.starcistacks/images/storage/Dockerfile` copies `mc` from `ghcr.io/starci183/mc:RELEASE.2025-08-13T08-35-41Z-starci.1@sha256:...` (`MC_IMAGE`, the same mc release built once from source) instead of compiling it in every app build; `MC` is removed.
- Changed: `REDIS_IMAGE` names its version, `redis:7.4.11@sha256:c6eabf…`, the same digest as before (contexts/stack/pins.yaml `redis`).
- App follow-up: `npx starci app sync --execute` re-renders `.starcistacks/images/db/Dockerfile` and `.starcistacks/images/storage/Dockerfile`; the data directory needs nothing (same server build and locales). An app whose stack or compose names `redis:7@sha256:c6eabf…` runs the same image and needs no change.
- Changed (breaking, h-no-lite-2, owner 2026-12-11, R212): there is no lite edition, so nothing in the structure carries the word. Failure codes renamed with no alias: `LITE_DB_MIGRATION` -> `DB_MIGRATION_PATH` (R332), `BE_LITE_PROOF_LANE_MISSING` -> `BE_PROOF_LANE_MISSING` (R155), `HFS_LITE_SECRET_CUSTODY` -> `HFS_SECRET_CUSTODY` (R220), `HFS_STARCIWORK_LITE_FORBIDDEN` -> `HFS_STARCIWORK_FORBIDDEN` (R212), `BE_EVENT_BUS_LITE_SHAPE` -> `BE_EVENT_BUS_SHAPE` (R336). Their failure-codes.yaml titles and Vietnamese texts say what the rule judges, with no edition word.
- Changed (breaking, R212): the `edition` field of hfs.json is no longer a declaration key (it was ignored with the warning `HFS_EDITION_DEPRECATED`, which is removed): an hfs.json that still names it is refused like any unknown key. `starci app scaffold` takes no edition option; the `edition=` task input of the code and test ops is gone.
- Changed: the pattern YAMLs (event-bus, jobs, projections, queues, reactors, realtime, saga, webhooks, idempotency) lose their "Edition lite" sections, each merged into its pattern; `starci app add queue` keeps the one queue plan (the sealed BullMQ outbox, the former lite one) and drops the unused full one (`planFullQueue`, the `queue-full` and `webhook-full` registrations). The Sonar-parity and scaffold-env fixtures, the slot docs and the rule `examples/lite-app` paths say `app`.
- Changed (managed templates, text only): comments and the skeleton README, brand index authority, application-stacks k8s reason, `starciwork.gitignore`, db bootstrap and db image headers no longer say "lite". `@starci/jest-preset`'s no-world integration, e2e and contract lanes now apply to every app without `world/global-setup.ts` (they were gated on the removed `edition: lite`).
- App follow-up: an app whose hfs.json names `edition` removes it (hakuen-lite does; starci-next, miamia and nivoos-lite do not); an app that names a renamed code (an exception list, a spec `proves:` line, a cutover record) renames it; every app runs `npx starci app sync --execute` for the template text.

## 6.17.41 - 2026-12-11

- Changed: the bundled canon pin of `@starci/auth` is 0.8.1 (README only).
- Added (h-k3s-release, R294 `STACKS_IMAGE_CHART_INVALID`): a release tag publishes the app's Helm charts. The top-level `images.charts` of application-stacks.yaml lists `{path: charts/<name>, repository: oci://<host>/<namespace>/...}`; images.yml gets a `chart` job after the images that packages each chart at the tag version (`helm package --version <v> --app-version <v>`, Chart.yaml's own version is not read), logs in with `images.registry.pushSecret` and runs `helm push` (azure/setup-helm pinned, helm v4.3.3, checksum required). R294 refuses a path without Chart.yaml, a duplicate, an unknown field, and a repository off the registry's host or namespace.
- Added (R294): one app may publish several images. A `deploy.images` entry takes `image: <name>` (default its app): images.yml builds the app's Dockerfile once per published name with that entry's build values, and the repository is `<host>/<namespace>/<name>`. R294 refuses an `image` equal to its own app or another image's app, and two services publishing one name with different build values.
- Changed (breaking): `starci app stack build-args` takes `--image <name>` (the published name) instead of `--app`, and works for a k3s environment; the generated build step passes `--image "$IMAGE_NAME"`. An unknown name is `STACK_IMAGE_UNKNOWN`.
- Changed (breaking, R294): a k3s environment's `deploy.remote` is optional; without it `stack deploy|verify|status|rollback` refuse (`STACK_K3S_NO_REMOTE`) and `render`/`build-args` work. `deploy.auto: true` on a k3s environment is refused: CI deploys Swarm environments only.
- Changed: `.github/workflows/stack-deploy.yml` is rendered only while some environment runs docker-swarm (slot `app.ci-stack-deploy`, `managedWhen: [swarm]`); without one `starci app sync --execute` retires it, so its secrets (SOPS_AGE_KEY, SEED_STANDARD_TOKEN) are no longer read. ci.yml's header and verdict say what a release tag does as rendered (images tagged, charts published, deploys only for Swarm `deploy.auto` environments), and ci.yml hands its secrets to images.yml (`secrets: inherit`) whenever a push login is declared, so the registry login reaches the reusable workflow.
- Fixed: CI custody (R296-R298) reads the `images.registry.pushSecret` names as declared CI secrets (no `CI_DECLARATION_DRIFT`), and the secret scan no longer reads a SCREAMING_SNAKE key name assigned in `.starcistacks/application-stacks.yaml` as a plaintext secret. R453 drift reads the KEYS.md of every declared environment instead of production's only, and counts the published names of `deploy.images` and `images.jobs` as declared images. The managed .gitignore admits `.starcistacks/*/infra/k3s/**` (was `k8s`).
- App follow-up: an app that calls `stack build-args --app` by hand switches to `--image`; every app runs `npx starci app sync --execute` (a k3s-only app loses stack-deploy.yml). NIVO: drop `deploy.remote` from `control`, add `images.charts` for nivo-os, declare `admin` (saas) and `admin-control` (`image: admin-control`) images.

## 6.17.40 - 2026-12-11

- Changed (breaking, h-no-lite, owner 2026-12-11, R276): the failure code `STACKS_LITE_SELFHOSTED_DB` is renamed `STACKS_BACKING_UNDECLARED_STORE`, with no alias for the old name. The refusals are the same: a PostgreSQL or MongoDB image beside the app's own `db` service, and a Redis or Qdrant image `hfs.json` `sides.be.backing` does not declare. R276 now says what an app runs (the `db` service built from the managed `.starcistacks/images/db/Dockerfile` with pgvector and pgmq, vectors included; Redis or Qdrant only when declared) and no longer speaks of a lite edition; the other prose of the rules, slots and patterns catalogs that named the lite edition is reworded the same way.
- App follow-up: an app whose stack declaration, cutover record or spec names `STACKS_LITE_SELFHOSTED_DB` renames it `STACKS_BACKING_UNDECLARED_STORE`.

## 6.17.39 - 2026-12-10

- Fixed (h-db-adopt-named, BE-PERSISTENCE-27, R454 `DB_MIGRATE_NOT_ADOPTED`): a database migrated before the app named its databases is adopted by name. `starci app db adopt --database <name>` moves the rows of that database's files (`db/migrations/<name>/` and its archive, matched by stamp, by the pre-move path or by the git rename across the move, plus its restamp sources) from the one legacy ledger `supabase_migrations.schema_migrations` into `starci_migrations."<name>"` in one transaction, leaving the other databases' rows and the legacy table as they are; a row two databases claim that its recorded name does not settle is refused `DB_ADOPT_LEDGER_AMBIGUOUS`. A schema another tool built still takes the baseline compare, which now refuses `DB_ADOPT_NO_BASELINE` only on that road and says why (no legacy ledger, or no row of the database's files). Without `--database` an app with several databases is refused `DB_DATABASE_REQUIRED`.
- Added: `--env <dev env>` on `db adopt` and `db migrate` reaches the database of that environment's local stack the way `stack up` does (custody opened in memory, psql inside the db container, the URL never printed); `db dump --database <name>` dumps through that database's `<N>_DB_URL`. `db migrate`'s `DB_MIGRATE_NOT_ADOPTED` says when the legacy ledger still holds the history and names the per-database adopt command.
- Changed: `starci app stack up` adopts every database hfs.json declares (`db adopt --database <name> --if-pending`, in order) before migrate, with or without a baseline; a refusal (`STACK_LOCAL_ADOPT`) names the database and `starci app db adopt --database <name> --env <env>`, and a failed migrate names `starci app db migrate --env <env>`.
- App follow-up: none; an app whose dev database predates its named databases is adopted by its next `stack up`.
- Fixed (h-pgvector-pin): the managed db image installs `postgresql-17-pgvector=0.8.7-1.pgdg13+2`; PGDG stopped serving `0.8.7-1.pgdg13+1`, so the image build (`db drift`, `db baseline --squash`, `stack up`) failed. App follow-up: `npx starci app sync --execute` re-renders `.starcistacks/images/db/Dockerfile` with the new pin.

## 6.17.38 - 2026-12-10

- Fixed (h-multi-db-moves, R213/R431 landed migrations, BE-PERSISTENCE-27): a migration moved into its database's folder (`db/migrations/*.sql` -> `db/migrations/<name>/`, archive likewise) stays a landed file when git pairs it with its old path as a rename or its pre-move path `db/migrations/<file>` holds the same text at the merge-base, so its `DB_PRIMARY_KEY_SHAPE`, `DB_FOREIGN_KEY_INDEX`, `DB_FOREIGN_KEY_NAME`, destructive and dynamic DDL findings stay known items; the source lines of a moved reset baseline match their pre-move migrations the same way. A moved file whose text changed, and a new file, are judged in full.
- Fixed (R454 `DB_ENV_KEY_MISSING`): the env keys of an app are read where its deploy reads them: besides the stack processes and compose services, the Swarm deploy block (`deploy.environment.<service>` values, settings and env files, the keys `deploy.secrets.grants` hand the service, a whole sealed member for a source without `keys`), and the helm values of a k3s environment (the chart's values.yaml under the declared value files, merged as helm merges, `services.<service>.env` and `.secretFiles[].keys`). A helm value file of an environment that declares no k3s deploy is merged over the one tracked chart whose values.yaml names one of its services. A key no source declares stays an error.
- App follow-up: none.

## 6.17.37 - 2026-12-10

- Added (h-multi-db, owner 2026-12-10, R454 `DB_DATABASES_MISSING`, `DB_MIGRATIONS_LAYOUT`, `DB_MIGRATIONS_MISSING`, `DB_ENV_KEY_MISSING`, `DB_ENV_KEY_UNDOCUMENTED`, `DB_LEGACY_PRIMARY`, BE-PERSISTENCE-27): hfs.json `databases` (`{ "<name>": { schema, apps } }`) names every database a back end connects to; there is no default database and no `primary`. Each has its migrations under `db/migrations/<name>/` (archive and `db/pending/<name>/` likewise) and, per listed app, `<N>_DB_URL`, `<N>_DB_SCHEMA`, `<N>_DB_POOL_MAX`, `<N>_DB_ACQUIRE_TIMEOUT` in its environment and in each KEYS.md. PRIMARY_DB_* is removed everywhere.
- Changed (breaking, strict no legacy): the db verbs (`migrate`, `adopt`, `baseline`, `restamp`, `plan`, `new`, `post-cutover`, `drift`) take `--database <name>` and refuse an app without `databases` (`DB_DATABASES_UNDECLARED`), several databases without a name (`DB_DATABASE_REQUIRED`) or an unknown name (`DB_DATABASE_UNKNOWN`). `db migrate` without a name runs every declared database in order, each with its own URL (`<N>_DB_URL`), schema (`search_path`) and ledger `starci_migrations."<name>"` (replaces `supabase_migrations.schema_migrations`); the deploy and dev-stack paths migrate every declared database. The `database:` block of application-stacks.yaml keeps target, service and appPassword; baseline, standard, heldBack, restamp, postCutover and adopt move to `database.databases.<name>`, `migrationsDir` and `archiveDir` are removed.
- Changed (breaking): the BE templates, scaffold and architecture checks use the named API: `@InjectEntityManagerOf("<db>")`, `entityManagerToken(name)`, `parseDatabaseConfig(env, name)`, `<NAME>_ENTITIES` (`CORE_ENTITIES`), files `database.config.ts`, `database.type.ts`, `database.decorators.ts`; `add table` and `add webhook-inbox` take `--database`; `add connection` is refused (declare the database in hfs.json). The starter declares `core` (schema public, app api) and its production secret is `core-db-url`.
- App follow-up: add `databases` to hfs.json; move `db/migrations/*.sql` (and archive, pending) into `db/migrations/<name>/`; rename PRIMARY_DB_* to `<N>_DB_*` in stacks, compose, charts and KEYS.md and add `_POOL_MAX` and `_ACQUIRE_TIMEOUT`; move per-database `database:` fields under `database.databases.<name>`; replace `InjectPrimaryEntityManager()` by `InjectEntityManagerOf("<name>")` and `parsePrimaryDatabaseConfig` by `parseDatabaseConfig(env, name)`; the ledger table moves to `starci_migrations."<name>"` (re-adopt or copy the rows).
- Added (h-host-config, owner 2026-12-10, contexts/harness/host-config.md): slot `app.starcistacks` admits `hosts/<name>.yaml`, the host files `starci host plan|apply|status` reads; `hosts` is a reserved `.starcistacks/` folder (never an environment name) and the custody and gitignore checks skip it like `images/`.
- App follow-up: none; an app that owns a VPS may add `.starcistacks/hosts/<host>.yaml`.

## 6.17.36 - 2026-12-10

- Added (h-migrate-image, owner 2026-12-10, R294 `STACKS_IMAGE_JOB_INVALID`, contexts/project/edition.md "Deploy targets"): the top-level `images.jobs` of `.starcistacks/application-stacks.yaml` lists job-only stack images, names whose `.starcistacks/images/<name>/Dockerfile` the generated `images.yml` builds and publishes to `<images.registry>/<namespace>/<name>` (ghcr.io by default) on every push, release tag included, like the db and storage images, but that no Swarm service runs: a Helm chart runs it as a pre-install/pre-upgrade Job (the `migrate` image of charts/nivo-os: db/, the pinned starci CLI and psql). No `deploy.images` entry has to name it (one may; R399 then reads it as a stack image, not a component of a missing side). R294 refuses a name that is malformed, duplicated, `db` or `storage`, an app of a declared side, or without its Dockerfile. An app that lists no job image renders the workflow it always did.
- App follow-up: an app that adds `images.jobs` runs `starci app sync --execute` to regenerate `images.yml`.
## 6.17.35 - 2026-12-10

- Fixed (h-build-fe-packages, `sync/index.mts` appScripts, `rules/monorepo.mts` LIBRARY_WORKSPACES): the managed `build:modules` script builds every library workspace hfs admits, `fe/packages/*` and `packages/*`, derived from one list (LIBRARY_WORKSPACES) with turbo ordering kept (`turbo run build --filter=./fe/packages/* --filter=./packages/*`). It was `./packages/*` only, so an fe package with dist-only exports was never built by dev sync, the runner or CI, and a fresh dev sync served 503 "Can't resolve '@scope/brand'". An app that opens fe packages now renders `build:modules`, and the typecheck, lint, fe build, boot proof, Sonar and nightly steps run it first (the separate fe/packages build in the lint inputs is folded into it).
- App follow-up: run `starci app sync --execute` after the pin bump; the root `build:modules` script changes (and appears in an app with fe packages and no root package).

## 6.17.34 - 2026-12-10

- Added (h-k3s-control, owner 2026-12-10, contexts/project/edition.md "Deploy targets"): an environment may declare `runtime: k3s` with `deploy.kind: k3s` next to the Swarm `production`. Its `deploy.k3s` names the namespace, the chart (a path whose `Chart.yaml` exists), the value files below `.starcistacks/<env>/infra/k3s/`, and optionally the release, the atomic timeout, the kubeconfig, `sudo` and Kubernetes Secrets made from sealed members; `deploy.remote`, `images` and `verify.http` read as in a Swarm block, and the Swarm-only fields and `composeFiles` are refused. R294 judges it (`STACKS_DEPLOY_CONFIG_INVALID`; `STACKS_K3S_KIND_MISMATCH` when runtime and kind disagree); slot `app.starcistacks` admits `<env>/infra/k3s/**`.
- Added (`stack/k3s.mts`): `starci app stack render|deploy|verify|status|rollback --env <k3s env>`, and `connect|disconnect` for CI. `deploy` (dry run until `--execute`) applies the Namespace and the Secrets with `kubectl apply -f -` on stdin, ships the chart and the values as one archive over the sealed SSH remote and runs `helm upgrade --install --atomic --wait`; `rollback` runs `helm rollback`. Any Swarm verb refuses a k3s environment (`STACK_K3S_UNSUPPORTED`). Not built yet: a release journal, a backup verb, and a CI deploy job for `deploy.auto` on a k3s environment.
- Added (`stack-images-registry.mts`, R294 `STACKS_IMAGES_REGISTRY_INVALID`): the top-level `images.registry` (`host`, `namespace`, `visibility`, `pushSecret`, `pullSecret`, `mirrorGhcr`) says where the images are pushed and pulled; absent, ghcr.io as before. With a namespace an image is `<host>/<namespace>/<app>`. The generated `images.yml` and `stack-deploy.yml` log in to it with the `pushSecret` GitHub secrets (the actor and the workflow token on ghcr.io) and build the repository and the immutable-reference check from it; `stack build` names and pushes by it and skips ghcr's visibility probe elsewhere.
- App follow-up: none for an app that declares neither; an app that declares `images.registry` runs `starci app sync --execute` to regenerate its workflows and sets the two push secrets in GitHub.
## 6.17.33 - 2026-12-10

- Added (h-distribution, owner decision 2026-12-10, R453, `cache/distribution-checks.mts`, contexts/project/edition.md "Infrastructure the project runs"): an app may carry a self-hosted distribution at its root, `charts/<chart>/` (Helm 3, slot `app.dist-chart`), `terraform/` (slot `app.dist-terraform`; plugins, state and variable files are `app.dist-terraform-state`, ignored) and `deploy/k3s/*.sh` (slot `app.deploy`, already admitted). Slots 3.44.0. The `checks` step of `starci app check` judges what the app tracks: `helm lint` and `helm template` piped to `kubeconform -strict` per chart (once per `charts/<chart>/ci/*.yaml` values file when it has some), `terraform fmt -check`, `init -backend=false` and `validate` per root module, `shellcheck` over the install scripts, and HFS_DIST_DRIFT when the env var names or images a rendered chart uses are not declared by `.starcistacks/application-stacks.yaml` and the production `KEYS.md`. HFS_DIST_CHECK_FAILED is a tool that exits non-zero; HFS_DIST_TOOL_MISSING is a tool absent from the machine, a warning naming its install command on a dev machine and an error when `CI` or `GITHUB_ACTIONS` is set. `.starcistacks/` still admits no k8s or terraform tree.
- App follow-up: none for an app without a distribution. An app that adds one installs helm, kubeconform, terraform and shellcheck in its CI job (the managed ci.yml renders no such step yet) and ignores `terraform/**/.terraform/`, `*.tfstate` and `*.tfvars` in its .gitignore.

## 6.17.32 - 2026-12-09

- Removed (owner 2026-12-09): rule R341 (`FE_FREESTYLE_REASON_MISSING`) with the Grammar's `Freestyle`; the pane and media laws name the Grammar `Fragment` region as their exemption. The small-renames codemod reports `Freestyle` as `REMOVED_COMPONENT` (write the region as an own div inside `<Fragment reason>`).

## 6.17.31 - 2026-12-08

- Fixed (h-docs-site-placement, `rules/services.mts` R163): the `package.json` of a documentation site the app declares in hfs.json `docs.sites` (`docs/<site>/package.json`, which R452 and PROJECT-DOCS-1 require) is no service root, so HFS_SERVICE_PLACEMENT no longer reports it. An undeclared `docs/<x>/package.json`, a manifest nested inside a site and every Dockerfile are still reported. 6.17.30 kept the site manifest outside R14 and R15 but not R163, so an app with declared sites could not pass its release gate.
- Changed (h-docs-site-r270, `rules/doc-fresh.mts` R270): a page of a declared documentation site (`docs/<site>/`) teaches the reader's own package, so HFS_DOC_PATH_MISSING and HFS_DOC_COMMAND_UNKNOWN no longer read its fenced code blocks (``` or ~~~) or inline code: their paths and `npm run` lines are samples of that package, not citations of this repository. Its markdown links and prose are still read, and a link to a sibling page resolves to the page file `<target>.md` or `<target>.mdx` (the form Nextra and Docusaurus route). Every other document is judged as before.
- App follow-up: none; an app with declared docs sites passes R163 and R270 after the pin bump.
- App follow-up: none; an app with declared docs sites passes R163 after the pin bump.

## 6.17.30 - 2026-12-05

- Added (h-docs-sites, `runtime/scripts/hfs/docs-sites.mts`, `rules/docs-sites.mts`, R452, contexts/project/docs.md PROJECT-DOCS-1..6): an app declares its developer documentation sites in hfs.json, `"docs": { "sites": [{ "name", "stack": "nextra" | "docusaurus", "locales": ["vi", "en"], "defaultLocale": "vi" }] }`, each at `docs/<site>/` (slot `app.docs-site`, declared by `docs`; build output `app.docs-site-build`, ignored). `starci app check` reports HFS_DOCS_SITE_UNDECLARED (a `docs/<x>/package.json` no entry names), HFS_DOCS_SITE_MISSING (a declared site with no tracked file), HFS_DOCS_SITE_STACK (the stack's packages, the other stack's, the `dev` and `build` scripts), HFS_DOCS_SITE_FILE_MISSING (the files of the stack and a page folder per locale), HFS_DOCS_SITE_LOCALE_PARITY (every `vi` page has its `en` counterpart and none extra) and HFS_DOCS_SITE_FORBIDDEN (CLAUDE.md, AGENTS.md or .claude/ in a site, tracked build output). A site's package.json is outside R14 and R15. `starci app sync` renders the `.gitignore` lines of each site's build output and a `.prettierignore` line per site. A `declaredBy` slot binds its declared names to the first variable of its path. An app without `docs` is unchanged.
- App follow-up: an app that adds a site declares it under `docs.sites` and runs `starci app sync --execute` for the ignore lines.

## 6.17.29 - 2026-12-03

- Changed (`screen-yaml.mts`, owner 2026-12-02 one control size): the screen checklist asks for 40px controls everywhere, with no "sm control" exception.

## 6.17.28 - 2026-12-02

- Changed (`local-restart.mts`): the readiness budget (`--timeout`) of each restarted process counts from that process's own start, never from before its build, so a build queued behind a busy host no longer eats the time the started process has to answer.
- Added (`edge-server.mts`): the edge status carries the `port` it bound, including the one the OS gave for `listen: 0`.
- Fixed (h-docker-hygiene, `db/drift.mts`, `runtime/scripts/hfs/db-squash.mts`, `stack/db-upgrade-core.mts`, `stack/image-scan.mts`): every throwaway container these start is removed with `docker rm -f -v`, so its anonymous volumes (the postgres image's data directory, one per `app db drift` run of every app check) go with it. They were removed with `rm -f`, which pre-empts `--rm` and left one unused anonymous volume behind per run; thousands of them filled Docker Desktop's data disk. Named volumes are never touched by `-v`.

## 6.17.27 - 2026-11-30

- Changed (db rules, `database-reset.mts`, `database-landed.mts`, `database-migrations.mts`): the declared baseline of a chain reset (hfs.json `db.baselineReset`) is judged as the chain it reproduces. Each source follows a `-- starci:baseline-source <ts14>_<name>.sql` line; while the reset is pending every active migration of the base must be one source, unchanged and in stamp order (DB_BASELINE_SHAPE otherwise). A finding on a source equal to its migration on the base is that landed file's known item (R431 key shape, R259 destructive and dynamic DDL); each source is judged by the destructive rules and the previous-release check as the migration it names, so a `*_contract_*` source keeps the contract proofs; a source the branch brought and any line outside a source are judged in full.
- Added (slot `app.db.pending`): `db/pending/<kebab>.sql` holds a drop whose readers still exist; LITE_DB_MIGRATION accepts it, `starci app db migrate` never applies it and no migration rule reads it until it enters db/migrations as a `*_contract_*` migration.
- Added (stack-up-empty-db, `stack/local-up.mts`, `stack-local-config.mts`): a `local.services[]` entry may declare `after: migrate`. `starci app stack up --env <dev env> --execute` starts and waits for such a service only after `db migrate` and the `always` seed runners, before the seed levels, so a service that reads an object the migrations create (a Debezium server whose publication they create) no longer stops an empty database at STACK_LOCAL_SERVICE before it is migrated; `dev sync` runs the same `up`. The database service may not declare it. An environment that declares none starts exactly as before.
- App follow-up: an app whose dev stack runs a change-data-capture reader adds `after: migrate` to its `services[]` entry (NIVO: `{name: debezium, wait: healthy, port: debezium, after: migrate}`).
- App follow-up: an app with a pending reset rewrites the separator line before each source of its baseline to `-- starci:baseline-source <file>` (a comment, so the scratch-database proof holds) and names a pending contract file `db/pending/<kebab>.sql`.

## 6.17.26 - 2026-11-30

- Added (h-hfs-provider-signin, `templates/be/auth`, `templates/app/auth-provider-doors.sql.partial`): a generic provider sign-in path over @starci/auth's `beginProvider`/`completeProvider` and `signInWithProvider`, served for GitHub at `GET /auth/github` (`returnTo`/`next` query, as Google) and `GET /auth/github/callback` (303 to the web app, or to `/sign-in?auth=error`). The authenticator refuses a provider outside its list (`github` only) and a profile without a verified address with PASSPORT_PROVIDER_REJECTED, then in one transaction links by (provider, subject), else by the normalized verified address, else creates the account, writing the same identity data and profile keys (`full_name`) as Google. Two new account doors keyed by (provider, provider_id) in auth.identities, `public.be_auth_user_by_provider(text, text)` and `public.be_auth_link_provider(uuid, text, text, jsonb, timestamptz)`, are SECURITY DEFINER with `search_path ''`, executable by app_be alone, listed in `ruleParams.be.dbFunctions`; a new app's baseline includes them. A deployment without a GitHub provider is unchanged: the two doors answer PASSPORT_PROVIDER_UNAVAILABLE and nothing calls the new functions.
- App follow-up: `starci app sync --execute` rewrites the managed files but writes no migration. An app whose baseline predates this release adds one forward migration (`db/migrations/<timestamp>_identity-provider-doors.sql`) whose body is `templates/app/auth-provider-doors.sql.partial` byte for byte, never an edit of an applied migration. To turn GitHub on, the app's own passport glue (slot be.integrations.passport) adds `"providers"` to the `Pick<AuthOptions, ...>` of `passport.options.ts` and has `passport.config.ts` pass `providers: [github({ clientId: env.string("GITHUB_CLIENT_ID"), clientSecret: env.secret("GITHUB_CLIENT_SECRET"), callbackUrl: env.url("GITHUB_CALLBACK_URL") })]` (`github` from `@starci/auth/server`) when `GITHUB_CLIENT_ID` is set, else `[]`; the OAuth app's callback is `<api>/auth/github/callback`. A rest back end's committed `contracts/<app>/openapi.json` gains `auth.github` and `auth.githubCallback` (re-emit it).
- Added (h-ci-runner, `sync/ci-runner.mts`, the ci-workflows templates, `sync/stack-images.mts`, `sync/ci-commands.mts`): `ci.runner: {use, labels}` of `.starcistacks/application-stacks.yaml` says where the jobs of ci.yml, images.yml, stack-deploy.yml and cache-verify.yml run, and `starci app sync` renders every `runs-on` from it. `use: github` (the default, and an absent block) renders `ubuntu-latest` as before, byte for byte; `self-hosted` renders `[self-hosted, linux, x64, <labels>]` (labels default `[starci]`); `variable` renders an expression that reads the repository variable `STARCI_CI_RUNNER` as the run starts (`self-hosted` moves it to the own runner, anything else keeps the hosted image), so the owner switches with `gh variable set` and no commit. In ci.yml and images.yml a `pull_request` run keeps the hosted image under every `use`; a repository declared public (`ci.github.visibility`) always renders the hosted image. The stacks schema validates the block and R298 admits the managed variable. Run `starci app sync` after declaring it.

## 6.17.25 - 2026-11-30

- Fixed (h-seed-token-global, `templates/app/ci-workflows/github/workflows/stack-deploy.yml`): the deploy step writes the SEED_STANDARD_TOKEN rewrite (`url.<token>.insteadOf https://github.com/`) into the runner's global git config and removes it with an EXIT trap, instead of GIT_CONFIG_COUNT/KEY/VALUE. The pin runner of the seed step (`pinRunner`, standard-gate.mts) runs git with every GIT_* variable removed, so the 6.17.24 environment never reached git and the staging deploy of starci-next v0.0.11 still failed at seed (STACK_SEED_ADAPTER_DRIFT, DATA_DRIVER_UNAVAILABLE) and rolled back.

## 6.17.24 - 2026-11-29

- Added (h-deploy-seed-token, `templates/app/ci-workflows/github/workflows/stack-deploy.yml`): the deploy step passes the optional repository secret `SEED_STANDARD_TOKEN` to git through `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_0`/`GIT_CONFIG_VALUE_0` (an `insteadOf` for `https://github.com/`, never written to disk or printed), so the seed step clones a private seed standard on the runner; without it a staging deploy of starci-next stopped at DATA_DRIVER_UNAVAILABLE. R251 (`rules/deploy-workflow.mts`) admits that one read-only token beside the age key and the SSH transport names.
- Fixed (same file): a dispatched deploy proves its commit with the release tag's CI run first. The push of main at the same sha is a green run whose jobs all deferred to the tag run (skipped), and taking it refused the deploy with a CI evidence error.

## 6.17.23 - 2026-11-28

- Fixed (h-edge-read, `stack/edge-alias.mts` `networkNames`): the edge preflight of `stack deploy` and `stack doctor` no longer reads `docker network inspect --verbose`. A container started by `docker run` on a shared overlay (the edge proxy) reports the VIP `<nil>` in the verbose answer, and docker CLI 29 refuses it (`ParseAddr("<nil>"): unable to parse IP`) before any `--format` runs, so a deploy from a runner with CLI 29 against an older daemon stopped at STACK_DEPLOY_EDGE_UNREADABLE. The preflight now reads only the network id and its containers (`{"Id":..,"Containers":..}`), which carry no VIP, and the services attached to the network from their own specs (`docker service ls --quiet`, then `docker service inspect --format` of the name and `Spec.TaskTemplate.Networks`, matched by the network id or name). The same answer under CLI 26 and 29; the clash rule is unchanged.
- Added (h-edge-read, `src/stack-edge-alias.spec.mts`): the preflight over a docker double that refuses every `--verbose` read as CLI 29 does on a VIP `<nil>`: no read asks for it, a tenant service or container named like the short service name is a clash, one on another network is not, and an unreadable network is STACK_DEPLOY_EDGE_UNREADABLE.

## 6.17.22 - 2026-11-28

- Changed (h-ssh-gate-docker, `stack/ssh-gate.mts`, `stack/backup-ops.mts`, `stack/manager-backup.mts`): a CI key behind the forced-command gate (`VPS_GATE: "1"`, STARCI_SSH_GATE=1) deploys a whole release, migrations included. The edge preflight (`edge-alias.mts` `edgeCollisions`), `stack jobs` and `stack task` run docker through the docker CLI of the run (DOCKER_HOST=ssh://<alias>, the dial-stdio the gate admits), never a shell over ssh, so a gated deploy no longer stops at STACK_DEPLOY_EDGE_UNREADABLE; `jobs` and `task` now open the docker transport like `deploy`. The manager backup of a `database.target: stack` database is four named operations of the gate, `db-dump`, `db-receipt`, `db-measure` and `db-decrypt`, each confined to `<backup dir>/<project>-<stamp>.tar.age` and its receipt and each argument of a closed alphabet (`backup`, `container`, `ident`, `recipients`); the owner's ungated key runs the same bodies under `sh -c`. The receipt now travels as one base64 line. Install the new gate on every gated manager: `starci app stack ci-key --env <env> --print-gate` (the text changed).
- Added (h-ssh-gate-docker, `src/stack-ssh-gate-deploy.spec.mts`): two deploys (the first start, then expand and contract migrations with the manager backup), a rollback, verify, seed, jobs and task run under STARCI_SSH_GATE=1; every command they send over ssh goes through the generated gate under sh and is admitted, and every docker command ran on the runner.

## 6.17.21 - 2026-11-28

- Fixed (h-deploy-secrets, `sync/stack-images.mts`, R251 `rules/deploy-workflow.mts` `stackDeployCaller`): every `deploy-<env>` job of ci.yml calls stack-deploy.yml with `secrets: inherit`, and the images call does whenever a sealed image job exists. A called workflow reads only the secrets its caller passes, an Environment secret of its bound job included, so the deploy job of a release read `SOPS_AGE_KEY` empty (`SOPS_AGE_KEY is explicitly empty or invalid`) though the production Environment held it. The bound job still reads its Environment's key, which wins over the repository's. R251 now requires the inheritance on a stack-deploy.yml call (`calls stack-deploy.yml without secrets: inherit`) and refuses it on any other. Run `starci app sync`.
- Fixed (h-deploy-secrets, `runtime/engine/secrets.mts` `inlineAgeIdentity`, `runtime/scripts/api/sops/lib.mts`): an inline `SOPS_AGE_KEY` may be the bare `AGE-SECRET-KEY-1...` line or one identity document as age-keygen writes it (keys.txt with its `# created:` and `# public key:` comments, CRLF or LF), the form a CI secret is often pasted in. The selected invocation hands age and sops the bare line. It refused the document as `inline-context-unqualified` before any sops process ran, so `starci app stack connect` could not open the transport member of a release deploy (STACK_SECRET_MEMBER_UNREADABLE); every stack read of a member (connect, deploy, render, migrate, rollback, seeds) goes through that one seam. A value with no identity line is now refused `invalid-inline`, naming the form; the secret names are versioned from the bare line, so both forms keep the same Swarm secret names.

## 6.17.20 - 2026-11-28

- Fixed (h-deploy-age-path, `sync/stack-images.mts` `installAgeSteps`): the "install age" step of `stack-deploy.yml` (deploy, rollback) and of the sealed image jobs of `images.yml` ran `age --version` and `age-keygen --version` by bare name in the same step that appends `$RUNNER_TEMP/age-bin` to `$GITHUB_PATH`. A `GITHUB_PATH` entry reaches only the later steps of the job, so the step stopped with `age: command not found` (exit 127) and no release tag could deploy. The step now proves both binaries by their absolute path (`"$RUNNER_TEMP/age-bin/age" --version`) and still appends the folder to `GITHUB_PATH` for the later steps; ci-pipeline.spec refuses a bare `age` call in that step. Run `starci app sync` to rewrite the app's managed workflows.

## 6.17.19 - 2026-11-27

- Changed (h-uiaudit-local, the owner on 2026-11-27: "chạy nhưng mà chỉ check local và dùng cái đó để sửa ux ui sau này ở local"; PROJECT-GALLERY-8): the UI audit is a local UX/UI helper, never a gate. The catalog's `tracker` codes (UI_AUDIT_*, HFS_APP_GALLERY_ROUTE_MISSING, _DESIGN_PAGE_MISSING, _DESIGN_SHOT_MISSING) are info and report-only in `--env local` and left out of `--env prod` (the pre-push hook on main and dev, CI, the release gate), where the uiaudit step does not run; `uiaudit` leaves the never-switchable gates and is report-only in every profile. `starci audit run|cycle|status` stay. Concept rules still block.

## 6.17.18 - 2026-11-27

- Fixed (h-json-embedded-source, `runtime/scripts/lib/secret-patterns.mts`): the `assigned-secret` heuristic reads a JSON file's strings decoded. Source code a JSON string carries (a generated seed embedding a module's text) is judged as source: an unquoted `secret: NAME` is a reference when that same string declares or imports `NAME`, so a seed's `secretField: SIGNER_FIELD` no longer refuses a push; a quoted literal written `\"...\"` inside the string is now decoded and refused, and an undeclared unquoted value or a dotenv text carried in a string stays a candidate.

## 6.17.17 - 2026-11-26

- Changed (h-logging-winston-loki, `templates/be/skeleton/src/modules/platform/logging`, BE-LOGGING-1): the Logger port's adapter is Winston. `JsonLoggerService` writes the same JSON line to stdout and stderr through two winston stream transports and, when `LOKI_URL` is declared (`parseLoggingConfig`), pushes it to Loki through `winston-loki` (`loki-transport.adapter.ts`: batched every 5 s, a push abandoned after 5 s, a failed batch dropped, at most 10 000 lines held, no exit hook; a failed push is reported on stderr as `platform.logging.loki.unreachable` at most once a minute). Lines carry the stream labels `stack`, `app`, `env`, `service`, `level` and `event`; credential-named fields are masked (`log-redaction.policy.ts`); one cause object is logged once per process. `LoggingModule` flushes the push on shutdown; the api's env reader, options and composition hand the logging options in, and `main.ts` moves the framework onto the container's logger (`bufferLogs`, `useLogger`). The cqrs base no longer logs a DomainError (BE-ERROR-4), and platform/errors exports `isDomainError`. `winston` 3.19.0 and `winston-loki` 6.1.7 are canon pins and starter dependencies, and the slot manifest admits `winston-loki` and `winston-transport` in platform/logging only (R90).
- Changed (h-dedupe-checks, PROJECT-LINT-7): one condition reaches one rule. HFS_BYPASS_MARKER (R303) leaves a suppression comment or a skipped test in a TypeScript source file to the canon lint (R18, R48), a rule switched off in a managed eslint or stylelint config to R17, a side tsconfig's strictness to R22 and a lint-suppression file to R104, and the staged pre-commit guard reads files through the same `productBypassHits`; R284 is folded into R155, which keeps `BE_LITE_PROOF_LANE_MISSING` for an app with no integration spec and no scenario finding; R377 leaves an empty catch to `catch-must-account`; R356 leaves a card nesting written directly in one file to the one-file lint; R220 adds no finding for a root custody path R06 already refuses; `bundles:check` no longer rebuilds what the build step built. The runtime rule catalog now matches contexts/hfs/rules.yaml rule for rule (R321, R385 and the planned R390-R392 added, stale enforcers dropped, `SEALED_FILE_IN_WORK`, emitted by nothing, dropped from R09).
- Changed (h-logging-winston-loki, `templates/be/skeleton/src/modules/platform/logging`, BE-LOGGING-1): the Logger port's adapter is Winston. `JsonLoggerService` writes the same JSON line to stdout and stderr through two winston stream transports and, when `LOKI_URL` is declared (`parseLoggingConfig`), pushes it to Loki through `winston-loki` (`loki-transport.adapter.ts`: batched every 5 s, a push abandoned after 5 s, a failed batch dropped, at most 10 000 lines held, no exit hook; a failed push is reported on stderr as `platform.logging.loki.unreachable` at most once a minute). Lines carry the stream labels `stack`, `app`, `env`, `service`, `level` and `event`; credential-named fields are masked (`log-redaction.policy.ts`); one cause object is logged once per process. `LoggingShutdownService` flushes the push on shutdown; the api's env reader, options and composition hand the logging options in, and `main.ts` moves the framework onto the container's logger (`bufferLogs`, `useLogger`). The cqrs base no longer logs a DomainError (BE-ERROR-4), and platform/errors exports `isDomainError`. `winston` 3.19.0 and `winston-loki` 6.1.7 are canon pins and starter dependencies, and the slot manifest admits `winston-loki` and `winston-transport` in platform/logging only (R90).
- Added (h-logging-winston-loki, `codemod/logging-winston-loki.mts`): `starci app codemod logging-winston-loki [--execute]` carries the Winston adapter into an app whose platform/logging predates it (the slot is app-owned after scaffold, so `app upgrade` and `app sync` never rewrite it): the adapter's files come from the skeleton, the files an app grows are judged and left to a person with the exact edit, and `winston` and `winston-loki` join the root package.json at their pins.
- Added (h-logging-winston-loki, `stack/monitoring.mts`, PROJECT-MONITORING-2): `environments.<env>.monitoring.logPush: [<service>]` names the services that push their own lines to Loki. The render sets `LOKI_URL=http://starci-monitor_loki:3100`, `LOKI_APP`, `LOKI_ENV` and `LOKI_SERVICE` (the swarm name) on each, joins it to the monitoring network and leaves it out of the `starci.monitor.logs` collector label, so each line reaches Loki once.
- Changed (h-check-release-rename): the release check is `starci app check --release` (the rows `app release gate` ran); `starci app release gate` is its deprecated spelling, which prints `renamed: use starci app check --release` and runs the same check. The release reuses the committed check cache by default, trusted while the newest `cache-verify.yml` of the default branch or of the release sha is green (or none has run); a red or unreadable verify (`HFS_CHECK_CACHE_VERIFY_LOCKED`) now runs the `app-check` row `--fresh` instead of refusing. `--fresh` is the explicit fresh run; `--full` no longer means fresh (accepted, it changes nothing and says so). The L4 record keeps the cache use (`cache: { use, because, verify }`).
- Added (h-logging-enforce, R40 `BE_LOGGER_REQUIRED`, `rules/log-push.mts`): an app whose `.starcistacks/application-stacks.yaml` declares `monitoring.logPush` in any environment and whose `be/src/modules/platform/logging` imports no `winston-loki` is refused, since those services no longer have their stdout collected.
- The canon pins name @starci/grammar 0.60.3 and @starci/gallery 0.1.29.
- Fixed (h-starciwork-prompts, `templates/app/starciwork.gitignore`): the managed `.starciwork/.gitignore` admits `prompts/`, the slot h-work-prompts declared for an app's own authoring prompts (`.starciwork/prompts/**/*.md`). It still refused the folder, so the commit hook rejected every prompt file with HFS_WORK_AGENT_DATA while `app check` admitted it.

## 6.17.16 - 2026-11-26

- The canon pins name @starci/grammar 0.59.4 and @starci/gallery 0.1.28.
- Fixed (h-scaffold-offset-pop, `cache/quality-baselines.mts`): the `--sonar` family reads codecov.yml's project `target: auto`, the ratchet the managed codecov.yml renders (owner 2026-11-25, `knowledge/sonar-gate.yaml` `project: ratchet`), instead of dying with `codecov.yml is not declared at coverage.status.project.default.target` on every full `starci app check` of a fresh scaffold. The reference record stores `project: "auto"` and the project-change prediction is held to its base commit; `auto` on the patch is still refused.
- Changed (h-scaffold-offset-pop, `knowledge/grammars/index.yaml` `familyEntries`, `runtime/scripts/lib/grammar-lint.mts`, `architecture/frontend-grammar.mts`): each family names its own public entries over the common contract, as packages/grammar/README.md writes them. Offset Pop admits `@starci/grammar/offset-pop` (`OffsetPopGrammarRoot`), `@starci/grammar/offset-pop/styles.css` and the optional `offset-pop/theme.css`; Core likewise `@starci/grammar/core`, `core/styles.css`, `core/theme.css`. A family's own entry is admitted where the install the source resolves exports it; the contract still requires the common entry and `common.css` of every install (h-scaffold-offset-pop-2), and they stay admitted; another family's entry or palette is ARCH_GRAMMAR_EXPORT_BYPASS, and a globals.css with no base sheet (the family's or common's) is ARCH_GRAMMAR_CONTRACT_INVALID.
- Fixed (h-scaffold-offset-pop, templates): a fresh scaffold passes its own lint and format: the root pages state `breadcrumbs: "root"`, the sign-in Form stands directly in the page (no Section around it), four files are prettier-formatted, and `.starcistacks/production/README.md` cites PROJECT-MONITORING-2 instead of a harness path the app does not hold (HFS_DOC_PATH_MISSING).
- Changed (h-scaffold-offset-pop, `sync/grammar-lint-dependency.mts`): `starci app sync` swaps the root package.json dependency on another family's lint package (`@starci/eslint-grammar-core` to `@starci/eslint-grammar-offset-pop` and back) for the one hfs.json `sides.fe.grammar` selects, in place and at its version, as it already rewrites fe/eslint.config.mjs.
- Fixed (h-deploy-age, `templates/app/ci-workflows/github/workflows/stack-deploy.yml`, `sync/stack-images.mts`): the deploy and rollback jobs of `stack-deploy.yml`, and the sealed image jobs of `images.yml`, install `age` and `age-keygen` right after "install SOPS" (`installAgeSteps`). The `starci app stack connect` step stopped with "age or age-keygen is not installed" on a runner that had SOPS only, so no release tag could deploy. The step downloads the age v1.2.1 linux-amd64 tarball, checks its sha256 before extracting and puts the two binaries on PATH: no apt install, no streamed installer. Run `starci app sync` to rewrite the app's managed workflows.
- Changed (h-cache-warm, check cache fingerprint, `cache/fingerprint.mts`): `knowledge/hfs/canon-pins.yaml` is a part of its own (`hfs:canon-pins`, `pkg:@starci/hfs:canon-pins`) that no family reads, and the `hfs` and `pkg:@starci/hfs` parts hold the digest of the rest of the package (`starciSourceParts` of the packed manifest). A release that only moves the pins no longer makes the hfs, secrets, wiring and db records cold; the pin rules run every run on the new pins. A build packed without the parts is keyed by its whole digest as before.

## 6.17.15 - 2026-11-25

- The canon pins name @starci/grammar 0.59.3 and @starci/gallery 0.1.27.

## 6.17.14 - 2026-11-25

- The canon pins name @starci/grammar 0.59.2 and @starci/gallery 0.1.26.

## 6.17.13 - 2026-11-25

- Changed (h-coverage-tiers): the coverage bar of R273 (floor, tiers, business bar) and HFS_NIVOOS_SPEC_MISSING are test and coverage obligations: an app that declares its `test` or `coverage` gate off (PROJECT-LINT-4) is not judged for them, and `coverage verify` prints `coverage: <gate>: off (declared: <reason>)` (`coverageObligationsOff`, `scripts/hfs/coverage-tiers.mts`).
- Changed (h-coverage-tiers, owner 2026-11-25): a business package (hfs.json `sides.nivoos`) is measured by the unit run but its barrels and type modules, at the business bar of 60 as a whole (the `tier-business` component of codecov.yml, R273) and the per-file floor; it stays out of the Sonar sources and `build:modules`. Added `HFS_NIVOOS_SPEC_MISSING` (R436): every `<name>.cell.ts` and `<name>.workflow.ts` of a declared package has `<name>.cell.spec.ts` / `<name>.flow.spec.ts` (or `.workflow.spec.ts`) beside it. The lint check cache replays a recorded finding at the level its rule has in the canon installed now (the canon's `levels`, else `recommended`), so a cached warning is never an error; the Sonar import (`reports/lint.sonar.json`) carries linter errors only, so a warning never counts in the gate's zero.
- Changed (h-coverage-tiers, owner 2026-11-25, BE-TEST-13, R273): coverage is held to tiers instead of 100 per measured file. `knowledge/sonar-gate.yaml` states every number once (`coverageBar`): tier A 85/80 lines/branches, B 75/65, C 60, a business package 60, the patch 80 (Sonar new code), every measured file 50, and the project a ratchet. Which module is in which tier is the app's declaration, hfs.json `sides.be.coverageTiers` (`{"A": ["domain/billing", "platform/outbox"], "C": ["integrations/*"]}`; an undeclared module is in tier B; `scripts/hfs/coverage-tiers.mts`). `starci app sync` renders the per-file floor into `be/jest.config.js` (`coverage.perFile`) and into `codecov.yml` the project ratchet (`target: auto`), the patch bar and one `tier-<letter>` component per tier at its bar; R273 judges the floor per file and every tier over the lcov. `services.codecov.target` is gone. The loosening check reads a coverage number by its key path (`gateLimits.floors` of design-truths.yaml: `tiers.A.lines` 85, ...) and a codecov or jest number below the per-file floor; `target: auto` is accepted on the project status only. Apps pick it up with `starci app sync`.
- Fixed (h-gitattributes-binary, the managed `.gitattributes` of `templates/app/skeleton`): `.starcistacks/** text eol=lf` no longer rewrites a binary file there (a brand reference PNG was corrupted in git); png, jpg, jpeg, gif, webp, avif, ico, woff, woff2, ttf, otf, pdf, zip, gz, tgz, mp4 and webm are `binary` after that rule. Apps pick it up with `starci app sync`.

## 6.17.12 - 2026-11-25

- Added (h-cli-bundle, R397 BE_CLI_CLIENT, `runtime/scripts/hfs/rules/cli.mts`): a client cli may declare `"bundle": true` in hfs.json and ship one self-contained file, so its users install it with no dependency tree: `be/apps/<app>/bundle.mjs` bundles the tsc output of its main into `dist/bundle/<bin>.cjs`, the bin points there, `files` holds `dist/bundle`, `prepack` is `node bundle.mjs` and the manifest lists no runtime dependency. Without the declaration the bin stays `dist/apps/<app>/src/main.js` and a tracked `bundle.mjs` is refused.
- The canon pins name @starci/grammar 0.59.1 and @starci/gallery 0.1.25.
- Added (h-grammar-ext-css, slot `app.gallery-look`, since 6.17.12): `gallery/look.json`, an app's optional declaration of each environment's web and api origin and the seed owner `starci app look` signs in as (the password a custody reference, never a value).
- Changed (h-schedule-cli-client, R268 HFS_SCHEDULE_UNDECLARED): an app of kind `client-cli` runs on the member's machine, so its own timers are its process schedule and R268 does not judge them.
- Added (h-work-prompts, slot `app.starciwork`, `runtime/scripts/hfs/path-findings.mts`): `.starciwork/prompts/**/*.md` holds an app's own authoring prompts, the Markdown its agents read when they write its content and only when a brief names them; HFS_ROOT_ENTRY_FORBIDDEN and HFS_SLOT_UNDECLARED no longer push such a folder out of the app, and the Work readers still leave it out, so the harness never loads it. Anything but Markdown there stays HFS_STARCIWORK_LITE_FORBIDDEN.
- Fixed (t195-grammar-ext, R93 machine `grammar`, `runtime/scripts/hfs/architecture/frontend-grammar.mts`; found by `app check --env prod --level full` on Grammar 0.55): the installed Grammar's optional peers (`optional: true` in `peerDependenciesMeta`: the core ext's `@xyflow/react`, `elkjs`, `d3-force`, `recharts`, `shiki`, ...) no longer count against the selected peers, so Grammar 0.55 no longer reports ARCH_GRAMMAR_CONTRACT_INVALID for every app; the required peers must still equal the selected peers exactly. A style source may import a core-ext stylesheet (`<package>/core/ext/<name>.css`, e.g. `core/ext/graph.css`, `core/ext/markdown.css`) that the installed Grammar declares in `exports`, beside the selected style entry, which must still be imported; any other Grammar CSS path stays ARCH_GRAMMAR_EXPORT_BYPASS. Product source (and so the eslint `grammar-entry` rule, which reports the machine's findings) may import a core-ext code entry (`<package>/core/ext/<name>` or one declared sub-entry, e.g. `core/ext/graph`, `core/ext/markdown/react`) that the installed Grammar exports to a target inside the package; a non-exported ext, a deeper path, an ext stylesheet in TSX, another family's entry and internal files stay refused.

## 6.17.11 - 2026-11-25

- App scaffolding, lint, check, sync, stack, secret and database tooling of the StarCi harness; the canon pins name the Grammar family 0.59.0 and @starci/gallery 0.1.24, and R346 admits the one ChatFrame of a chat pane.
- The canon pins name @starci/common 1.0.2, @starci/seed 0.3.1 (which @starci/hfs requires), @starci/heroicons 0.5.0 and the patch of every other @starci package this train releases.
- The test decrypt of a deploy backup on the manager runs as root, over passwordless sudo where the login has it, else in a one-off read-only container of the database image, so a deploy user with the docker group and no sudo deploys with pending migrations and under the urgent floor.
