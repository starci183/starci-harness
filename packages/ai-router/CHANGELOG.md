# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.15.0 - 2027-01-02

- Added: `api: "responses"` on a model of an `openai` or `openai-compatible` provider, in code and in the gateway's config file. Its chat requests go to `POST /v1/responses`, whole and streamed, and the caller still sends and reads chat completions. It is for OpenAI models that refuse function tools in chat completions (400, "function tools conflict with the default 'reasoning_effort'"). The reasoning of an answer that called tools goes back with the next request of the loop, in one process, under one virtual key, for six hours. `CallOptions.memoryScope` says whose call it is for a caller in process. App follow-up: a model answered with that 400 declares `api: "responses"`; a request to it that sends `stop` drops it, or the model declares `omit: ["stop"]`.
- Fixed: an answer that failed for the picture or the content of its request (`image_too_large`, `bio_policy` and their kind) is `invalid_request`, not `transient`: it is not tried again and does not rest the key. App follow-up: none.

## 0.14.0 - 2027-01-01

- Removed: the entry `@starci/ai-router/langchain`. Every app builds `ChatOpenAI` and `OpenAIEmbeddings` with the gateway as its `baseURL`, and that is the one way now.
  App follow-up: find `git grep -n "ai-router/langchain"`; build the client with `configuration.baseURL` of the gateway.
- Changed: the design note on key health says only how a record is stored and read. App follow-up: none.

## 0.13.0 - 2026-12-31

- Changed: a stored health record that lacks a field or holds a wrong one is refused (`AiRouterError`, class `config`) instead of filled in; `toHealthRecord` returns a record or throws.
  App follow-up: find `git grep -nE "toHealthRecord|parseHealthRecord|StateStore"`. A store of your own writes every field of `HealthRecord`. A refused record is deleted from the state store by hand; its message names the key.

## 0.12.0 - 2026-12-29

- Added: keys that change while the app runs. `createLiveRouter` takes `replace(pool)`, `followPool` keeps it equal to a `PoolSource`, and `AiRouterModule` accepts `source` with `onReloadError` in place of `providers`, `defaults` and `profiles`. Taking a key out always takes effect: what still names its provider is cut from the profiles and defaults, and a new pool that is refused still takes out every provider and key alias it does not name. A gateway over a live router follows the pool at each request. App follow-up: none for a static pool, except that a type that reads `providers` off `AiRouterModuleOptions` becomes `AiRouterStaticOptions`; an app that made a router again after a key change registers the live form instead.
- Added: the `profiles` and `models` of a mounted key, and of `virtualKeyFromEnv`, may be functions read at each request. App follow-up: none; code that reads those fields off a `MountedKeySpec` as lists narrows them first.
- Added: a gateway error object carries `provider`, `model`, `upstream_status` and `error_class` when the router knows them. App follow-up: none.
- Fixed: a streamed answer carries its usage once, in the closing chunk with the provider that served it, also when the provider sends it on a piece of the answer or on every piece; and the first piece names its role. A client library that adds the pieces up counted such a usage twice, or lost it. App follow-up: none.
- Fixed: a body past `maxBodyBytes` is answered 413 while the client is still sending, instead of a reset connection. App follow-up: none.
- Changed: over a live router, a name the calling key is bound to that the pool has not got right now answers 503 `pool_unavailable`, not 404, and a mounted key may name it at start. App follow-up: none.
- Fixed: `key-disabled` comes once per change of a key's state, also when several requests in flight are refused at once. App follow-up: none.
- Changed: `poolFromEnv` also cuts a policy's `providers` down to those that have a key, as it does its candidates, and no longer moves a profile with `allowFallback: false` to its fallback when its first choice has no key: such a profile is refused as one without a candidate. App follow-up: a profile that should move drops `allowFallback: false`.
