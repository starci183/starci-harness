# The app edition: what an app runs

What the one app edition runs beyond the shared project model ([README.md](README.md)): the code structure, the front-end
standard, the queue (BullMQ on Redis) and the three realtime doors are in their own topics. An app has one edition
(PROJECT-1 in [README.md](README.md); R212 in [hfs/rules.yaml](../hfs/rules.yaml)). Each line names the owner of the fact; the
slot or rule is the authority, not this page.

## Shape of production

- One stateless, horizontally scaled instance type on its own PostgreSQL (the `db` service of its stack), plus one
  minimal instance of each declared backing service. Owner: R212 in [hfs/rules.yaml](../hfs/rules.yaml).
- Every replica serves any request; shared state lives in Postgres or the declared Redis. Owners: R212,
  [code/be/realtime.md](../code/be/realtime.md).

## Backing services

- PostgreSQL is self-hosted: the `db` service in Docker in dev and on the Swarm stack in production, migrated by
  `starci app db migrate --db-url-env <NAME>`. It runs the StarCi PostgreSQL `ghcr.io/starci183/postgresql` pinned by digest, directly, in every
  environment (hfs `DB_BASE_IMAGE`; on k3s the chart pins the same reference): the Docker Official postgres server with pgvector and pgmq built in from their pinned upstream
  source releases (verified by sha256), so the app's build reaches no package repository and its extensions are
  pgvector, pgmq and the image's contrib set (pgcrypto, pg_trgm, unaccent, uuid-ossp, btree_gist), with no pg_cron, pg_net
  or supabase_vault; the dev container (`starci app stack up --env dev`), the drift and squash scratch databases and every deployed `db` run
  that one image, and no app builds a database image. An allowed extension is created `with schema extensions`, the schema the managed `db/bootstrap.sql` creates
  with USAGE for its roles, and the app role's search_path is `public, extensions`, so a migration may name
  `extensions.vector` or set its function's search_path to `''`; pgmq is the one exception, since its control file fixes
  its own schema `pgmq` (`create extension pgmq`, never `with schema extensions`). Identity is the app's own, the package `@starci/auth` composed in the Passport
  integration, and storage an S3-compatible store that is the project's OWN MinIO, in development and in production, whenever the project has `statics/` or its back end needs storage: the
  `storage` service on the digest-pinned StarCi MinIO, whose bucket `storage-init` (dev) or the app's `static-assets` job (k3s) fills with the repo-owned `statics/`, reached through the
  package `@starci/object-storage` composed in the object-storage integration, whose bucket the api's readiness creates when it is missing. A project that meets neither condition runs no MinIO;
  production storage is never an external S3 endpoint ([statics.md](statics.md) PROJECT-STATICS-2 and -5, R440).
  Owners: slots `app.db*` and `ruleParams.db.extensions` in [hfs/slots.yaml](../hfs/slots.yaml); the `postgresql`, `minio`, `mc`, `redis`, `qdrant`, and `nats` image pins in
  [stack/pins.yaml](../stack/pins.yaml) and their recipes in [images/](../../images/README.md) and `app.statics`; the dev services and their ports in [stacks.md](stacks.md) PROJECT-STACKS-10.
- Redis, Qdrant, and NATS are the declarable backing services (`sides.be.backing`), each run durably as one minimal instance of its pinned upstream
  image (the official redis with the append-only file on; qdrant/qdrant's non-root variant; the official nats image with JetStream enabled for multi-service `@starci/bus` deployments); vectors may
  also use pgvector in the db service, and 1-Core `server` deployments use `EventEmitterTransportAdapter` inside `@starci/bus` without NATS. Owners: `ruleParams.be.backing` in [hfs/slots.yaml](../hfs/slots.yaml);
  R212, R276.
- No database but the db service, no undeclared broker, and no client library of a backing service the app does not declare
  (`HFS_BACKING_UNDECLARED`). Owners: R212, R276; `ruleParams.be.infraOwners` in [hfs/slots.yaml](../hfs/slots.yaml).
- A sidecar keeps its own storage on a declared volume. Owner: R276.

## Patterns

- Schema authority is `db/migrations`; TypeORM entities map those tables and TypeScript holds no SQL text outside the test
  world: entities, or a listed function through `callDbFunction`; the world keeps raw SQL for probes only.
  Owners: `ruleParams.be.schemaAuthority` and slot `be.persistence`; R213 to R215, R255 to R259, R332, R334;
  [code/be/persistence.md](../code/be/persistence.md).
- Identity is the app's own, shipped as the package `@starci/auth` (its `./server` entry): Google OAuth (and any further sign-in provider
  the module lists, GitHub among them) and email and password through Passport, its
  own EdDSA access tokens verified against its own JWKS, a rotating httpOnly refresh cookie, and a front end that holds no
  credential. Owners: the package `packages/auth`, slots `be.integrations.passport`, `be.identity.sign-in`, `be.feature.auth` and `fe.modules.auth.client`. Owners: R328 to
  R330; [code/be/api-auth.md](../code/be/api-auth.md); [code/fe/transport.md](../code/fe/transport.md) FE-AUTH.
- The event bus is `@starci/bus` (dual-adapter, not Kafka): a domain service writes the event to the transactional outbox in
  its own DB transaction, and `@starci/bus` relays committed events through `EventEmitterTransportAdapter` (over
  `eventemitter2`) in 1-Core `server` deployments or `NatsJetStreamTransportAdapter` (over `nats` JetStream) in
  multi-service deployments; receivers claim `(consumer, dedupeKey)` in the inbox and maintain local read projections with
  zero cross-DB JOINs; jobs stay on BullMQ. Owners: package `packages/bus`, slot `be.platform.event-bus`;
  [code/be/event-bus.md](../code/be/event-bus.md) BE-EVENT-BUS-3, -4, -6;
  [code/be/persistence.md](../code/be/persistence.md) BE-PERSISTENCE-11, -29.
- Recurring queue work runs on BullMQ `QueueSchedulerDefinition`s in the dedicated `worker` app (`<project>/<worker>`) or a
  `server` app declaring the `jobs` transport; periodic batch and maintenance work (including database job retention
  `cli queues prune`) runs as cluster-scheduled container jobs invoking the ops cli image (`<project>/cli`). Owners: R268;
  [code/be/background.md](../code/be/background.md) BE-BACKGROUND-1, [code/be/jobs.md](../code/be/jobs.md) BE-JOBS-6,
  [code/be/queues.md](../code/be/queues.md) BE-QUEUES-3.
- Jobs and projections keep their tables in db migrations. Owners: slots `be.platform.jobs`, `be.projections`.
- A reactor is `features/reactors/<reactor>/transport/message/<event>.consumer.ts`, its message module
  and an `application/` of plain CQRS, the consumer dispatching one command and the reactor's own domain service doing the
  work; only the transport is `@starci/bus`. Owners: R153;
  [code/be/reactors.md](../code/be/reactors.md) BE-REACTORS-1.
- Saga and projection: the pattern topics ([saga.md](../code/be/saga.md), [projections.md](../code/be/projections.md))
  describe each one, and `app add saga|projection` generates them ([README.md](../../README.md): verb groups;
  `starci explain` lists what is built).

## Infrastructure the project runs

- `.starcistacks/` stays the app's own units `<env>/<stack>` ([stacks.md](stacks.md) PROJECT-STACKS-1): it admits the Swarm infra tree for a prod unit, the compose infra tree for a dev
  unit and, for a unit that declares `deploy.kind: k3s`, the k3s infra tree `<env>/<stack>/infra/k3s/` (the value files of its chart; see "Deploy targets"),
  no root `k8s/` or terraform tree. Owner: slot `app.starcistacks`; R10, R276, R372, R294. A dev unit is `docker-compose` with a `local`
  block, brought up by `starci app stack up --env dev/<stack> --execute` (PROJECT-STACKS-6; a bare `dev` names the unit when the app has one dev stack): the db container, the declared Redis and the other declared
  dependencies run from its compose file, the api and web natively. The `db:create`, `db:start` and `db:stop` scripts are not the way to start it.
- A self-hosted distribution lives outside it, at the repository root (owner decision 2026-12-10, "ok cook đi"): an app MAY add `charts/<chart>/`
  (one Helm 3 chart per app, published as an OCI artifact), `deploy/k3s/` (the one install script) and `terraform/` (the vendor's own infrastructure and
  customer examples), with k3s as the reference runtime, so a customer runs its own copy and the vendor holds no customer data. The chart maps the env var
  names and images `.starcistacks/application-stacks.yaml` and the key rosters of its environments (`.starcistacks/<env>/<stack>/runtime/env/KEYS.md`) declare and invents none. `starci app check` judges what the app
  tracks: `helm lint` and `helm template` piped to `kubeconform` per chart (a chart needing values keeps them in `charts/<chart>/ci/*.yaml`; a chart that declares dependencies is judged in a
  temporary copy after `helm dependency build` filled them from its tracked `Chart.lock`, the fetched `charts/*.tgz` staying untracked, and a failed fetch is
  `HFS_DIST_DEPS_FAILED`, offline or a broken lock), `terraform fmt -check` and
  `terraform validate` (`init -backend=false`) per root module, `shellcheck` over `deploy/k3s/*.sh`, and the drift of chart names and images from the
  declarations; a tool missing from a dev machine is a warning naming its install command, in CI an error, so an app that carries a distribution installs
  helm, kubeconform, terraform and shellcheck in its CI job. Owners: slots `app.dist-chart`, `app.deploy`, `app.dist-terraform`,
  `app.dist-terraform-state`; R453. Not built yet: the managed `ci.yml` does not render those install steps (the app adds them).
- The verbs are `app db new|plan|migrate|adopt|dump|post-cutover`, `app secret init --env dev/<stack>`, `stack prepare|doctor|up|status|logs|down|verify` for dev, `stack deploy|verify|rollback` for production, `stack render|deploy|verify|status|rollback` for a k3s environment, `docker build|up|down`.
  Owner: [README.md](../../README.md) (verb groups; `starci explain` lists what is built).

## Deploy targets

- A deploy is proved by what runs: every expected workload name and version is checked. Where a chart declares workloads, an empty
  readiness list proves nothing.
- The back end deploys to the Swarm stack; the database deploys through its own workflow. Owners: slots
  `app.ci-stack-deploy`, `app.ci-db`, `app.ci-images`.
- An app may declare, next to a Swarm stack such as `prod/saas`, a unit whose `runtime` is `k3s` and whose `deploy.kind` is `k3s`: a stack `control`
  that runs the vendor's own services (landing, admin, license, registry) on one k3s VPS as `environments.prod/control`, while the Swarm stack
  stays as it is, deployable on demand. The two are two stacks of one environment, not two environments. A k3s unit is a helm release, not a stack: `deploy.k3s` names the `namespace`, the
  `release` (default the namespace), the `chart` (a path from the repository root whose `Chart.yaml` exists), the `values` files (each below
  `.starcistacks/<env>/<stack>/infra/k3s/`, each existing), the atomic `timeoutSeconds` (default 600), the `kubeconfig` on the server (default
  `/etc/rancher/k3s/k3s.yaml`), `sudo`, and `secrets`: Kubernetes Secrets made from the keys of sealed members. `deploy.remote` is optional: declared, it names the server
  exactly as a Swarm environment does (`sealed` holds VPS_HOST, VPS_USER, privateKey and knownHosts); left out, the release is rolled by hand on the
  server and the verbs that reach a server refuse (`STACK_K3S_NO_REMOTE`). `deploy.auto: true` makes CI
  deploy it from a release tag inside the GitHub Environment `<env>-<stack>` (its deployment refs the tags `v*`), and R294 admits it only with
  `deploy.remote` and custody `environment` (never `ci-key`, which binds no Environment). `approval: reviewers` adds the Environment's required reviewers;
  `approval: none` (GitHub Free refuses required reviewers on a private repository) leaves the gate to who pushes the tag: see
  "A k3s release from CI" below. `deploy.dispatch: {actors: [<login>...]}` names who may deploy it (the k3s control gate: one actor list, `v*` tags): alone, it makes CI deploy it only by a
  manual run of k3s-deploy.yml on a release tag (inputs `environment`, `stack` and `tag`) started by one of those GitHub logins: no ci.yml job deploys it, a tag push only builds
  and pushes, and the first step of each job refuses another event, actor or tag. With `deploy.auto: true` beside it (owner 2026-12-20: a release reaches prod
  by itself, no human step), ci.yml also deploys every green release tag one of those logins pushed, after its preflight and the images, as an auto unit
  deploys; a tag another login pushed, or a re-run another login started, is refused before any secret is read. R294 judges it as it judges auto.
  `deploy.images` and `deploy.verify.http` read as they do there; the Swarm-only fields (`stack`, `volumes`, `secrets`, `environment`, `configs`, `passEnv`, `postDeploy`, `jobs`,
  `tasks`, `backup`, `notify`, `ingress`, `renamedFrom`, `dbUpgrade`) and `composeFiles` are refused: the chart and its values hold what they held.
  Owners: R294 (`STACKS_DEPLOY_CONFIG_INVALID`, and `STACKS_K3S_KIND_MISMATCH` when `runtime` and `deploy.kind` disagree),
  [`stack-deploy-config.mts`](../../packages/hfs/runtime/scripts/hfs/stack-deploy-config.mts) (`normalizeDeploy`); slot `app.starcistacks`.
- `starci app stack render|deploy|verify|status|rollback|rotate-login|run-command|preflight|build-args --env <k3s unit>` (and `connect|disconnect` for CI) are the only verbs of a k3s environment; any
  Swarm verb refuses it (`STACK_K3S_UNSUPPORTED`). `render` writes the helm values the deploy generates (`values.generated.json`: `images.<service>`,
  `image.repositoryPrefix` and `image.tag`, `registry`) and names the Namespace and Secrets it would apply; `deploy` (a dry run until `--execute`)
  applies them with `kubectl apply -f -` (the values go on stdin, never into an argument, a file or a line), ships the chart and the values as one archive
  and runs `helm upgrade --install --atomic --wait` on the server over the sealed SSH remote the Swarm verbs use, then verifies; `verify` runs the
  declared public journeys and checks that the release is `deployed` and every workload ready; `status` reports the release, its history and the
  readiness of its workloads; `rollback` runs `helm rollback` to `--release <revision>` or the revision before the current one (services come back,
  data never does). Owners: [`stack/k3s.mts`](../../packages/hfs/stack/k3s.mts), [`stack/cli.mts`](../../packages/hfs/stack/cli.mts). `build-args`
  prints the public build values of one published image (`--image <name>`), the step images.yml builds with, for a k3s release unit as for a Swarm
  one. `rotate-login --env <env>/<stack> --role <login> --secret <name> --keys <KEY1,KEY2> --db-service <statefulset> [--superuser postgres] [--rename]
  [--skip-restart] [--execute]` rotates one database login's password so that no person and no agent sees it (a dry run until `--execute`, which reaches the server
  over the same sealed or CI SSH remote). ONE remote `bash -s` script makes the password on the server (`openssl rand -hex 32`, else `/dev/urandom`), reads every named
  key of the Secret and rewrites its URL's login (scheme, host, path and query kept), sets the password with `ALTER ROLE` as the superuser over the database pod's local
  socket (`kubectl exec -i statefulset/<db> -- psql`, the statement on stdin from a shell builtin, statement logging off for the session), then patches all keys of the
  Secret at once. The password is never an argument, a file, an output line or a CI log line; the verb prints the role, the Secret, the key names and the restarted
  workloads. A URL that logs in as another role than `--role` is refused unless `--rename`. Afterwards every Deployment and StatefulSet of the namespace that reads the
  Secret (not the database) gets `rollout restart` and `rollout status`; `--skip-restart` leaves that to the operator. A role changed whose Secret could not be patched is
  said plainly and a second run makes a new password. The Secrets live in the cluster only, so nothing of this is in git. CI runs it as the operation `rotate-login` of the
  generated `k3s-deploy.yml` (inputs `role`, `secret`, `keys`, `db_service`, `rename`; the dispatch-actor guard and the `<env>-<stack>` GitHub Environment hold it like a
  deploy), kept equal to its managed template. Owner: [`stack/rotate-login.mts`](../../packages/hfs/stack/rotate-login.mts).
  `run-command --env <env>/<stack> --command <name> [--arg <key>=<value> ...] [--execute]` runs a one-shot command the app declares in
  `deploy.k3s.commands.<name>` (`{deployment, container?, argv, args?: {<key>: token|text}, stdin: generated-password, recipients: [age1...]}`, judged by R294) inside
  that Deployment by `kubectl exec -i`, with a password made on the server on its stdin, so that no person and no agent sees the password: it comes back only
  encrypted with age (ASCII armor) to the declared recipients, whose holders decrypt it with `age -d -i <identity file>`. The argv is fixed in the repository; only
  the declared arguments come from the caller, each checked against its kind (`token` `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`, `text` letters, marks, digits, single spaces
  and `. _ -`, at most 80) and passed as `--<key> <value>`, two argv entries, never a shell string; one `--arg` may hold several pairs (`username=a name=First Admin`).
  An undeclared command (`STACK_RUN_COMMAND_UNDECLARED`) or argument (`STACK_RUN_COMMAND_ARG`) is refused before any server is reached. ONE remote `bash -s`
  script first proves that age encrypts to every recipient and that the Deployment exists (else nothing runs; age runs as the deploy user, never root: one on PATH,
  else the pinned static release installed without sudo into `$HOME/.local/share/starci/bin`), makes a password of 32 letters and digits from
  `/dev/urandom`, pipes it to the command from the builtin `printf`, masks it in the command's output (which is then withheld), and only when the command
  exits 0 prints the armor; a failed command's password is dropped. The password is never an argument, an environment variable of the pod, a file, an output
  line or a CI log line, and never reaches the CI runner. CI runs it as the operation `run-command` of `k3s-deploy.yml` (inputs `command` and `args`, the same
  actor guard and Environment), which writes the armor into the job summary. Owner: [`stack/run-command.mts`](../../packages/hfs/stack/run-command.mts). `seed --env <env>/<stack> [--execute]` applies the seeds of the unit, which a deploy does too ([stacks.md](stacks.md) PROJECT-STACKS-12). Owner:
  [`stack/k3s-seed.mts`](../../packages/hfs/stack/k3s-seed.mts). Not yet built: a k3s environment has no release journal or backup verb, and the chart's own migration jobs are its only data step. Without
  `deploy.auto` a k3s release is rolled from a release tag by `stack deploy --tag v<version> --execute` or by hand on the server.
- **Preflight: a cluster that cannot take a release fails before anything is built.** `starci app stack preflight --env <env>/<stack> [--tag v<version> |
  --sha <commit> | --image <service>=<ref>...] [--execute]` (a dry run until `--execute`) changes nothing on the cluster but one short probe pod per declared probe,
  and checks, each a PASS or FAIL line with a named code: **tools** (`STACK_PREFLIGHT_TOOL`): helm and kubectl answer and reach the cluster as the deploy user
  reaches them (through passwordless `sudo -n` when `deploy.k3s.sudo`, else with the kubeconfig readable without sudo), and with `deploy.k3s.commands` age is on
  PATH or installable without sudo (run-command's pinned archive: x86_64, curl or wget, sha256sum, tar); **render** (`STACK_PREFLIGHT_RENDER`): `helm template` of
  the chart with the environment's value files and the generated values, run on the server from the same archive the deploy ships, hooks included (without a
  tag the images are a placeholder: a render pulls nothing); **sealed** (`STACK_PREFLIGHT_SEALED`): every key a Secret the deploy makes (`deploy.k3s.secrets`, the
  registry pull Secret) takes from its sealed member has a value (opened in memory, only key names reported); **secrets** (`STACK_PREFLIGHT_SECRET_MISSING`,
  `STACK_PREFLIGHT_SECRET_KEY_MISSING`): every Secret and key the rendered pod specs reference (env `secretKeyRef`, `envFrom` `secretRef`, `secret` and
  `projected` volumes, `imagePullSecrets`, init containers, helm hook Jobs, and an `optional: true` reference too, since the hook that reads it fails at the
  deploy, as NIVO's staff-seed reading `KEYCLOAK_BE_CLIENT_SECRET`/`KEYCLOAK_ADMIN_CLIENT_SECRET` did) is rendered by the chart, made by the deploy, or on the
  cluster, which is asked by a go-template that prints each Secret's name and the NAMES of its keys, so no value leaves the server; **probes**
  (`STACK_PREFLIGHT_PROBE`): each probe of `deploy.k3s.preflight` (`{image: <digest-pinned busybox-like image>, probes: [{name, url} | {name, tcp: host:port}]}`,
  at most 16, judged by R294) runs `wget` (2xx or 3xx) or `nc -z` in a `kubectl run --rm` pod of that image in the release namespace (`default` before the
  first deploy): declare only what exists before the deploy (an identity provider, a database outside the chart). Wiring: a release tag run of ci.yml gets one
  `preflight-<env>-<stack>` job per k3s unit a release deploys (`deploy.auto`, or `deploy.dispatch` actors; not a unit with approval reviewers, whose
  Environment would hold the images for a reviewer), calling `k3s-deploy.yml` with operation
  `preflight`; the images job needs every one (a skipped preflight on a non-release run lets it run, a failed one stops it), the verdict judges them (green on
  a release tag, idle otherwise; idle too for a unit pending its cutover, which a release does not contact, [stacks.md](stacks.md) PROJECT-STACKS-20), and CI_STANDARD (`preflightJobPrefix`) holds that shape. The deploy job of `k3s-deploy.yml` runs the preflight before
  `stack deploy`, and `preflight` is an operation of its own there; the actor guard of a `deploy.dispatch` unit admits the preflight on a release tag push by one
  of its actors (it deploys nothing), and the deploy too when the unit also declares `deploy.auto`. Owner: [`stack/preflight.mts`](../../packages/hfs/stack/preflight.mts); an app gets the wiring from the managed templates.
- **A k3s release from CI.** A k3s unit with `deploy.auto: true` deploys ONLY from a release tag `v*` on main (with `deploy.dispatch.actors` beside it, only from a tag one of those logins pushed). ci.yml gets a
  `deploy-<env>-<stack>` job after the green verdict and the images job (its images tagged `v<version>`, its charts published at that version); it calls the
  managed reusable `.github/workflows/k3s-deploy.yml` (slot `app.ci-k3s-deploy`, rendered while some k3s environment declares `deploy.auto` or `deploy.dispatch`), whose jobs
  bind the GitHub Environment `<env>-<stack>` of the unit (the workflow takes the inputs `environment`, one of dev, staging, prod, and `stack`; renaming a GitHub Environment drops its secrets, so they are set again by name): its deployment refs are the tags `v*`, its required reviewers (approval reviewers) approve the run before any step,
  and its one secret `SOPS_AGE_KEY` opens the sealed member `vps-ci` (the CI transport: `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `VPS_HOST`, `VPS_USER`, optional
  `VPS_PORT`). The deploy job runs `stack connect`, then `stack deploy --tag <tag> --rollback-on-fail --execute`: the chart and the value files are shipped
  to the server and `helm upgrade --install --atomic --wait` runs with `image.tag` = the tag (the chart's pre-upgrade hooks, its migrations, run inside
  it; a failed hook or a workload that never gets ready is rolled back by `--atomic`), then the release must be `deployed`, every Deployment and
  StatefulSet ready and every `deploy.verify.http` journey green; a check that fails after the upgrade runs `helm rollback` to the revision before it.
  A dispatch of k3s-deploy.yml from a release tag deploys or rolls back by hand. Nothing else passes through CI: the cluster pulls with its own pull
  Secret and the app's Secrets are made on the cluster by the owner (a `deploy.k3s.secrets` entry would open more members with the same key, so an
  environment that keeps its Secrets owner-made declares none). The runner must reach `VPS_HOST:VPS_PORT` over SSH (ci.runner decides where the jobs
  run). Owners: R294, R251 (`HFS_DEPLOY_WORKFLOW`), ci-standard (`deploy-` jobs call stack-deploy.yml or k3s-deploy.yml),
  [`stack/k3s.mts`](../../packages/hfs/stack/k3s.mts), [`sync/stack-images.mts`](../../packages/hfs/sync/stack-images.mts).
- **A chart's migration Job adopts a hand-built database.** A chart's migration hook runs the ops `cli` image (`<project>/cli`, built from `be/apps/cli`): `starci app db adopt
  --database <name> --db-url-env <N>_DB_URL --if-pending --execute`, then `starci app db migrate --database <name> --db-url-env <N>_DB_URL --execute`, with
  `STARCI_DB_ARMED=1`. A database whose chain was applied by hand (psql) has tables and no ledger; it declares
  `database.databases.<name>.adopt.appliedThrough: <stamp>` (the last migration applied), and the first adopt records every active migration through
  that stamp without running any, guarded by the tables the chain leaves (`DB_ADOPT_HISTORY_MISMATCH` otherwise; the hfs README's `db adopt`). Every
  later run finds the ledger and adopts nothing.
- **An installer backs up, measures and restores through the cli image, never through psql in its script (R250 `HFS_DEPLOY_NO_LOGIC`).** The ops `cli` image (`<project>/cli`) already
  holds the pinned starci CLI, `db/`, `hfs.json`, node and the PostgreSQL client (psql, pg_dump), so the three database verbs run there, from a Job or a pod of that image
  (`kubectl exec` needs a running pod: the hook Job has exited, so use a one-off pod or a Job of the same image with the same Secret). There is no `starci-db` binary:
  the command is `npx --no-install starci app db <verb>`, the one the image's CMD uses. The database URL comes from the variable the verb names (`--db-url-env DATABASE_URL`, as
  migrate; without it each declared database's own `<N>_DB_URL`), `--database <name>` picks one declared database, and a deployed database needs `STARCI_DB_ARMED=1` to restore.
  - `size`: `kubectl exec -n "$NS" "$POD" -- npx --no-install starci app db size --db-url-env DATABASE_URL --json` prints
    `{"verb":"db size","ok":true,"databases":[{"names":["core"],"database":"nivo","bytes":123}],"totalBytes":123}` (declared names that share one connection are one row, counted once);
    without `--json` the last line is `starci-db-result {...}` with the same fields. It replaces `psql -Atc 'select pg_database_size(...)'` of the disk-room check.
  - `dump`: `kubectl exec -n "$NS" "$POD" -- npx --no-install starci app db dump --db-url-env DATABASE_URL --passphrase-env NIVO_BACKUP_PASSPHRASE --out /backup`
    writes `<project>-<stamp>.starcidb` and its `.receipt.json` into `/backup` (a volume of the pod; `--out` must be outside the app folder). The passphrase is read from the
    environment of the pod (a Secret `valueFrom`), named by `--passphrase-env`, at least 12 characters; it is never an argument, never printed, never in the file or the receipt.
    The file is scrypt + AES-256-GCM in authenticated chunks (`db/dump-file.mts`): no age binary is needed, a wrong passphrase, a flipped bit and a truncation are all refused. It holds one pg_dump per
    physical database (owners, privileges, extensions, data; roles stay in the cluster) and the row counts to verify. Copy it out with `kubectl cp`.
  - `restore`: `kubectl exec -n "$NS" "$POD" -- npx --no-install starci app db restore /backup/<file>.starcidb --db-url-env DATABASE_URL --passphrase-env NIVO_BACKUP_PASSPHRASE [--replace] --execute`.
    Without `--execute` it is a dry run: the dump is decrypted and every hash checked, each target judged, nothing changed. A target must be the database the dump came from (the same declared
    names and the same PostgreSQL database) and must be empty (no relation anywhere, no schema but an empty `public`); otherwise it refuses `DB_RESTORE_WRONG_TARGET` or `DB_RESTORE_NOT_EMPTY`. `--replace` accepts both: inside the
    one transaction (`psql -1`, ON_ERROR_STOP) it drops every schema, publication and event trigger, then loads the dump, so a failed load rolls the drop back and leaves the target as it was. After the commit every table's row
    count is checked against the dump (`DB_RESTORE_VERIFY`). Stop the writers first (api, mcp scaled to zero): the check assumes nobody writes. Each physical database is its own transaction, all judged before the first is touched.
  - Exit codes and the last line: `0` done (or the dry run is acceptable), `1` failed (`DB_DUMP_CORRUPT`, `DB_RESTORE_FAILED`, `DB_RESTORE_VERIFY`), `2` refused (`DB_PASSPHRASE_MISSING`, `DB_PASSPHRASE_WEAK`,
    `DB_PASSPHRASE_WRONG`, `DB_DUMP_FORMAT`, `DB_DUMP_MISSING`, `DB_RESTORE_NOT_EMPTY`, `DB_RESTORE_WRONG_TARGET`), `3` not armed (`DB_NOT_ARMED`). The last stdout line of every run, a refusal included, is
    `starci-db-result {"verb":"db restore","ok":false,"code":"DB_RESTORE_NOT_EMPTY","exit":2}` (with `--json`, one JSON answer instead); the human message is on stderr. The verbs are `stack/`-free:
    `db/size.mts`, `db/dump-encrypted.mts`, `db/restore.mts`, `db/dump-file.mts`, specs `src/db-dump-restore.spec.mts` (a real PostgreSQL).
- Shared images and charts are public on ghcr.io; a project's own are private on registry.starci.org. The owner's rules, in his words:
  "image/chart chung lên ghcr, image/chart riêng từng dự án như [một app] lên registry.starci.org", "nằm trong charts của starci-harness cả nhé
  cả pg, redis,...", and "dùng image họ lun nếu ok. và wrap image họ lại".
  - **Which image.** An upstream image that works is used as is, pinned by digest in [stack/pins.yaml](../stack/pins.yaml), with no
    `images/` folder (the official redis, qdrant/qdrant, Keycloak, Rancher). When something must be added, the image is a wrap: `FROM` the
    upstream digest plus only what is missing (`postgresql`: the official postgres plus pgvector and pgmq). A source build is the last resort,
    its reason written down (`minio`, `mc`: MinIO publishes no community images). Owner: [images/README.md](../../images/README.md); the kinds
    and folders are held by `service-images.spec.mts`.
  - **Where a shared chart lives.** Every chart more than one project uses (the backing components postgresql, redis, minio, qdrant; the
    generic `service` and `job`; the addons a host runs on k8s such as keycloak, rancher, oauth2-proxy and debezium-server) lives only in the
    harness `charts/` folder, Bitnami-style on the Bitnami `common` library, one replica, credentials from an existing Secret only and never a
    generated password ([charts/README.md](../../charts/README.md)). An app repository keeps only its own charts (an umbrella such as a
    product's os chart), which consume the shared ones as OCI dependencies.
  - **Where it is published.** The shared images (`ghcr.io/starci183/<name>`) and charts (`oci://ghcr.io/starci183/charts/<name>`) are
    published by their own workflows and are PUBLIC, so a customer server pulls them with no credential; their pins point there. Everything
    one project builds (its app images including `<project>/<worker>` and `<project>/cli`, its db and storage images, its own charts) goes to `registry.starci.org/<project>/...`
    (images `registry.starci.org/<project>/<app>`, charts `oci://registry.starci.org/<project>/charts/<chart>`), a namespace of its own
    with its own robot accounts, and stays PRIVATE. A project declares it in `images.registry` (`host: registry.starci.org`,
    `namespace: <project>`, `visibility: private`). Known gap: with `images.registry` absent the generated workflows still default to
    ghcr.io and R294 does not refuse that; the registry.starci.org default is not built ([../harness/host-config.md](../harness/host-config.md)).
- The images of an app come from one registry: the top-level `images.registry` of `application-stacks.yaml` (`host`, `namespace`, `visibility`,
  `pushSecret`, `pullSecret`, `mirrorGhcr`), and ghcr.io when it is absent. With a `namespace` an image is `<host>/<namespace>/<app>` (an app `shop`:
  `registry.starci.org/shop/api`); on ghcr.io it stays `ghcr.io/<owner>/<project>-<app>`. `pushSecret` names the two GitHub secrets CI logs in with
  (`username`, `password`: names only; required for a host other than ghcr.io, whose default login is the actor and the workflow token);
  `pullSecret` names the Kubernetes Secret a k3s deploy makes for the cluster to pull with and the sealed member and keys it is made from;
  `mirrorGhcr: true` also pushes every image to ghcr.io. The generated `images.yml` (and `stack-deploy.yml` where one exists) read it, so the login, the repository
  and the immutable-reference check follow it; `stack build` names the images by it. Owners: R294 (`STACKS_IMAGES_REGISTRY_INVALID`),
  [`stack-images-registry.mts`](../../packages/hfs/runtime/scripts/hfs/stack-images-registry.mts), slots `app.ci-images`, `app.ci-stack-deploy`.
- A stack image no Swarm service runs is a job image: the top-level `images.jobs` of `application-stacks.yaml` lists its name, its
  `.starcistacks/images/<name>/Dockerfile` (every FROM digest-pinned, R374) holds what a non-backend helper Helm Job needs (such as `static-assets`; backend cluster jobs — `migrate`, `bootstrap`, `seed`, `queues prune`, `queues resume`, `data` — run the `<project>/cli` app image built from `be/apps/cli`),
  and the generated `images.yml` builds and publishes it to the registry above on every push and release tag like db and storage, without any `deploy.images`
  entry naming it (one may: R399 reads a listed name as a stack image). R294 refuses a malformed, duplicated, `db`, `storage` or side-app name and a missing
  Dockerfile (`STACKS_IMAGE_JOB_INVALID`). Owners: [`stack-images-registry.mts`](../../packages/hfs/runtime/scripts/hfs/stack-images-registry.mts)
  (`normalizeImageJobs`), [`sync/stack-images.mts`](../../packages/hfs/sync/stack-images.mts), slot `app.ci-images`.
- One app may publish several images: a `deploy.images` entry takes its own published name `image` (default its app), so the app's Dockerfile is built
  once per name with that entry's `buildArgs` (an app: `admin` built with `NEXT_PUBLIC_ADMIN_MODE=saas` for customers, `admin-control` with
  `NEXT_PUBLIC_ADMIN_MODE=control` for its own `control` stack). images.yml gets one matrix entry per name, `stack build-args --image <name>` prints
  its values, and the repository is `<host>/<namespace>/<image>`. R294 refuses an `image` equal to its app or to another image's app, and two services
  that publish one name with different build values. Owners: [`stack-deploy-config.mts`](../../packages/hfs/runtime/scripts/hfs/stack-deploy-config.mts),
  [`sync/stack-images.mts`](../../packages/hfs/sync/stack-images.mts).
- A release tag also publishes the app's Helm charts: the top-level `images.charts` lists `{path: charts/<name>, repository: oci://<host>/<namespace>/...}`,
  and the `chart` job of images.yml (after the images) packages each at the tag version (`helm package --version <v> --app-version <v>`, whatever
  Chart.yaml says), logs in with `images.registry.pushSecret` and runs `helm push`. Per-project images and charts go to the project's own registry
  (`registry.starci.org/<app>`), shared ones to `ghcr.io/starci183`. R294 refuses a path without Chart.yaml or a repository off the registry's host and
  namespace (`STACKS_IMAGE_CHART_INVALID`). Owners: [`stack-images-registry.mts`](../../packages/hfs/runtime/scripts/hfs/stack-images-registry.mts)
  (`normalizeImageCharts`), slot `app.ci-images`.
- `stack-deploy.yml` is rendered only while some unit runs docker-swarm (slot `app.ci-stack-deploy`, `managedWhen: [swarm]`); an app whose
  units are all k3s has none, and `starci app check` asks for a stale copy to be deleted. ci.yml's header and verdict say what a release tag does as
  rendered: images tagged, charts published, and a deploy for each unit with `deploy.auto` (a Swarm one through stack-deploy.yml, a k3s one
  through k3s-deploy.yml, after a reviewer approves).
- A front end may be hosted without its own image; back-end images stay required. Owner: slot `repo.app-image`.

## What CI runs

- No browser journey and no test world in CI: both are allowed and run only on request, on a local machine (R12, R212). Owners:
  slots `app.browser`, `app.browser-config` (opt-in).
- Boot is proved by compiling the real AppModule graph with doubles, once a scan of the same graph found no provider ring,
  and each async pattern by its proof lane. Owners: R272, R401, R155; [code/be/test.md](../code/be/test.md) BE-TEST-12,
  [code/be/injection.md](../code/be/injection.md) BE-INJECTION-5.
- Integration specs run against the local db service; contract specs are
  optional. An app may also carry e2e flows, `src/tests/e2e/<flow>/*.e2e-spec.ts`, that boot the full app(s) through
  `useTestWorld({ apps })` on that same db service (what separates an e2e flow from an integration spec is
  [code/be/test.md](../code/be/test.md) BE-TEST-12). All three run only on request, on a local machine, in no workflow
  (R12; [cicd.md](cicd.md) "Triggers and what runs"), and an e2e flow never stands in for the wiring proof. Owners:
  slots `be.tests.integration`, `be.tests.e2e`, `be.tests.contract`; R212, R272.
- CI lints the db migrations; no database type is generated. Owner: slot `app.ci`.

## Work and custody

- `.starciwork/` admits only `.gitignore`, an optional `workspace.yaml`, brand records and the product's concepts, and no
  per-feature documents ([work.md](work.md) PROJECT-WORK-7). Owners: R212; slot `app.starciwork`.
- No secret material outside the sealed members. Owner: R220; custody itself is [stacks.md](stacks.md).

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

[README.md](README.md), [stacks.md](stacks.md).
