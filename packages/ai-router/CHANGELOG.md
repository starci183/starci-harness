# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.11.1 - unreleased

- Fixed: a request that was taken and answered with a redirect to a server that is away was made again at the next key, provider or model, and could be paid twice. `fetch` follows a redirect by itself, and its error then looks like that of a connection that was never opened. Chat, streams, embeddings, pictures, speech and video no longer follow a redirect (301, 302, 303, 307, 308): the call ends with `outcome: "unknown"`, class `transient`, the status, and a message that names the server the redirect points to. With `repeatUnknown` a call goes on after it, as after any unknown outcome.
- Fixed: the LangChain clients do not follow a redirect of the gateway or of a proxy before it either; the caller gets an error with the status.
- Changed: `probeLocal` and `probeLocalProvider` refuse a redirect too, with the server to set in the message. Else the check would call an address good that no call can use.
- Unchanged: reading a catalog (`fetchOpenRouterModels`, the gateway's `GET /v1/models`) follows a redirect, for it costs nothing.
- `RoutedChatContext.fetch` is always set now, for a chat kind registered by the app: hand it to its client.
- App follow-up: a base URL must be the final address. One that worked only through a redirect, such as `http://` sent on to `https://`, now ends each call with an error that names the server to set. A `fetch` of your own that is handed to the router, `createMedia` or `createRoutedModels` must pass on the `redirect` it is given.

## 0.11.0 - unreleased

- Breaking: a call is no longer repeated after an answer that was lost. Until now one call made up to `maxAttempts` (4) requests, also after a 500, a timeout, a broken connection or a broken stream, where the provider may have done and billed the work each time. It now goes on to another key, provider or model only when the one before surely did not do it: 429, 503, 529, 401, 402, 403, Groq's 498, or a connection that was never opened. A 503 or 529 counts only with the provider's own JSON error, for a proxy writes a 503 also when the connection behind it broke.
- Breaking: `createMedia` no longer asks the next key, model or provider for a picture or speech that may be paid already (a 5xx, a timeout, a broken connection or answer). `MediaError` and the state of a failed video have `outcome`, and `retryable` is `false` when it is `unknown`.
- Added: a chat or embeddings call that Gemini answers with a 5xx, or Groq with a 500, 502 or 503, still goes on to the next key or provider: their pages say that it is not billed (`unbilledServerErrors` of the preset, with the link). A timeout or a broken connection of theirs does not, nor does a picture or a video of Google.
- Added: `outcome` on `AiRouterError`, for the whole call, and on each of its `attempts`: `not_made` or `unknown`. `errorClass` and `code` keep their values; `retryable` is `false` when the outcome is `unknown`.
- Added: `repeatUnknown` in a policy (pool `defaults`, a profile, one call; also in the gateway's config file), off by default, for a caller that would rather pay twice than have no answer.
- Added: the gateway's error object carries `outcome`, and an answer with `unknown` has the header `x-should-retry: false`, without which the SDKs of OpenAI and Anthropic ask again by themselves.
- Added: `error: "refused"` in the replies of the fake provider, a connection that was never opened. `error: "network"` stays one that broke, whose outcome is unknown.
- Fixed: a paid answer is no longer thrown away when the state store is away while a probe of a half-open key is given back, and calls that wait for a free place are woken then too.
- Fixed: media whose answer broke off was reported as a refusal by Google, or as an error that is no `MediaError`.
- Fixed: a state store that failed while a lost answer was written down no longer hides that attempt from the error.
- App follow-up: read `outcome` where a failed call is made again. A job or a person's button that repeats on `retryable`, `errorClass` or the status 5xx pays twice after a lost answer.
- App follow-up: expect more calls to end with an error than before: a 500, 502 or 504 that another key used to cover reaches the caller. Say it to the person, or set `repeatUnknown` where twice does no harm.
- App follow-up: a spec that scripts `status: 500` or `error: "network"` to see a failover scripts 503 or `error: "refused"`; a hand-written 503 needs a body such as `{ "error": { "message": "busy" } }`.
- App follow-up: a client of the gateway that is not an SDK of OpenAI or Anthropic, such as LangChain with its own `maxRetries`, does not know `x-should-retry`: set `maxRetries: 0` or read `outcome`. Set it in those two SDKs as well where nothing may be paid twice: no header arrives when the connection to the gateway breaks.

## 0.10.5 - 2026-12-24

- Changed: the messages and comments name the truth that answers, `contexts/<folder>/<question>.yaml`. App follow-up: none.
- Lint only: one condition of the pool is written as an optional chain. What it does is unchanged.

## 0.10.4 - 2026-12-17

- Require `@starci/common@1.0.4`.

## 0.10.3 - 2026-12-16

- Align workspace toolchain pins (`eslint@10.17.0`) for release.

## 0.10.2 - 2026-11-25

- The router for chat and embeddings calls across providers, behind one virtual key (gateway, NestJS module, LangChain clients, createRouter).
