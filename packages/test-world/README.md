# @starci/test-world

The shared e2e library of every StarCi back end. It owns everything that touches infrastructure (the warm stack, the Nest boot, the shared fakes); a repository keeps its declaration, the entry its specs import and its repo-specific fakes, in the world slot that `be-test-topology` (`BE_TEST_TOPOLOGY`) defines:

```
be/src/tests/world/
  test-world.config.ts   the declaration (repo-owned): const world: TestWorldApi = defineTestWorld({ stack, stacks, fakes, ... }), exporting useTestWorld and useSandbox typed from it
  use-test-world.ts      the spec entry: export { useTestWorld, useSandbox } from "./test-world.config"
  global-setup.ts        export { default } from "@starci/test-world/global-setup"
  global-teardown.ts     export { default } from "@starci/test-world/global-teardown"
  fakes/<provider>/      repo-specific network-edge fakes (SaaS we do not operate, not shared by the library)
```

## Hard rule

Nothing in a spec reads or writes `process.env`, starts a container, imports `DataSource`, testcontainers or a migration, or uses skips or sleeps. The library is the only place allowed to do infrastructure. Everything in our own stack runs REAL (postgres, redis, minio, qdrant, kafka, Keycloak with its realm, the mailpit mail sink, Debezium Server, k3d); only external SaaS is faked, at the network edge. Stateless compute that needs special hardware (vLLM, self-hosted embedding) may be faked by protocol with a declared `fakedBy` and `reason`.

## The declaration

```ts
import { openaiCompatibleFake } from "@starci/test-world/fakes"
import { gatewayFake } from "./fakes/gateway"                 // a repo-specific fake (defineHttpFake) in be/src/tests/world/fakes/<provider>/
import { defineTestWorld } from "@starci/test-world"
import type { TestWorldApi } from "@starci/test-world"

const world: TestWorldApi = defineTestWorld({
    stack: ".starcistacks/dev",                       // relative to the app root (never be/); service list and image versions come from its compose files
    stacks: {
        postgresql: { connections: [{ name: "primary", seeds: [".starcistacks/dev/seeds/01.sql"] }], logicalReplication: true },   // logicalReplication only when stacks.debezium is declared
        keycloak: { realm: ".starcistacks/dev/infra/compose/realm-todo.json", clientId: "todo-api" },
        redis: {},
        minio: { buckets: ["uploads"] },
        qdrant: {},
        kafka: { topics: ["events"] },
        mail: {},                                          // the stack's mailpit (compose service `mail`): the real mail sink, one container per data slot
        nats: {},                                          // the stack's NATS (compose service `nats`) with JetStream, one container per data slot
        debezium: { connections: ["primary"] },            // Debezium Server (the pinned image): the slot's WAL to the slot's Redis streams, one container per data slot
        vllm: { fakedBy: "llm", reason: "needs a GPU" },   // selection only: no container, the protocol fake answers
    },
    k3d: { enable: true, images: { api: "Dockerfile" } },  // own images: built by content hash (src-<hash>), reused when the tag exists
    services: { billing: {} },                             // sibling services (our images from other repos), image pinned by the stack definition
    fakes: { gateway: gatewayFake(), llm: openaiCompatibleFake() },   // no smtp fake: the stack runs the mail sink real
    apps: {
        todo: { module: TodoApp, operations: TODO_OPERATIONS, options: (w) => ({ port: w.apps.todo.port, database: { name: "primary", url: new Secret(w.db.primary.url) }, /* every URL comes from w */ }) },
        worker: { module: WorkerApp, listen: false, options: (w) => ({ /* ... */ }) },
        shop: { module: ShopApp, rawBody: true, options: (w) => ({ /* ... */ }) },   // rawBody: created with Nest's rawBody, as a main.ts that verifies signed webhooks over the exact body
    },
    migrate: { module: runMigrations, options: (w) => ({ connections: [/* from w.db */] }) },   // the migrate step over the connection list `cli migrate run` reads: a function or a module exporting `bootstrap`
    identity: { register: "keycloak", signIn: (world, { email, password }) => /* the public door */ },
    modules: { base: (w) => [/* clock, logging, database module over w.db */] },              // base of { modules } specs
    sandbox: { base: () => [HttpModule.register({ isGlobal: true })] },                        // contract specs
})

export const useTestWorld: TestWorldApi["useTestWorld"] = world.useTestWorld
export const useSandbox: TestWorldApi["useSandbox"] = world.useSandbox
```

`w` (the wiring) carries every URL of the run, built before any app boots: `w.apps.<name>.{url,port}` (ports are reserved first, so apps that call each other know each other), `w.db.<conn>.{url,host,port,user,password,database,schema}`, `w.redis`, `w.minio`, `w.qdrant`, `w.kafka.{brokers,topic(name),group(name),clientId(name)}` (every topic, consumer group and client id of an app under test comes from here, so it is the slot's), `w.keycloak.{baseUrl,realm,issuer,tokenUrl,jwksUrl,clientId,clientSecret(client)}` (every confidential client of the realm file gets a secret generated per run; the file never carries one), `w.mail.{host,port,url,apiUrl}` (SMTP host and port the app sends to, through toxiproxy; `url` is `smtp://host:port`; `apiUrl` is the sink's HTTP API base, published directly), `w.nats.{host,port,url}` (`url` is `nats://host:port`, through toxiproxy), `w.debezium.{url,slotName,publicationName,streamPrefix,stream(table)}` (the slot's change-data-capture server: its management URL, its replication slot and publication, and the Redis stream a table's changes are written to), `w.fake.<name>.{url,port,values,endpoints,ca}`, `w.services`, `w.cluster`, `w.directory(name)`, `w.secret(label)`. A service the declaration does not run throws `TEST_WORLD_NOT_DECLARED` when read.

## The spec-facing API (frozen)

```ts
const world = useTestWorld({ apps: ["todo", "worker"] })   // or { todo: true }, or { modules: [(w) => CatalogModule.register({ isGlobal: true })] }
// a modules world may boot real peer apps beside its modules: { modules: [(w) => OrderApiModule.register({ isGlobal: true, url: w.apps.order.url })], apps: ["order"] }
```

| | |
|---|---|
| `world.apps.<name>.restart()` | stop and re-boot one app in the same world (same typed options, port, database, stack): proves state survives a process restart. |
| `world.apps.<name>.during(fn)` | the outage of an app as its peers see it: stop it, run `fn`, boot it again (same options and port), under the run's outage lock. |
| `world.applicationOrigin(app?)` | `scheme://host:port` of a booted app, for a correct `Origin` header. |
| `world.withRequest({ principal, locale?, plan?, ... }, (scope) => ...)` | modules mode: a REAL Nest request scope (cqrs `AsyncContext`: ContextId + registered request); `scope.commandBus/queryBus.execute`, `scope.resolve(Class)`; request-scoped providers read the values through `@Inject(REQUEST)`. |
| `world.apps.<name>.api` | `graphql(op, vars?, lang?)`, `read/mutate`, `get/post/put/delete` (Buffer body = raw bytes), `as(token)` / `bearing(token)`, `signIn`, `baseUrl`. `op` is a key of the app's `operations` registry or a document string. Refusals resolve as data (`errorCode`). |
| `world.db.<connection>` | the shared TypeORM `EntityManager` of the connection. |
| `world.fake.<name>` | `failNext({status,timeout,badSignature,truncateStream,times,match})`, `requests()`, `reset()` plus each fake's own methods (`mails()`, `settle()`, `replayWebhook()`, `delayWebhook()`, ...). |
| `world.infra.<svc>` | `latency(ms)`, `stall()`, `cut()`, `restore()`, `during(fn)` through toxiproxy (`stall()`: the service keeps accepting connections and says nothing, so the client's own timeout fires); `redis.size()`; `keycloak.rotateClientSecret(client)` (new secret on the real realm, so an app holding the old one is stale); `postgresql.connection(name).cut()/restore()/during(fn)` takes one connection's database down while the others serve; `debezium.cut()/restore()/during(fn)/restart()/drain()` (no latency or stall: nothing the app talks to goes through it; see "Change data capture"). |
| `world.keycloak` | `person(email, password)`, `token(email, password)` on the real realm; `events(personId)` (the user events the realm stored: LOGIN, LOGOUT, ...; the realm import enables events) and `sessions(personId)` (live sessions and the clients holding their tokens), read through the admin API. |
| `world.mail` | the real mail sink (`stacks.mail`): `messages(to?)` lists what the apps sent (oldest first; `to` matches To, Cc or Bcc), `read(id)` and `waitFor(to, { subject?, timeoutMs?, intervalMs? })` answer a whole message (`subject`, `text`, `html`, `from`, `to`, `cc`, `bcc`, `attachments`; `waitFor` the newest match), `clear()`, and the failure injection: `refuse("sender" \| "recipient" \| "authentication", { status = 550, probability = 100 })` makes the sink answer `MAIL FROM`, `RCPT TO` or `AUTH` with that SMTP code until `acceptAll()`. A silent server (a timeout) is `world.infra.mail.stall()`, a refused connection `world.infra.mail.cut()`, a slow one `world.infra.mail.latency(ms)`; the sink's chaos has no delay or connection-level trigger. |
| `world.buckets.<name>` | run-isolated MinIO/S3 bucket declared in `stacks.minio.buckets`: `{ endpoint, region, bucket, accessKeyId, secretAccessKey, forcePathStyle }`; stored name is `<namespace>-<name>`. |
| `world.cluster` | `pods(ns?)`, `namespaces()`, `createNamespace`, `deleteNamespace`, `apply`, `waitForPods` (this repository's namespaces only). |
| `world.services.<name>.api`, `world.http(url)` | REST clients. |
| `world.waitFor(label, check, opts?)`, `world.waitUntil(label, observe, ready, opts?)` | state pollers; no sleeps. |
| `world.signedInPerson(label)`, `world.registerPerson(label)`, `world.signIn(email, pw)`, `world.actAs(person, app?)`, `world.scratchDir(name)` | through the doors `identity` declares. |
| `world.commandBus`, `world.queryBus`, `world.resolve(token)`, `world.context` | `{ modules }` mode; `resolve` (and `scope.resolve`) takes any Nest token: a class, or the string or symbol a provider is bound to. |
| `world.interruptDatabase(fn, connection?)` | `infra.postgresql.during(fn)`, or `infra.postgresql.connection(name).during(fn)` with a connection. |
| `useSandbox({ provider, keys, module, client })` | contract layer: the real client against a provider sandbox; the library reads the keys and the contract spec fails, naming them, when one is absent. |

Inside a sandbox contract spec, `sandbox.request({ method: "GET" | "POST", url, headers?, form? })` makes one raw request and returns `{ status, headers, body }` without following redirects. Each sandbox handle keeps its own cookie jar, sends matching cookies on later calls, and exposes response headers including `location` and every `set-cookie`; `form` sends form-encoded POST fields.


GraphQL subscriptions: `world.apps.<name>.api.as(token).subscribe(operation, { variables })` opens a graphql-ws subscription (the caller's bearer goes in `connectionParams.authorization`) and resolves once the server acknowledged it; trigger the push afterwards, `await sub.next()` for the next frame, `sub.frames()` to prove nothing arrived, `await sub.close()` to release it.
## One warm stack for all repos

`starci test world up|down|status`. The globalSetup attaches to the stack or starts it, and the teardown of the last run removes the containers that hold data (toxiproxy, which holds none, stays). `up` keeps them for the runs that follow, until `down`. Containers are keyed by image (`starci-ts-<service>-<hash of image>`): two repositories on the same Postgres image share one container, another version gets its own, and a Postgres started with `logicalReplication` (image plus its arguments) is a container of its own beside the default one. Machine state lives in `~/.starci/test-stack` (registry with leases, cross-process lock).

Per-repository and per-slot isolation is enforced by the library from the namespace `<package>_<6 hex of the checkout path>_w<slot>`: Postgres databases `<ns>_<connection>` (or, for contexts that start as schemas of one database, `<ns>_<database>` with a schema and a login role `<ns>_<connection>` per context), a Keycloak realm `<ns>-<realm>`, a Redis DB index leased per namespace, MinIO buckets `<ns>-<name>`, Qdrant collection prefixes, a mail sink container, a NATS container and a Debezium Server container per slot (its replication slot and publication `<ns>_cdc`, its stream prefix `<ns.kebab>`), Kafka topic, consumer-group and client-id prefixes `<ns>.` and a Kafka broker listener per slot, k3d namespaces `<ns>-<name>`, toxiproxy proxies per run. Two repositories (or two checkouts of one) run e2e concurrently; two runs of the same checkout collide with `TEST_WORLD_NAMESPACE_BUSY`. Kafka is the ONE pinned image `apache/kafka:4.2.2@sha256:1213eb39...` (KRaft, no ZooKeeper; Redpanda, cp-kafka and undigested tags are refused) and always runs real; the broker has 8 slot listeners, each advertising its own toxiproxy port, so a slot's Kafka traffic flows only through its own proxy (8 concurrent slots machine-wide).

k3d: one cluster per k3s image plus a local registry with pull-through mirrors for vendor images; own images are built by content hash (Dockerfile + lockfile + COPY'd sources), reused when the tag exists, and garbage-collected keeping the last 3 `src-*` tags.

## Per run, per slot and per spec

The slots of a run are the workers the app declares: `tests: { integration: { workers: n }, e2e: { workers: n } }` in `.starcistacks/application-stacks.yaml` (an integer from 1 to 8 for each kind; absent is 1, a sequential run; a wrong shape is `TEST_WORLD_CONFIG_INVALID`). A run provisions N data slots, N = the most `workers` of the kinds its command line selects (`--selectProjects`), or `STARCI_TEST_WORLD_WORKERS=<n>` when it asks for them explicitly (`starci test integration|e2e --workers <n>`), at most the declaration's `workers` when it names a cap, so world spec files run in parallel: `@starci/jest-preset`'s world runner (the pinned pair) runs up to the kind's workers at once, each in its own process bound to one slot (`STARCI_TEST_WORLD_SLOT`), never two files on one slot, and a spec that declares `useTestWorld({ ..., exclusive: true })` (a latency budget, a soak, a load run) runs alone after the parallel batch of its kind. The state file publishes the workers of each kind (`workers`, additive to protocol 2). Jest's own `--maxWorkers` is not read: the harness sizes it for unit runs. A slot is a complete run of its own: its namespace and run token, databases, realm, Redis DB, prefixes, fakes host, proxies, run directory and outage lock. The state file (protocol 2) lists every slot; a state file of another protocol, or a process without a slot of the run, is `TEST_WORLD_PAIR_MISMATCH` (pin both packages together per canon-pins). The runner also holds the result cache of the integration and e2e kinds (`@starci/jest-preset` README "Result cache and slots"): a spec file whose inputs are unchanged since its last green run is not run, it is reported `cached`.

globalSetup, per slot: validate declaration, read the stack definition, start the slot's fakes host, attach the stack (provision the slot's namespace), start siblings, run `migrate`, apply `seeds`, snapshot the tables the migrate/seed step filled. Per spec file (`useTestWorld` `beforeAll`): reset (truncate every table except migration ledgers and seeded tables, delete non-imported realm users, flush the Redis DB, drop namespaces, reset fakes), reserve ports, build the wiring, `AppModule.register(options)`, listen, open the db handles. Teardown drops what every slot provisioned, and the last run out removes the shared containers that hold data unless `starci test world up` keeps them. A run whose process died (crash, killed jest) is reclaimed by the next attach through the same teardown: its lease records what it provisioned, so nothing of it is left behind.

## Outages and parallel spec files

Spec files of different slots share nothing but the warm containers (each slot has its own proxies), so an outage in one slot
never reaches another (Kafka included: each slot has its own broker listener and proxy). Within a slot an outage is serialized by the library itself: the slot's outage lock (in
the slot's run directory) is held SHARED by every world while it boots, around every test (`beforeEach`/`afterEach` that
`useTestWorld` registers) and while it stops, and EXCLUSIVELY by every outage call: `world.infra.<svc>.cut()`, `latency(ms)`
and `during(fn)` take it before they touch toxiproxy and keep it until `restore()` (or the world stops),
`keycloak.rotateClientSecret` keeps it until the world stops (a rotation is never undone). An outage therefore waits for the
tests other files are running, and their next tests wait for the outage to end; a waiting outage keeps new tests out, and an
outage spec gives its own shared hold up while it waits, so two outage specs never deadlock. A spec cannot forget the lock: the
outage API takes it. Only the world that injected an outage restores proxies at its stop. A holder whose process died is broken.

## The mail sink

`stacks: { mail: {} }` runs the stack definition's mailpit (the compose service named `mail`, or any service on the `axllent/mailpit` image; the image and its digest come from the stack, never from the declaration) as the real mail sink: the app sends with its own SMTP client to `w.mail.host`/`w.mail.port`, and the spec reads what arrived with `world.mail`. The sink is stateful, so it is never declared faked (`stacks.mail: { fakedBy }` is `TEST_WORLD_CONFIG_INVALID`) and the hfs rule `BE_TEST_TOPOLOGY` refuses a fake of it (`fakes: { smtp: smtpFake() }` beside a stack `mail` service); `smtpFake()` remains for an app whose stack declares no mail service.

Mailpit keeps its messages and its chaos settings per server, so the sink is one container per data slot (`starci-ts-mail-<hash of image and namespace>`, started by the slot's attach, removed by its detach or by the reclaim of a dead run): a slot's messages, refusals and outages never reach another slot or repository. SMTP (1025) is the toxiproxy-fronted endpoint; the HTTP API (8025) is published directly and is what `world.mail` reads, so an outage on SMTP does not blind the reader. Every spec file starts with an empty sink and no refusal. The container accepts any `AUTH` credentials over the plain channel and has chaos enabled.

```ts
const world = useTestWorld({ apps: ["api"] })
// the app sent a confirmation mail
const confirmation = await world.mail.waitFor("ann@example.com", { subject: "Confirm your email" })
expect(confirmation.text).toContain("https://app.test/confirm")
// the sink refuses the recipient (a permanent 550), then everything again
await world.mail.refuse("recipient")                 // or refuse("sender", { status: 452 }), refuse("authentication")
await world.mail.acceptAll()
// the sink says nothing: the app's SMTP timeout fires
await world.infra.mail.stall()
await world.infra.mail.restore()
```

## NATS

`stacks: { nats: {} }` runs the stack definition's NATS with JetStream (the compose service named `nats`, or any service on the `nats` image) as the real event transport; the app connects to `w.nats.url`. It is never declared faked. Subjects, streams and a loss of data belong to a whole server, so it is one container per data slot, and every spec file starts on an empty one.

```ts
// it is away, and comes back with what it had
await world.infra.nats.cut()
await world.infra.nats.restore()
// it comes back empty: no stream, no consumer, no message
await world.infra.nats.loseData()
```

`loseData()` restarts the server, so every client also loses its connection. Called between `cut()` and `restore()`, it empties a server nobody can reach yet.

## Change data capture (Debezium)

A back end whose consumers are woken by the database's own change feed (WAL, then Debezium Server, then a Redis stream, then an app consumer) proves that road end to end with `stacks.debezium`; nothing of it is faked. Declare both halves: the library refuses a declaration that has one without the other (`TEST_WORLD_CONFIG_INVALID` lists every problem).

```ts
stacks: {
    postgresql: { connections: [{ name: "primary" }], logicalReplication: true },   // wal_level=logical
    redis: {},
    debezium: { connections: ["primary"] },
}
```

| Key | Meaning |
|---|---|
| `postgresql.logicalReplication` | Starts the server with `wal_level=logical`, `max_replication_slots=16` and `max_wal_senders=16` (one slot and one walsender for each of the 8 data slots a machine runs at once, doubled for what a crashed run leaves). It changes the container identity: the name is keyed by the image plus these arguments, so a logical Postgres is its own warm container (`starci-ts-postgresql-<hash of image#args>`) and the default container other repositories share is never started with them nor altered. Without the flag the container and its arguments are what they were. |
| `debezium.connections` | The `stacks.postgresql.connections` names captured (default: every declared one). One Debezium Server reads one database, so they must live in one logical database (schema-per-context connections share one and are captured by their schemas). |
| `debezium.tables` | `schema.table` list to capture; default every table of the captured schemas. |
| `debezium.stream` | One Redis stream (stored as `<namespace.kebab>.<stream>`) every change event is written to, through the library's own `RegexRouter` transform; default a stream per table, `<namespace.kebab>.<schema>.<table>`. A declaration that sets its own `transforms` cannot also set `stream`. |
| `debezium.properties` | Further Debezium Server properties, written without the `debezium.` prefix (`"format.value.schemas.enable": "true"`, `"source.snapshot.mode": "initial"`, `"transforms": "unwrap"`), applied after the library's defaults. The ones the library owns (the source connection, the slot, the publication, the topic prefix, the sink and its address and DB) are refused. |
| `debezium.image` | Rarely needed; it must still be the pinned one. |

The image is pinned like Kafka's: exactly `DEBEZIUM_IMAGE` (`quay.io/debezium/server:3.0.8.Final@sha256:b898e370...`), found in the stack definition as the compose service `debezium` (or any service on the `quay.io/debezium/server` image); any other tag, an undigested reference or another vendor's image is `TEST_WORLD_STACK_DEFINITION`. It is a stack service, so it always runs real (`stacks.debezium: { fakedBy }` is `TEST_WORLD_CONFIG_INVALID`, as `be-test-topology` requires).

Wiring, per slot (nothing is shared across slots or repositories): one container `starci-ts-debezium-<hash of image#<namespace.snake>>`, started by the slot's attach after its Postgres databases and Redis DB exist (its configuration is those), reading the slot's database through its own replication slot and publication `<namespace.snake>_cdc` (shortened with a hash of the namespace past the 63 characters Postgres allows) and writing to the slot's own Redis DB with topic prefix `<namespace.kebab>`. It captures changes only (`snapshot.mode=no_data`) over a `FOR ALL TABLES` publication, so tables the migrate step creates afterwards are captured; the migrate and seed rows of a run are events the first reset drops. The slot's lease holds the container; readiness is its `/q/health/live` and then the replication slot being active (it is streaming). It has no toxiproxy proxy: the app never talks to it.

```ts
const world = useTestWorld({ apps: ["api"] })
// the app's consumer reads the stream the table's changes land in: w.debezium.stream("public.orders")
await world.waitFor("order change delivered", async () => (await consumedOrders(world)).length === 1)
// Debezium is down: the committed change waits in the WAL for its slot, and is delivered after the restart
await world.infra.debezium.during(async () => {
    await placeOrder(world)              // commits while no change can be delivered
    expect(await consumedOrders(world)).toHaveLength(0)
})
await world.waitFor("delivered after the outage", async () => (await consumedOrders(world)).length === 1)
await world.infra.debezium.drain()       // everything committed so far is in the streams
```

`world.infra.debezium`: `cut()` stops the container (Postgres keeps the WAL for the slot), `restore()` starts it and waits until it holds its slot again, `during(fn)` and `restart()` are both, and `drain()` waits until every change committed so far is in its stream (it emits a transactional logical decoding message with `pg_logical_emit_message`, no table touched, and waits for it in the message stream; WAL is ordered, so everything before it was delivered first). Like every outage `cut()` takes the run's outage lock exclusively and keeps it until `restore()` or the world's stop (a world that stops with it down starts it again). Before every spec file the reset drains the connector after the database and the Redis DB were emptied, then empties the Redis DB, so no spec reads another's events. Teardown (and the reclaim of a crashed run) removes the container, ends its walsender and drops the replication slot and the publication, before the database that holds them is dropped.

Known limits: one Debezium Server reads one database, so `stacks.debezium.connections` may not span two logical databases; the payload shape is Debezium's (`format.value.schemas.enable` is `false` by default; set `properties` for a consumer that expects another format).

## Fakes

`@starci/test-world/fakes`: `defineHttpFake` (recording, failure injection, control channel), `smtpFake` (for an app whose stack has no mail service), `openaiCompatibleFake` (streaming, embeddings). A repo-specific fake (a payment gateway, a messaging provider: its signature scheme and payloads) is built with `defineHttpFake` in the app's own `be/src/tests/world/fakes/<provider>/`.

A provider whose contract requires TLS (an OIDC issuer: discovery and JWKS over `https`) declares `defineHttpFake({ https: true, routes })`. The fake then listens on `https://127.0.0.1:<port>` with a server certificate signed by the run's ephemeral fake CA (made in memory per run over `node:crypto`, ECDSA P-256, valid for `127.0.0.1`, `::1`, `localhost` and `host.docker.internal`; no file, no dependency), and publishes that CA's PEM as `w.fake.<name>.ca`. The app trusts it through its own HTTP client: the `FetchHttpClient` of the `@starci/hfs` skeleton's `platform/http` takes `HttpOptions.trustedCa`, a PEM it trusts beside Node's bundled roots (`HttpModule.register({ isGlobal: true, ...options.http })`), and `parseHttpConfig` reads it from `HTTP_TRUSTED_CA` of the app's environment, so the declaration passes the CA in the environment it builds the app's options from, beside the integration's own URL key:

```ts
fakes: { idp: oidcIssuerFake() },   // defineHttpFake({ https: true, routes: [/* discovery, jwks, token */] })
// src/tests/world/test-apps.options.ts: read the way main.ts reads it; every outbound call of the app trusts the run's CA
export const apiOptionsOf = (w: AppWiring): ApiOptions =>
    readApiEnv(environmentOf(w, { PORT: String(w.apps.api.port), HTTP_TRUSTED_CA: w.fake.idp.ca /*, the issuer key: w.fake.idp.url */ }))
```

A client that does not hold the CA is refused by the handshake, so the app's issuer validation runs unchanged. TLS verification is never turned off: no `NODE_TLS_REJECT_UNAUTHORIZED=0`, no `rejectUnauthorized: false`, nothing added to the process-wide trust store. `fakeTls()` answers the run's material (`{ ca, cert, key }`) for a repo fake that is not built on `defineHttpFake`; `issueFakeTls()` makes fresh, unrelated material (a spec's untrusted CA).

## Developing the library

`npm test` builds and runs `node --test dist/**/*.spec.js` (no docker needed; every layer is unit-tested against a scripted exec). Peer dependencies: `@nestjs/common`, `@nestjs/core`, `typeorm`, `pg`, `jest`, `tsconfig-paths`.
