# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.2.10 - 2026-12-25

- Fixed: `classifyFailure` calls a call that failed for a moment `transient` also when the client keeps the reason in the `cause`, as Node's `fetch` does, or in the tries of an `AggregateError`: a connection refused, reset, broken or too slow, a resolver that does not answer now (`EAI_AGAIN`), undici's three timeouts and `UND_ERR_SOCKET`, and a `TimeoutError` of `AbortSignal.timeout`. Before, a job whose provider was away for a moment was set aside as a defect at its first start. A `failureClass` and an error of the app's own still win, and what lies below them is not read. A name that does not exist, a host without a route, a wrong certificate or address keep the class they had.
  App follow-up: look at each job, consumer and workflow step that calls out with a bare `fetch` and lets its error through. It was set aside at its first failure and is now tried again by its ladder. When the connection broke, or the time ran out, after the request had left, that request may arrive twice. `Effects.once` of an app whose copy takes the intent back when the act throws does not stop it: there the failure must carry `outcomeUnknown: true` for a lost answer, before you take this version. nivoos calls the function in five places (the job runner, two of the workflow engine, two loops that wait for a busy workspace), starci-next in its job runner, miamia nowhere; an error of the app's own HTTP client is judged as before.

## 0.2.9 - 2026-12-25

- Fixed: `classifyFailure` calls a database that is away `transient` in every form it takes: the SQLSTATE classes 08 (but not 08P01), 53 and 57, a host that cannot be reached, and the sentences of the Postgres driver that come without a code ("Connection terminated unexpectedly"), also inside the query error of the ORM. A job that met one of them was parked as a fault of the code. The signature is the same; a caller that stopped at once on such a failure now goes its way for `transient`, so a host name that does not exist is tried again and parks after the last start. App follow-up: none.

## 0.2.8 - 2026-12-24

- Changed: the README and a comment name the truth that answers, `contexts/<folder>/<question>.yaml`; what it does is unchanged. App follow-up: none.

## 0.2.7 - 2026-12-17

- `LazyRef<T>`, `@InjectLazy(token)` and `lazyProvider(token)`: the one legal way to break a constructor cycle. The handle resolves a singleton through the app's own `ModuleRef` (`{ strict: false }`) on its first `get()` and caches it on the instance, never in a static; it refuses `too-early` (during construction), `scoped` (a transient or request-scoped token) and `missing` (`LazyRefError`). `@nestjs/core` ^11 joins the peer dependencies.

## 0.2.6 - 2026-12-16

- Align workspace toolchain pins (`eslint@10.17.0`) for release.

## 0.2.5 - 2026-12-16

- Keep package documentation scoped to the exported module helpers.

## 0.2.4 - 2026-12-11

- Changed: version only, for the lite-word removal and doc edits of h-no-lite and h-no-lite-2; no behaviour change.

## 0.2.3 - 2026-11-25

- The shared building blocks of a StarCi back end: defineConfigurableModule and defineCapabilityModule.
