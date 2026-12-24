---
slots: [be.platform.event-bus, be.platform.queue, be.platform.jobs, be.platform, be.integrations]
---
# Infrastructure ownership

Which capability may touch a raw library: exactly one owner per library, reached by everyone else through its port.
The owner table is `ruleParams.be.infraOwners` (an entry
`slot:<slot id>` makes every file of that slot an owner, as the websocket door of a feature owns the socket decorators); the clock is
injection.md, retries resilience.md, logging logging.md.

## BE-INFRA-1 One owner per raw library

A raw library (the queue and Redis clients, the Postgres driver, socket and LISTEN engines, timers, loggers, date
libraries, `node:async_hooks`) is imported only by the platform capability the table names; any other package
dependency outside the framework and pure-library allowlists only by its one provider integration (a workspace package of
the app itself, `@<project>/sdk` and the like, is first-party source and no dependency of this kind; what such a
package imports is judged in the package, by this same rule, over its own files); model libraries
follow [ai.md](ai.md) (BE-AI-1, BE-AI-3). Whenever a runtime capability is general across apps, it is built and shipped as a
reusable `@starci/<name>` package in `packages/<name>` with a thin glue module in the app (`integrations/<name>` or
`platform/<name>`), never duplicated boilerplate across app repositories ([CONTRIBUTING.md](../../../CONTRIBUTING.md) CONTRIB-22).
The S3 client (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`) is
a dependency of `@starci/object-storage` alone and no app file imports it; the package (the ObjectStorage port with presigned PUT
and GET that sign the content type and size, head, list, delete and size and content-type limits, over S3-compatible storage,
MinIO) is imported only by `integrations/object-storage`, which keeps the bucket, parses the settings and registers the
module, while the key layout of an object belongs to the domain that stores it; `minio` is imported nowhere; the SMTP client `nodemailer` is a dependency of `@starci/mail` alone and no app file imports it, and the package (the Mailer port with timeouts, required STARTTLS, coded errors and typed render helpers) is imported only by `integrations/mail`, which parses the settings and registers the module while the words and the layout of each mail belong to the domain that sends it; the event-bus transports (`nats` and back-end `eventemitter2`) are dependencies of `@starci/bus` alone and no app file imports them, and `@starci/bus` (dual-adapter `EventEmitterTransportAdapter` and `NatsJetStreamTransportAdapter` with transactional outbox and inbox dedupe; [event-bus.md](event-bus.md)) is imported only by `platform/event-bus`, which parses the settings and registers the module; the app's own job outbox (a table written in the caller's transaction and relayed to the queue; [jobs.md](jobs.md), [queues.md](queues.md)) is owned by `platform/jobs` and `platform/queue`, and no other app file writes its own outbox claim, lease or retry loop; `@starci/seed`
(the data standard: the StoreAdapter port) is imported only by `integrations/seed`, which registers the store adapters that read only through platform in its module and
hands the port to an adapter of a domain capability through its index ([project/stacks.md](../../project/stacks.md) PROJECT-STACKS-14); the identity
libraries (`jose` and the passport libraries among them) are the dependencies of `@starci/auth` and no app file imports them,
nor any other JWT or OIDC library (`jsonwebtoken`, `jwks-rsa`, `jwt-decode`, `openid-client`); `@starci/auth` and its `./server` entry are
imported only by `integrations/passport`
([api-auth.md](api-auth.md) BE-AUTH-2). `@nestjs/config`,
`dotenv` and `@nestjs/event-emitter` are imported nowhere, and no in-process scheduler or cron library is imported
anywhere. A backing library is legal only
when `sides.be.backing` declares it (Redis for the queue and the realtime hub, Qdrant for vectors, NATS for multi-service `@starci/bus` deployments); otherwise vectors are pgvector and single-core `server` deployments use `EventEmitterTransportAdapter` inside `@starci/bus`.

Why: a library used in two places has two configurations, two failure behaviours and two upgrade paths.

- When code must run something later → a typed queue producer and a job (BE-QUEUES-1, BE-JOBS-4), never `setTimeout`
  or a cron decorator; on a schedule → a BullMQ `QueueSchedulerDefinition` in the worker or a cluster-scheduled
  `be/apps/cli` command (BE-JOBS-6, BE-QUEUES-3).

Enforced by: `infra-import-owner`, `third-party-import-owner` (R90, R279, R328, R331), `no-ambient-id` (R142).

## BE-INFRA-2 Outbound HTTP goes through the HttpClient port with a required timeout

`platform/http` owns the `HttpClient` port (`request({ method, url, headers?, body? | form? | bytes?, read?, pin?,
redirect?, timeoutMs, signal? })`, built on `fetch`), injected with `@InjectHttpClient()`. `timeoutMs` is required in
the type and comes from the integration's options. Only an integration (and `platform/http` itself) calls the port; a
network failure rejects with its `HttpError`. The client verifies every certificate against Node's bundled roots plus, when
`HttpOptions.trustedCa` is set (`parseHttpConfig` reads `HTTP_TRUSTED_CA`), that one more CA, which a test world sets to
its per-run fake CA; verification is never turned off.

Why: a required field makes "every outbound call has a deadline" a type error instead of a lint heuristic.

Enforced by: `http-needs-timeout`, `http-client-only-in-integrations` (R70, R90).

## BE-INFRA-3 An integration is one folder that only it may call

`modules/integrations/<provider>/` holds `index.ts`, `<provider>.config.ts` (`parse<Provider>Config`), `<provider>.options.ts`,
`<provider>.decorators.ts` (the client token, `Inject<Provider>` and `Inject<Provider>Options`), module files,
`<provider>.client.ts` (the only file that speaks the provider's protocol), its contracts, pure policies, `errors/` and
`messages/`. It imports platform only, never the domain. A client answers typed results and turns every failure into
its own error with the cause; it never logs a token.

The folder is designed from the provider's current documentation (PROJECT-WORK-4 in [project/work.md](../../project/work.md)),
and what stays true of the provider is its concept.

Why: a provider is replaceable only when one folder speaks its protocol and nothing above it knows its wire shapes.

```ts
/** Calls one method with the bot token and returns its result; a refusal or a network failure is a TelegramError. */
async call(token: string, method: string, body: TelegramParams = {}): Promise<unknown> {
    const answer = await this.http
        .request({ method: "POST", url: `${this.options.apiBase}/bot${token}/${method}`, body, timeoutMs: this.options.timeoutMs })
        .catch((cause: unknown) => {
            throw new TelegramError({ code: TelegramErrorCode.Unavailable, cause })
        })
    if (!isRecord(answer.body) || answer.body.ok !== true) throw new TelegramError({ code: TelegramErrorCode.Rejected })
    return answer.body.result
}
```

Enforced by: `third-party-import-owner`, `tier-direction`, `http-client-only-in-integrations` (R279, R26, R90), R112.

## BE-INFRA-4 A cache key is declared by the owner that caches

When an app has a cache capability, it exports the `Cache` port (`get`, `set`, `del` over `{ key, args }`) through
`InjectCache()`, and each owner that caches declares its keys in `<owner>.cache-keys.ts` with
`defineCacheKey<TValue>({ name: "<owner>.<key>", ttl, store })`: no free-form string key and no TTL at a call site. An app
declares no cache unless Redis is a declared backing; a short-lived value is a row with an expiry.

Why: a key declared with its value type and TTL by its owner cannot drift from its readers or collide with another
owner's key.

Enforced by: `infra-import-owner`, `injector-only` (R90, R85); the key form is review only.
