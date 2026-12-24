# Monitoring: one shared stack per server, an opt-in per unit

A managed VPS runs one harness-owned monitoring stack, `starci-monitor`, beside the app stacks, the way it runs the Swarm UI and the edge
proxy ([harness/managed-vps.md](../harness/managed-vps.md)). An app unit opts in to it with `environments.<env>/<stack>.monitoring` of its
`.starcistacks/application-stacks.yaml`. Without the block, an app renders and deploys exactly as it did before (PROJECT-STACKS-17 in
[stacks.md](stacks.md)). The harness owns the components and their shape. An app owns only which of its services expose what.

## PROJECT-MONITORING-1 One stack per server, every component a toggle

`starci vps monitor up <id>` deploys the stack from `infra/vps/monitor/components.yaml`. Each component has its own entry:

- its `default` (whether it runs when nothing else is said);
- its image, pinned by `repo:tag@sha256` in [stack/pins.yaml](../stack/pins.yaml);
- its limits and reservations, so monitoring cannot starve the apps;
- its own `update_config` (`failure_action: rollback`) and `rollback_config` (`failure_action: pause`, the only other value Docker takes there);
- its retention.

A server's file (`.config/vps/servers/<id>.yaml`, gitignored) turns components on or off with `monitor: {components: {tempo: true, cadvisor: false}}`. `--with <component>` and
`--without <component>` change one run. The plan refuses a component whose `requires` are off (`VPS_MONITOR_REQUIRES`).

The stack file and the config files are built from the components that run. Each component adds its own pieces:

- `scrape`: its Prometheus jobs;
- `alerts`: its alert groups;
- `datasources`: its Grafana datasources;
- `dashboards`: the dashboards it feeds;
- `alloy`: its Alloy pipeline.

So a component that is off leaves nothing behind. Every config and secret is named by the hash of its content, so a change makes a new one
and a rollback still finds the old one. `docker stack deploy --prune` removes a component that was turned off. The plan prints the memory
budget of exactly what runs.

| component | default | purpose | memory limit | why on or off by default |
|---|---|---|---|---|
| socket-proxy | on | the read-only Docker API (GET only) that Prometheus, Alloy and cAdvisor use to discover containers | 32M | every discovery reads it, and only it holds the socket |
| prometheus | on | the metrics store and the alert rules; Swarm discovery of the opted-in services, of every task Swarm wants running, and of the edge Traefik | 2048M | the core; retention 30d or 200GB (the ingest's installs' series live here too) |
| alertmanager | on | sends each app's alerts to that app's own Telegram bot (PROJECT-MONITORING-5) | 96M | an alert nobody receives is no alert |
| monitor-bot | on when an app has a bot ready (`alert-bots`) | the two-way Telegram bot of each app: commands, alerts with buttons, the daily report (PROJECT-MONITORING-6) | 96M | nothing to poll without a bot |
| grafana | on | dashboards (host, stacks and services, logs) and datasources as code, behind the server's door with its own login | 256M | the one place the owner reads the server |
| node-exporter | on, global | host metrics | 64M | the host dashboard and host alerts read it |
| cadvisor | on, global | container metrics by stack and service | 192M | the services dashboard and service alerts read it |
| loki | on | the log store, filesystem, the compactor deleting what is older than the retention | 1024M | the logs view; retention 168h (7 days), an ingest app's streams their own (720h) |
| alloy | on | collects logs by stack and service; is also the OTLP receiver once Tempo is on | 256M | without it no log reaches Loki |
| blackbox | off | HTTP, TLS and uptime probes of `monitoring.probes`, with ProbeFailed (2 minutes) and CertificateExpiresSoon (under 14 days) alerts | 48M | it probes the public names from inside the server, so it only proves the name answers; turn it on for uptime and certificate alerts |
| tempo | off | the trace store; Alloy forwards OTLP to it | 384M | no app emits traces until it adds an OpenTelemetry SDK; retention 72h |
| pyroscope | off | continuous profiling | 384M | needs an SDK in the app and costs memory; retention 168h |
| consul | off | one Consul server and its UI behind the door | 128M | see "Consul" below |
| uptime-kuma | off | a status page | 192M | blackbox and Grafana already cover the same monitoring |
| ingest | off | the public door of customer installs' pushes: checks each Bearer token at its app's verify URL (PROJECT-MONITORING-7) | 64M | only the shared monitor whose edge routes `ingest.<monitor zone>` to it |
| ingest-metrics | off | vmagent: the installs' remote write, the verified instance label appended, on to Prometheus's receiver (on only with it) | 256M | with the ingest |
| ingest-logs | off | Alloy: the installs' Loki pushes, the instance label from the verified tenant, capped per instance, PII safety net | 256M | with the ingest |
| glitchtip, glitchtip-worker, glitchtip-postgres, glitchtip-redis | off | Sentry-compatible error tracking, with its own Postgres and Redis (never an app's) | 512M + 384M + 256M + 64M = 1216M | the heaviest add-on; run it only on a server with room |

**Memory budget of the defaults:** about 3.9 GB of limits (3968 MB) and 808 MB of reservations; CPU limits add up to 2.9 (the monitor bot adds
96 MB, 48 MB and 0.2 on a server where an app has a bot ready). The limits are the
most the stack can take, and it usually uses far less. The ingest adds 576 MB of limits, 144 MB of reservations and 1.5 CPU. With every optional component on, the limits add up to about 6.8 GB (6992 MB), reservations 1816 MB, CPU limits 6.9.

## PROJECT-MONITORING-2 A unit opts in

```yaml
environments:
  prod/app:
    monitoring:
      metrics:                       # services that serve Prometheus metrics (path defaults to /metrics)
        - {service: api, port: 3001, path: /metrics}
      logs: true                     # default true: the collector keeps the stdout of every service but the logPush ones
      logPush: [api]                 # services that push their own lines to Loki (BE-LOGGING-1); their stdout is not collected
      probes: [https://example.org/health]   # blackbox targets; absent: https://<host>/ of every ingress host; false: none
      exporters:                     # one per backing service
        - {kind: postgres, user: monitor, password: {member: db, key: DB_MONITOR_PASSWORD}}   # service defaults to the backing postgres
        - {kind: redis, service: redis}
        - {kind: minio, service: storage}
        - {kind: qdrant, service: qdrant}
        - {kind: kafka-connect, service: connect}   # the JMX exporter agent built into its image, :9404
        - {kind: ingress, service: ingress, port: 2019}   # Caddy's admin metrics or Traefik's metrics entrypoint
      traces: true                   # true: every metrics service; or a list of services
      profiles: [api]
      alerts: {telegram: {member: alerts, owner: "@owner_username"}}   # this environment's own alert bot (PROJECT-MONITORING-5); absent: its alerts are held
      # network: starci-monitor      # default; the server's `monitor.network`
```

`starci app stack render` (and so deploy) turns the block into the following:

- every scraped service gets `starci.monitor.scrape|port|path|stack` deploy labels and joins the external `network`. This applies to `metrics`
  and to the native exporters (minio, qdrant, kafka-connect, ingress). A minio service also gets `MINIO_PROMETHEUS_AUTH_TYPE=public`, so its
  metrics are open on the private network only;
- a `postgres` or `redis` exporter becomes a sidecar service named `<service>-<kind>-exporter`. It uses a pinned image, the target's networks
  and placement plus the monitoring network, scrape labels, limits and a rollback rollout. The postgres password is the sealed key, mounted
  as a Swarm secret (`DATA_SOURCE_PASS_FILE`). A redis password is not supported yet;
- the probe URLs become `starci.monitor.probe.<n>` labels on one carrier: the own ingress component, else the first shared-edge route's
  service, else the first metrics service. At most 10 URLs;
- the traced and profiled services get `OTEL_EXPORTER_OTLP_ENDPOINT=http://starci-monitor_alloy:4318`, `OTEL_SERVICE_NAME`,
  `PYROSCOPE_SERVER_ADDRESS` and `PYROSCOPE_APPLICATION_NAME`, and join the network;
- with `logs`, every service of the stack but the `logPush` ones gets the container label `starci.monitor.logs=true`, which Alloy keeps
  containers by;
- a `logPush` service gets `LOKI_URL=http://starci-monitor_loki:3100`, `LOKI_APP` (the stack), `LOKI_ENV` and `LOKI_SERVICE` (its swarm
  name, `<stack>_<service>`), and joins the network. Its Winston adapter (contexts/code/be/logging.md BE-LOGGING-1) pushes the same JSON
  line it writes to stdout, labelled `stack`, `service`, `env`, `level` and `event`, so the logs dashboard and the bot read it like a
  collected line. Each service reaches Loki one way, never both: a service moves to `logPush` once its back end carries the adapter
  (R40 `log-push` refuses the declaration otherwise). Loki sits on the monitoring network as well as the stack's internal one for these
  pushes; it keeps no auth there (`auth_enabled: false`), the network being private to the server's stacks.

The labels are generic and name no app's business. The schema is `$defs.environment.monitoring` of
`packages/hfs/runtime/modules/schemas/application-stacks.schema.yaml`. `HFS_STACKS_SHAPE` checks it against the rendered model
(`runtime/scripts/hfs/rules/stacks-monitoring.mts`), and the render refuses the same problems with `STACKS_DEPLOY_CONFIG_INVALID`.
A docker-compose environment declares no monitoring block.

## PROJECT-MONITORING-3 Doors, credentials and alerts

- **Grafana's URL** is `https://grafana-<id>.starci.org`: `components.yaml` `grafana.door.subdomain` under infra/vps/policy.yaml `ingress.domain`.
  The owner opens it once with `starci vps domain add <id> grafana-<id> --to starci-monitor_grafana:3000 --execute`, through the server's
  tunnel or its Traefik. On an edge server, the stack file already carries the same Traefik labels, so a redeploy keeps the route. Grafana
  keeps its own login: anonymous access, sign-up and basic auth are off. Put a Cloudflare Access application in front of it, as for the UI.
  Consul (`consul-<id>`), Uptime Kuma (`status-<id>`) and GlitchTip (`errors-<id>`) answer the same way when they are on.
- **Secrets are sealed only.** The Grafana admin password and GlitchTip's database password and secret key are generated on the first
  `monitor up --execute` and sealed to the owner key in `.config/vps/servers/<id>.enc.yaml` (`monitorGrafanaAdminPassword`,
  `monitorGlitchtipDbPassword`, `monitorGlitchtipSecretKey`). `sops -d` shows them to the owner. Each reaches the server only on the step's
  stdin and becomes a Swarm secret named by its hash. The containers read them by file (`GF_SECURITY_ADMIN_PASSWORD__FILE`,
  `bot_token_file`, `POSTGRES_PASSWORD_FILE`). Grafana reads its admin password only when its database is first made; to rotate it later,
  use `grafana cli admin reset-admin-password` in the container.
- **Alerts go to each app's own bot**, never the harness bot of .config.example/telegram.yaml (PROJECT-MONITORING-5).
- **The rules are generic** (`infra/vps/monitor/alerts.yml` and each component's `alerts`); a rule whose metric no target serves stays silent:
  - TargetDown; ServiceReplicasBelowDesired (a task Swarm wants running that does not run, 5 minutes; the `swarm-tasks` job keeps one series
    per such task by scraping only Prometheus's own one-series federate answer and dropping every sample); ServiceRestarting (more than 3 new
    containers in 15 minutes); ServiceMemoryNearLimit;
  - HostDiskFull and HostMemoryLow at infra/vps/policy.yaml `health.diskAlertPercent` and `memoryAlertPercent`; HostCpuBusy;
  - PostgresDown, PostgresConnectionsNearMax (80% of max_connections) and PostgresSlowQueries (mean over 1s; only where the exporter collects
    pg_stat_statements, which the sidecar does not turn on yet), RedisDown and RedisMemoryNearMax (90% of maxmemory), from the exporter sidecars;
  - EdgeErrorRate: over 2% 5xx for one edge service for 5 minutes, once it serves more than 3 requests a minute. The edge Traefik serves its
    metrics on an entrypoint `:8082` published on no port; Prometheus joins the edge network and scrapes `tasks.<edge stack>_proxy:8082`. A
    running edge picks the entrypoint up on its next `starci vps edge up`;
  - with blackbox: ProbeFailed (2 minutes) and CertificateExpiresSoon (under 14 days).

## PROJECT-MONITORING-4 Dev parity

`starci vps monitor up --local --execute` runs the same components on this machine's swarm: `docker swarm init` first, and the scripts
run in Git for Windows' bash. Differences from a server:

- the doors are published on `localPort` (Grafana on `http://localhost:3300`), and the `edge` network is left out;
- no alert is sent: Alertmanager routes everything to `held`;
- the generated secrets are sealed in `.config/vps/servers/local.enc.yaml`.

## PROJECT-MONITORING-5 Each app's own alert bot

A server's monitor bot is not the harness bot: it is set up per project in `.starcistacks`. The harness bot
(.config.example/telegram.yaml) carries the owner's questions; it never carries a server's alerts.

```yaml
environments:
  prod/app:
    monitoring:
      alerts:
        telegram:
          member: alerts             # .starcistacks/production/secrets/alerts.enc.yaml: ALERTS_TELEGRAM_BOT_TOKEN
          owner: "@owner_username"   # the owner's Telegram username, plain config
```

- **The owner configures two things, and finds no chat id.** The bot token, sealed in the member like every member of the environment (its
  server, backup and CI recipients), and his Telegram username, plain config (`@name`: 5 to 32 letters, digits and underscores, a letter
  first). The Bot API cannot message a user by username, and a bot reaches a user only after he wrote to it, so the chat id is the harness's
  to learn: the server's monitor bot learns it from the owner's first message (PROJECT-MONITORING-6 "The owner's chat").
- **`starci app alerts setup --env <env> [--owner @name] [--token]`** is the one step. It writes `member` (the declared one, else `alerts`) and
  `owner` into `monitoring.alerts.telegram`, keeping every other line of the file as written. When the member holds no
  ALERTS_TELEGRAM_BOT_TOKEN (or with `--token`), it asks the token at a masked prompt (a redirected stdin gives it), checks it with getMe
  and seals it with `starci app secret set`. It ends with the owner's step, `Mở bot @<bot> và bấm Start`. Which keys the member holds is read
  from its plain sops key names, so the username path opens nothing and works when the member is sealed only to the server and CI keys
  (the bot is then named without its username).
- **Legacy: a sealed chat.** A member that holds `ALERTS_TELEGRAM_CHAT_ID` still names the chat itself, and wins over `owner`.
  `starci app alerts discover-chat --env <env> [--chat <id>]` seals it from the bot's updates; it needs an identity here that opens the member.
- **The routes.** `vps monitor up <id>` reads the apps of the server's `projects`: their checkouts registered with this harness, or
  `--app <dir>`. An environment whose `deploy.remote.serverRecipient` is this server's key (packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml), whose member holds the
  token (read from the sops envelope's plain key names) and that names its `owner` (or seals the chat) has a bot ready. A bot known by its
  owner alone is routed through the monitor bot, which learns the chat; with the monitor bot off on that server it is held by name
  (`routableAlerts`). Alertmanager sends an alert carrying an app's `stack` label to
  that environment's bot; a host alert (no stack label: disk, memory, CPU, the edge) to one bot of every app, each once (`continue`);
  everything else to the null receiver `held`.
- **No value leaves the sealed files on this machine.** The plan ships each member's ciphertext to the server, whose own key
  (`/root/.config/sops/age/keys.txt`, `starci app secret server-key`) opens it there with `sops`: the token becomes a swarm secret named by its
  hash and read by file (`bot_token_file`); a sealed chat id fills `alertmanager.yml` (or the monitor bot's config) from its template, whose
  config is named by the filled file's hash, and an environment without one gets `null` there. A server without sops or its key stops the
  step, naming which.
- **Held, never refused.** With no bot ready, the stack still comes up with every alert behind `held`, and the run prints one line naming
  each app (or environment) that lacks a bot and why. `starci host doctor --host <name>` reports the same as `monitor.alert-bots`, a warning.
  A later `monitor up` with a bot rewires the receiver. A missing chat id never holds an environment that names its owner.

## PROJECT-MONITORING-6 The monitor bot: commands and alerts with buttons

The `monitor-bot` component is one Node process for every app bot of the server. It runs on the pinned node
image (`monitor-bot-node` in [stack/pins.yaml](../stack/pins.yaml)). Its code is the CLI's own `cli/src/core/infra/monitor-bot`, compiled
by the CLI build and shipped as swarm configs mounted under `/app`. It uses Node's built-ins only, so no image is built and no package
is installed. It runs read-only as uid 1000 and stops first on an update, because two pollers of one token conflict.

- **When it runs.** Its default is `alert-bots`: `vps monitor up` turns it on when an app on the server has a bot ready
  (PROJECT-MONITORING-5). The server file's `monitor.components` or `--with/--without monitor-bot` overrides that. `host up` never forces it
  on. In infra/roles.yaml, `monitor.bot` is off by default; with `+monitor.bot`, host doctor judges it on a machine.
- **Two ways.**
  - It long-polls each app's bot, with no public webhook. Bots that share a token are polled once. A second project on the same token
    posts its alerts but answers no command.
  - With the bot on, each Alertmanager receiver is a webhook to the bot's slot (`http://monitor-bot:9095/alert/<slot>`) instead of a
    telegram_config. The routes stay the same: an app's alerts go to its environment's bot, and a host alert goes to one bot of every app,
    once. The grouping is also the same: one message per group, repeated at most every `repeat_interval`. The bot posts each group with
    its buttons. If Telegram refuses the message, the bot answers 500 and Alertmanager retries.
- **The owner's chat.** An environment that names its `owner` and seals no chat has its chat learned here (`monitor-bot/owners.ts`):
  - When a user whose username matches the owner, case-insensitively, writes to the bot in a private chat (/start or any message), the bot
    takes that chat for every environment of that owner on the bot whose chat is not known yet. A backlog counts: he may press Start before
    the bot runs, since Telegram keeps an update 24 hours. Any other user, a group, or the owner's username in a group learns nothing.
  - It answers `✅ Đã kết nối cảnh báo cho <app> <env>`, then posts the alerts that waited for him, oldest first. Until then an
    environment's notifications wait in memory, at most 50 (`QUEUE_LIMIT`, the oldest dropped and counted in a note); the webhook answers 200,
    so Alertmanager does not retry them, and a restart drops them while a firing alert is sent again at its `repeat_interval`.
  - The learned chats persist in `/home/node/owner-chats.json` on the bot's volume `monitor-bot-data` (mounted on the image's /home/node,
    owned by uid 1000, so the read-only container writes it), written whole and renamed; a restart or a redeploy keeps them.
  - A learned chat is pinned: a later private chat under the same username is ignored, since a username can change hands. A changed `owner`
    in the config drops the old chat until the new owner writes. A sealed `ALERTS_TELEGRAM_CHAT_ID` always wins and is never relearned.
  - Known gap: a project that shares another project's token posts but polls nothing, so it learns no chat; it seals its chat (legacy).
- **Who it answers.**
  - It answers only the owner chat of an environment (the sealed or the learned one) and ignores every other chat.
  - A write (`/silence`, or the silence button under an alert) needs an admin: a user id in the member's optional
    `ALERTS_TELEGRAM_ADMIN_IDS` (a comma list, sealed with `starci app secret set --env <env> alerts ALERTS_TELEGRAM_ADMIN_IDS`). With no
    list, the admin is the owner chat's own user, in a private chat.
  - Each write is confirmed by a button pressed by an admin within 5 minutes. The confirmation lives in memory only. After a restart,
    messages older than 2 minutes are skipped, never replayed.
  - An app's silence always matches that app's own stacks. A host alert reaches every app, so no app's bot can silence it.
- **What it reads.** It reads Prometheus, Loki and Alertmanager on the stack's internal network, and the Docker API through the read-only
  socket proxy. Every app query carries a matcher on the app's stacks. So an app's bot shows its own services and a summary of the machine,
  never another app's services.
- **Commands.** Replies use Telegram's HTML mode: `<pre>` tables, ▓░ bars, ▁▂▃▅▇ sparklines, 🟢/⚠️/🔴/✅ status emojis. The copy is
  Vietnamese, with numbers written the Vietnamese way (1.234,5), and each reply fits one screen. Buttons under a reply choose the period
  or open a related command.

| command | reply |
|---|---|
| /status | per environment: the version (the image tag), uptime, p95 and 5xx over 1h at the edge; the machine's CPU, RAM and disk |
| /cpu [1h\|6h\|24h] | the machine's CPU with a bar and a sparkline over the period; the app's services using the most CPU |
| /ram [1h\|6h\|24h] | used/total, a bar, a sparkline, the alert threshold (infra/vps/policy.yaml `health.memoryAlertPercent`); the app's top services by memory |
| /disk | each file system: use, size, 7-day growth and the days until it is full at that pace; the alert threshold |
| /svc | each service of the app: replicas running of wanted, uptime, restarts over 24h, database connections (postgres exporter) |
| /logs &lt;svc&gt; [15m\|1h\|6h] | the newest 15 errors and warnings of one service from Loki, and the Grafana Explore link of the same query |
| /alerts | the app's (and the host's) open alerts, the silenced ones, and which fired over 24h |
| /silence &lt;name\|all&gt; &lt;30m..7d&gt; | a silence through Alertmanager, limited to the app's stacks; admin only, confirmed |
| /deploys | the latest update of each service of every environment of the app: its image tag, when, and the update state |
| /chart &lt;cpu\|ram\|disk\|5xx&gt; [1h\|6h\|24h\|7d] | a text sparkline with its low, high and last values (no Grafana image renderer runs in the stack, and the reply says so) |
| /help | the list |

- **Alerts.**
  - Each firing alert shows its severity and an emoji for its topic, its summary (which holds the value), and its `threshold` annotation
    (alerts.yml and the components' rules carry one).
  - It shows how long the alert has been firing. For a CPU or memory alert, it also shows the likely cause: the app's own top service.
  - The buttons are the related command, the chart and, for an app alert, a 1-hour silence.
  - A resolved alert follows with how long it lasted.
- **The daily report.** At 08:00 Asia/Ho_Chi_Minh (UTC+7, no daylight saving; monitor.ts `BOT_REPORT`), each chat gets one report per
  app: per environment, uptime (targets up), requests, 5xx and p95 at the edge, and the alerts that fired over 24h; for the machine, its
  CPU, RAM and disk, and the disk growth over 24h.
- **Owed.**
  - /chart as a PNG from Grafana's render API, once a renderer component exists.
  - The queue depth and the failed runs of /status and the report, once the apps expose metrics for them under one name.
  - The docker volume share of /disk (the socket proxy does not allow `/system/df`).
  - `/restart`.
  - The app's `monitoring.bot` opt-in: today the bot follows whether an app has a bot ready.

## PROJECT-MONITORING-7 Ingest from customer installs

The shared monitor also takes metrics and logs pushed by the installs of a registered app on its customers' servers. One entry of
`infra/vps/monitor/ingest.yaml` is an app's whole registration: its public `host`, its `verify` URL, the `header` the verify answer names the
instance in, the `label` every series and stream gets, and its caps. The code is `cli/src/core/infra/monitor-ingest.ts`.

Three components, off by default, each a toggle of the server file (`monitor.components`):

- **`ingest`** (nginx, the one public door). The server's edge routes the app's host to `<stack>_ingest:8080`, with no guard in front of it (the gateway is the
  auth); no command writes that route, so it is set on the edge by hand (`starci vps exec`). For each push it asks the app's verify URL through `auth_request`
  with the push's `Authorization`, plus `X-Ingest-Signal: metrics|logs` and `X-Original-URI`. A 200 naming an instance id
  (`[A-Za-z0-9_-]{1,64}`) lets the push through; a 401 or 403 is returned to the client; a 200 without a valid id is a 403. The answer is cached
  per token and signal (200 for 60 seconds, 401/403 for 10). Any other verify answer (a 404, a 5xx, a timeout, a host that does not resolve)
  falls back on the token's last answer, an expired 200 included while it stays in the cache (10 minutes unused), and with none the push gets a
  503 with `Retry-After: 30`, never a 500: the clients back off and retry. Each token is
  capped in requests per second and body size per signal. The client's own Authorization, `X-Scope-OrgID` and query string never pass.
- **`ingest-metrics`** (vmagent). It takes `POST /api/v1/write` with `extra_label=<label>=<verified id>`, queues on its volume and writes on
  to Prometheus, whose remote-write receiver is turned on only while this component runs (`appendCommand`). A series the client sent with
  `<label>` already carries it twice, and Prometheus refuses it as a duplicate label: a client cannot write another instance's series.
- **`ingest-logs`** (Alloy). It takes `POST /loki/api/v1/push` with the tenant `<app>.<verified id>`, drops the client's own `<label>`, sets
  it from the tenant, keeps only that app's tenants, caps each instance's lines per second (`logs.lines`, the rest dropped), drops a line that
  still holds an obvious token, e-mail or phone number (the install scrubs first, on its own server; this is a safety net), and pushes to
  Loki. Loki keeps the app's streams `logs.retention` (720h) with `retention_stream`; every other stream keeps its 168h. A line keeps the
  timestamp its client gave it (`use_incoming_timestamp`), inside Loki's bounds while the logs ingest runs: at most 24 hours old
  (`reject_old_samples_max_age`), at most 10 minutes ahead (`creation_grace_period`), and at most 30 minutes behind its stream's newest line
  (`unordered_writes`, `ingester.max_chunk_age: 1h`; the window Prometheus keeps for metrics, `out_of_order_time_window: 30m`). A line
  outside them is refused and the rest of the push stored.

Metrics and logs are separate pipelines with separate caps and retention. An install turns either off on its side; the app's verify URL may
refuse one signal of an instance (it sees `X-Ingest-Signal`) and keep the other.

Per app, Grafana gets the dashboard `<app>-instance` (variable `instance`: targets and pods up, CPU, memory, disk, API latency and 5xx
rate from the install's Traefik or `http_server_request_duration_seconds`, its logs), and Prometheus the rules `IngestInstanceSilent` (no
`up` sample for 10 minutes), `IngestPodCrashLooping` and `IngestDiskFull` (over 85%). They carry `stack: <alertStack>` when the app names
the stack its alert bot routes, else `ingest-<app>`, held behind the null receiver (Grafana only).

The contract an install follows:

| | |
|---|---|
| metrics | `POST https://<host>/api/v1/write`, Prometheus remote write 1.0 (snappy protobuf), body at most `metrics.body` |
| logs | `POST https://<host>/loki/api/v1/push`, Loki push (protobuf or JSON), body at most `logs.body` |
| auth | `Authorization: Bearer <push token>` on every request; nothing else identifies the install |
| must send | `up` of its scrapes (the silence alert and the dashboard read it); node-exporter, kube-state-metrics and its ingress metrics for the dashboard |
| must not send | `<label>` (a series carrying it is refused; a stream's value is replaced), any `__` label, `X-Scope-OrgID` (replaced) |
| timestamps | the client's own: a log line at most 24h old, 10m ahead, 30m behind its stream's newest line; a sample at most 30m out of order |
| answers | 204/200 stored, 401/403 the verify URL's refusal, 403 a verify 200 without a valid id, 413 too large, 429 over the rate (retry later), 503 with `Retry-After` the verify URL unreachable or answering otherwise (retry later), 404 another path or host |

## Consul

Consul is off by default. It is offered only for a workload outside Swarm or for use across several hosts. Swarm already does what Consul
would do on a single VPS:

- **Discovery**: its embedded DNS answers `<service>` (the VIP) and `tasks.<service>` (every task). The stack always uses the full swarm
  name (`<stack>_<component>`, `tasks.<stack>_<component>`) and every service sets `dns_search: ["."]`: a container inherits the host's
  resolv.conf, and a short name the embedded DNS does not answer is completed by the host's search domain, whose provider wildcard answers
  with the server's public IP.
- **Health**: it replaces a failing task by its healthcheck and rolls an update back by `update_config`.
- **Scraping**: Prometheus discovers Swarm natively (`dockerswarm_sd_configs`, the roles tasks, services and nodes), and so does Alloy
  (`discovery.docker` over the same socket proxy).

On one VPS, a Consul server would be a single-node raft with no HA, plus registration code that no part of the stack reads. The local
smoke test showed the opted-in services found, scraped and their logs kept without Consul (see the lane report of train 182).

When Consul is turned on, it is one server (`-bootstrap-expect=1`) with its UI behind the server's door with auth, and Prometheus scrapes
its own metrics. The app block has no Consul field.
