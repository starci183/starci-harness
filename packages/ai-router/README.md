# @starci/ai-router

A router for chat and embeddings calls across many providers, each with an array of keys, behind one virtual key per
app. It load-balances below (Anthropic, OpenRouter, Qwen, DeepSeek, OpenAI, Gemini, Groq and any OpenAI-compatible
endpoint), blacklists a key whose quota is spent or whose secret is refused, and exposes one gateway above that speaks
the OpenAI and the Anthropic protocols. It is usable three ways over one engine:

- **as a gateway service** (`run.js serve`): an HTTP endpoint in the OpenAI shape (`/v1/chat/completions`, streaming
  included, `/v1/embeddings`, `/v1/models`) and in the Anthropic Messages shape (`/v1/messages`) with its own virtual
  API keys, per-key quotas and usage accounting, so any app (LangChain, an OpenAI or Anthropic SDK, curl, a non-Node
  service) uses the pool by pointing its base URL at it; `@starci/ai-router/langchain` hands a LangChain app the right
  client for a name;
- **as a NestJS module**: register the pool once at the app root, inject `AiRouterService`, and call `chat`, `stream`
  and `embeddings`; `AiRouterGatewayModule` hosts the gateway in the same process;
- **as a plain Node library**: `createRouter(config)` from `@starci/ai-router/gateway`, with no Nest at all.

The router picks a healthy key for each attempt, backs off what is failing, honours rate limits, blacklists a key whose
quota or credit is spent until its window ends (or its secret changes), asks a different key or provider when one refuses, falls
back across providers and models by profile, keeps embeddings on one model, and tells you what it did without ever
exposing a key or a prompt. [docs/design.md](docs/design.md) is the design: the provider matrix, the error
classification per provider, the blacklist lifecycle, profiles and key scopes, the Anthropic adapter, prompt caching,
thinking with tools, the native Anthropic route, the LangChain entry and the env naming.

- ESM, typed, Node 20 or newer (the durable key store needs Node 22.13 or newer for `node:sqlite`). One runtime
  dependency, `yaml`, for the config file. `@nestjs/common`, `@nestjs/core` (11 or 12) and `reflect-metadata` are
  optional peer dependencies: the root entry needs them, `@starci/ai-router/gateway`, `@starci/ai-router/cli` and the `run.js` process entry do not.
  `@langchain/openai`, `@langchain/anthropic` and `@langchain/core` are optional peers of `@starci/ai-router/langchain` alone.
- OpenAI chat-completions and embeddings shapes in and out. A provider's `kind` sets its protocol, auth header, default
  base URL and error classification: `anthropic` (the Messages API, through a protocol adapter for chat, streaming,
  tools and JSON), `openrouter`, `qwen` (DashScope compatible mode), `deepseek`, `openai`, `gemini` (its OpenAI
  endpoint), `groq`, `local` (a self-hosted GPU: keys optional, cost 0, see [Local GPU](#local-gpu-ollama--vllm--llamacpp)), and
  `openai-compatible` (the default: vLLM, Together, LiteLLM...).
- Keys are references (an environment variable name or a resolver function), read at each attempt and named by alias
  everywhere else.

## Why

One key hits its rate limit, another is revoked, a provider has a bad five minutes, and a model is briefly overloaded.
Hand-written retry loops get each of those slightly wrong: they retry a 400, hammer a key that answered 401, ignore
`retry-after`, retry the same overloaded key, or ask again after a lost answer that the provider has done and billed. This package owns that loop once, behind one gateway every app can
call, or as a Nest capability with a testing module to prove your use of it.

## Install

```sh
npm install @starci/ai-router                                          # the gateway and plain Node
npm install @starci/ai-router @nestjs/common @nestjs/core reflect-metadata  # in a Nest app
```

## Many providers below, one virtual key above

An app declares every provider it may use, each with its models; `poolFromEnv` keeps the ones whose keys the
environment holds (`<PREFIX>_API_KEY`, `<PREFIX>_API_KEY_2`, ..., their `_FILE` twins, or a `<PREFIX>_API_KEYS` list)
and cuts every profile down to what they serve. Clients send `model: "work"` or `model: "embed"` with the app's one
virtual key, `STARCI_AI_KEY`.

```ts
import { AiRouterGatewayModule, AiRouterModule, openSqliteKeyStore, openSqliteStateStore, poolFromEnv, virtualKeyFromEnv } from "@starci/ai-router"

AiRouterModule.registerAsync({
    isGlobal: true,
    useFactory: async () =>
        poolFromEnv({
            providers: [
                { kind: "anthropic", models: [{ id: "claude-sonnet-5-5", cost: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, cacheWrite1h: 4 } }] },
                { kind: "openrouter", models: [{ id: "anthropic/claude-sonnet-5-5" }, { id: "openai/text-embedding-3-small", identity: "text-embedding-3-small", dimensions: 1536, capabilities: ["embeddings"] }] },
                { kind: "deepseek", models: [{ id: "deepseek-v4-pro" }] },
                { kind: "qwen", models: [{ id: "qwen3.8-max" }] },
                { kind: "openai", models: [{ id: "text-embedding-3-small", dimensions: 1536, capabilities: ["embeddings"] }] },
            ],
            profiles: {
                // Tiers in order; a list is one tier sharing its load by weight.
                work: { candidates: [[{ provider: "anthropic", model: "claude-sonnet-5-5", weight: 3 }, { provider: "openrouter", model: "anthropic/claude-sonnet-5-5" }], { provider: "deepseek", model: "deepseek-v4-pro" }, { provider: "qwen", model: "qwen3.8-max" }] },
                // Pinned: keys and providers rotate, the model (and its vector space) never changes.
                embed: { pinned: true, candidates: [[{ provider: "openai", model: "text-embedding-3-small" }, { provider: "openrouter", model: "openai/text-embedding-3-small" }]] },
            },
            // Durable: a blacklisted key stays out across a restart.
            store: await openSqliteStateStore("/data/ai-router-state.sqlite"),
        }),
})
AiRouterGatewayModule.registerAsync({
    useFactory: async () => ({ keys: await openSqliteKeyStore("/data/keys.sqlite"), mountedKeys: [await virtualKeyFromEnv({ label: "app", quota: { costPerMonth: 50 } })], listen: true }),
})
```

| env variable | meaning |
|---|---|
| `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `DASHSCOPE_API_KEY` (Qwen), `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY` | the first key of each provider, alias `<kind>-1` |
| `<PREFIX>_API_KEY_2` ... `<PREFIX>_API_KEY_<n>` | more keys, aliases `<kind>-<n>`; gaps allowed, no upper bound |
| `<PREFIX>_API_KEY_FILE`, `<PREFIX>_API_KEY_<n>_FILE` | a key mounted as a file (its first line) |
| `<PREFIX>_API_KEYS` | several keys in one variable, split at commas and whitespace |
| `<PREFIX>_BASE_URL` | another endpoint: a Qwen region or workspace host, an Ollama host (`LOCAL_AI_BASE_URL` keeps a `local` provider in `poolFromEnv`; `LOCAL_AI_API_KEY` is its optional key) |
| `STARCI_AI_KEY` (or `STARCI_AI_KEY_FILE`) | the app's virtual key, `sk-starci-<label>-...`, bound to `work` and `embed` |

A virtual key carries the profiles it may call and, optionally, an allowlist of exact model ids (`models`, empty by
default). A model it names that is neither is refused 403 `model_not_allowed`, never remapped; `/v1/models` lists only
what it may call; its quotas count every call whatever the model. See [key scopes](docs/design.md#key-scopes).

## Known models, OpenRouter and `auto`

The router knows the Claude 5 ids (`claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`) and the OpenAI GPT-6 ids (`gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-luna`) with the facts their vendors state (the sources and what is left out are in the 0.8.0 changelog entry). OpenRouter's catalog is read at run time. A provider is in the pool only when its key is in env, so a deployment with one key lists one provider's models and nothing fails at boot.

```ts
import { availableModels, createRouter, defaultProviderSpecs, fetchOpenRouterModels, poolFromEnv, withAutoProfiles } from "@starci/ai-router/gateway"

const openRouterModels = process.env.OPENROUTER_API_KEY ? await fetchOpenRouterModels({ apiKey: process.env.OPENROUTER_API_KEY }) : undefined
const router = createRouter(withAutoProfiles(poolFromEnv({ providers: defaultProviderSpecs({ openRouterModels }) })))

router.availableModels() // [{ id: "claude-opus-5-5", provider: "anthropic", label: "Claude Opus 5.5", vision: true, tools: true, contextTokens: 1000000 }, ...]
await router.chat({ messages }, { profile: "auto-high" }) // opus first, then the tiers below, then above; only providers with keys
await router.chat({ model: "openrouter/vendor/model", messages }) // sent to OpenRouter as vendor/model
```

## Media: images, speech and video

Chat is not the only thing an app asks of a vendor. `createMedia` generates images, synthesizes speech and runs video jobs over the providers whose keys are in env, key-gated exactly like chat: a provider with no key is absent from `availableMediaModels()` and nothing fails at boot. It is separate from `createRouter`, so no `AiRouter` implementer changes.

```ts
import { createMedia } from "@starci/ai-router/gateway"

const media = createMedia() // reads OPENAI_API_KEY, GEMINI_API_KEY, ELEVENLABS_API_KEY (and _2.., _API_KEYS) from process.env
media.availableMediaModels() // [{ kind: "image", id: "gpt-image-2.5-flare", provider: "openai", label: "GPT Image 2.5 Flare" }, ...]
media.auto("image") // the first available model of the kind, the one a call without `model` tries first

const { images, model, usage } = await media.generateImage({ prompt: "a red fox", size: "1024x1024", n: 2, referenceImages: [{ bytes, mime: "image/png" }] })
const speech = await media.synthesizeSpeech({ text: "Hello", voice: "marin", format: "mp3" }) // { bytes, mime, model, provider, usage: { characters } }
const { jobId } = await media.startVideo({ prompt: "waves at dusk", seconds: 8, size: "16:9" })
const state = await media.getVideo(jobId) // { status: "running" } | { status: "done", bytes, mime, model } | { status: "failed", error, failureClass, outcome }
```

| kind | provider (key) | models | documentation read 2026-11-17 |
|---|---|---|---|
| image | OpenAI (`OPENAI_API_KEY`) | `gpt-image-2.5-flare`, `gpt-image-2.5-sunburst`; reference images through `/v1/images/edits` | developers.openai.com/api/reference/resources/images/methods/generate, developers.openai.com/api/docs/guides/image-generation |
| image | Google (`GEMINI_API_KEY`) | `gemini-nano-banana-2.1`, `gemini-3-pro-image`, `gemini-3.1-flash-lite-image` through the Interactions API | aistudio.google.com/docs/image-generation |
| speech | OpenAI | `gpt-4o-mini-tts` (the page says it shuts down 2027-01-06) | developers.openai.com/api/docs/guides/text-to-speech |
| speech | ElevenLabs (`ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` for the default voice) | `eleven_multilingual_v2` | elevenlabs.io/docs/api-reference/text-to-speech/convert |
| video | Google | `gemini-omni-1.2-flash`, 3 to 15 seconds | aistudio.google.com/docs/omni |

A call without `model` tries the available models of its kind in the order above and each model's keys in order; a 401 or 403 moves to the next key, a 429, a provider at capacity (503, 529) or a connection that was never opened to the next model or key. A content-policy refusal or an invalid request stops at once, and so does a failure after which the picture may be paid all the same: any other 5xx, a redirect (it is not followed), a timeout, a connection or an answer that broke off ([a request is paid once](#a-request-is-paid-once)). `model` and `provider` pin a call. `OPENAI_BASE_URL` and `createMedia({ baseUrls })` move a base URL; `fetch` replaces the HTTP client (the specs use fakes).

Usage is what the vendor pages state: images report `units` (the images returned, plus OpenAI's token counts), speech reports `characters` (neither page documents a duration). `size` is `<width>x<height>` for OpenAI and read as an aspect ratio by Google (`16:9` is also accepted); video reads only its orientation.

Every failure is a `MediaError` with `failureClass`: `refused` (content policy: OpenAI's moderation block, Google answering text and no image, a blocked video prompt), `transient` (429, 408, 409, 425, 5xx, a redirect, timeout, network), `auth` (401, 403), `invalid_request` (any other 4xx, a bad argument, a voice or format no available provider serves), `not_found` (an unknown video job) and `unavailable` (no provider with a key serves the kind). Its `outcome` says whether the provider may have made and billed it all the same: `not_made` or `unknown`, also on the state of a failed video; `retryable` is true for a `transient` failure that was `not_made`, and never after an `unknown` one. A Google call for several pictures is one request each: when a later one fails, those before it are paid, and the outcome is `unknown`. Its `code` is `AI_ROUTER_MEDIA_<CLASS>`; no message holds a key.

Video is a job: `startVideo` returns `{ jobId, provider }` at once and `getVideo` polls. Google's page documents the video call as one synchronous request with no background mode, so the job is that request held by this process: a restart loses a running job (`getVideo` then answers `not_found`), and a finished job is kept one hour. OpenAI video is not offered because the Sora models and the Videos API are shut down, Google Veo because its preview models are shut down, and fal because its queue page documents no video model, input or output.

## Local GPU (Ollama / vLLM / llama.cpp)

`kind: "local"` is a self-hosted endpoint that speaks the OpenAI API: Ollama (`http://localhost:11434/v1`, the default),
vLLM, or the llama.cpp server. It is the `openai-compatible` protocol with the differences a GPU on your own desk
needs, and nothing is on until you declare it: a pool with no `local` provider never reaches one.

```ts
import { createRouter, localModel } from "@starci/ai-router/gateway"

const router = createRouter({
    providers: [
        {
            id: "gpu",
            kind: "local",
            baseUrl: "http://localhost:11434/v1", // the default; vLLM is usually http://host:8000/v1
            // Optional: omit `keys` for a keyless server. A ref names the variable that holds the key; an unset variable sends no credentials and blacklists nothing.
            keys: [{ ref: "LOCAL_AI_API_KEY", optional: true }],
            models: [
                // 4096 dimensions natively, cut to 1024 and L2-normalized (see below).
                localModel("qwen3-embedding:8b", { dimensions: 1024 }),
                // A chat model only when one is installed: `ollama pull qwen2.5:7b`.
                localModel("qwen2.5:7b"),
            ],
        },
        { id: "claude", kind: "anthropic", keys: [{ alias: "a1", env: "ANTHROPIC_API_KEY" }], models: [{ id: "claude-sonnet-5-5" }] },
    ],
    profiles: {
        // Pinned: the embeddings space never changes under the index.
        "local-embed": { pinned: true, model: "qwen3-embedding:8b", providers: ["gpu"] },
        "local-chat": { model: "qwen2.5:7b", providers: ["gpu"] },
        // The one way to put both in a chain: list each candidate with its provider. Without it the pool is refused at load.
        "local-then-paid": { candidates: [{ model: "qwen2.5:7b", provider: "gpu" }, { model: "claude-sonnet-5-5", provider: "claude" }] },
    },
})

const { data } = await router.embeddings({ model: "local-embed", input: ["xin chào"] }) // 1024 numbers, unit length
```

Through `poolFromEnv` a `local` provider is kept when its base URL is set (the spec's `baseUrl`, or `LOCAL_AI_BASE_URL`) and
absent when it is not; `LOCAL_AI_API_KEY` is read when present. Nothing registers a local provider for you: the
credential and the models are declared in code.

What a `local` provider changes, and nothing else:

| behaviour | rule |
|---|---|
| keys | none, or `{ ref, optional: true }`; an unset key sends the request without an `Authorization` header and is never blacklisted as missing. A server that answers 401 is an `auth` failure like any other |
| cost | 0 in every attempt event, `routing.cost` and `stats()`, with or without a price on the model |
| embeddings | `POST /v1/embeddings`; when that path answers 404 the call goes to Ollama's `POST /api/embed` (`{ model, input }`, answer `{ embeddings }`), at the server root even when the base URL ends in `/v1` |
| unreachable server | class `network` (retryable, feeds the key's and the provider's breaker, backs off by the same table as every provider), as long as the connection was refused; one that broke has an unknown outcome; never decided by message text |
| a model that is not pulled | class `model_not_found` (`AI_ROUTER_MODEL_NOT_FOUND`, HTTP 404 at the gateway), not retried, so the caller can say `ollama pull <model>`. A server answers 404 with a JSON error for a missing model; a 404 with no JSON body is a wrong path and stays `invalid_request` |
| first token | a model loads into GPU memory on first use, which takes tens of seconds. An attempt waits at least `firstTokenTimeoutMs` (default 120000, per provider) for the first answer or first token; the policy's `timeoutMs` (default 60000) keeps governing the silence between chunks. A call whose providers are all local gets a 300000 ms deadline unless the policy sets one |
| isolation | a local provider is never mixed into a hosted chain, nor a hosted one into a local chain, unless a profile lists both as candidates that each name their provider (see below) |

### Discovery and health

```ts
import { holdsModel, probeLocal } from "@starci/ai-router/gateway"

const probe = await probeLocal({ baseUrl: "http://localhost:11434/v1" }) // { source: "/v1/models" | "/api/tags", models: [{ id, sizeBytes? }] }
holdsModel(probe, "qwen3-embedding:8b")
```

It asks `GET /v1/models` and, when that is absent, Ollama's `GET /api/tags`. A server that does not answer throws an
`AiRouterError` of class `network` (`timeout` when it answers late), so a caller falls back by class. An address
that answers with a redirect is refused too, naming the server to set: a call does not follow one. `probeLocalProvider(provider)`
probes the server a configured provider points at, with its key.

### Isolation

A call's chain is every candidate its profile, the defaults and the call itself name. The pool is refused at load, and a
call at the call, when the chain would cross: a model name both a local and a hosted provider serve (`m-chat` on the GPU and
on a hosted provider), model names or fallbacks that put one kind behind the other, or defaults that do. The explicit way
is a profile whose `candidates` each name their `provider`, as `local-then-paid` above. Restrict a profile with
`providers: ["gpu"]` to keep a shared model name on the GPU. NIVO's own policy stays the NIVO credit; this lane is for a
self-hosted or development GPU.

### Embedding dimensions, `truncate: "mrl"` and pgvector

`ModelConfig.truncate: "mrl"` says the model was trained so that the first N numbers of its vector are a valid N-dimensional
embedding (Matryoshka representation learning). The router asks the endpoint for the model's own vector (it never relies on
the endpoint honouring `dimensions`), cuts it to the model's declared `dimensions` or to the call's own `dimensions`, and scales it
to unit length (L2), so a 1024-dimension vector is the prefix of the 4096-dimension one, renormalized. A call may ask for any size
from 1 to what the model answers; anything else is `invalid_request`, and `encoding_format: "base64"` is refused for such a model.
A model without `truncate` gets `dimensions` passed through, as before.

Why 1024: pgvector indexes a `vector` column (HNSW or IVFFlat) up to 2000 dimensions and a `halfvec` column up to 4000
([pgvector](https://github.com/pgvector/pgvector#readme)), so Qwen3 Embedding 8B's native 4096 cannot be indexed as `vector`
or as `halfvec` without cutting it. Qwen3 Embedding 8B takes output sizes from 32 to 4096
([Ollama](https://ollama.com/library/qwen3-embedding)); `localModel("qwen3-embedding:8b", { dimensions: 1024 })` is cut to the size your column
holds, and the size is part of the pinned identity of the profile.

### Models that fit 8 GB of VRAM, and the RTX 5060

`LOCAL_MODELS` and `localModel(id)` declare, priced at 0 (sizes are the download; the loaded model takes more, since its context
comes on top: `qwen3-embedding:8b` was measured at about 6.9 GB resident with a 4096-token context):

| model | use | size | context | dimensions | source |
|---|---|---|---|---|---|
| `qwen3-embedding:8b` | embeddings, MRL | 4.7 GB | 4096 as a default server loads it (the model supports 32K) | 4096, any size from 32 | [ollama.com/library/qwen3-embedding](https://ollama.com/library/qwen3-embedding) |
| `nomic-embed-text` | embeddings | 274 MB | 2K | 768 (model card) | [ollama.com/library/nomic-embed-text](https://ollama.com/library/nomic-embed-text) |
| `bge-m3` | embeddings, 100+ languages | 1.2 GB | 8K | 1024 (model card) | [ollama.com/library/bge-m3](https://ollama.com/library/bge-m3) |
| `qwen2.5:7b` | chat, tools | 4.7 GB | 32K | | [ollama.com/library/qwen2.5](https://ollama.com/library/qwen2.5) |
| `qwen2.5:3b` | chat, tools, small | 1.9 GB | 32K | | [ollama.com/library/qwen2.5](https://ollama.com/library/qwen2.5) |

The GeForce RTX 5060 is a Blackwell card (compute capability 12.0): Ollama lists it for NVIDIA driver 550 or newer
([docs.ollama.com/gpu](https://docs.ollama.com/gpu); that page names no CUDA version). Code for compute capability 12.0 was first
shipped by CUDA Toolkit 12.8 ([NVIDIA CUDA 12.8 release notes](https://docs.nvidia.com/cuda/archive/12.8.0/cuda-toolkit-release-notes/index.html)),
whose Linux driver floor is 570.117, so a self-built llama.cpp or vLLM needs CUDA 12.8 or newer and a 570-series driver or newer, and an
Ollama build is current enough when `ollama ps` shows the model on the GPU. A desktop that holds VRAM (browsers, a compositor) leaves less of the 8 GB to the model;
a model that does not fit runs partly on the CPU (`ollama ps` shows the split) and is slower, not wrong.

An opt-in check against a real server lives in `test/local-smoke.test.ts`: it runs when something answers on `LOCAL_AI_BASE_URL`
(default `http://localhost:11434/v1`), embeds with `qwen3-embedding:8b` when it is already pulled, chats when a chat model is,
and skips otherwise. It never pulls a model.

## Run it as a gateway

One process (one container) holds the pool, the virtual keys and the admin API. The package declares no `bin` (the
harness has one CLI); the process entry is `dist/gateway/run.js`, and `main(argv, io)` from `@starci/ai-router/cli` runs
the same commands in process:

```sh
node node_modules/@starci/ai-router/dist/gateway/run.js serve --config pool.yaml
# {"listening":"http://0.0.0.0:8080"}
```

### The config file

YAML (or JSON, by the `.json` extension). It is the pool of the [Configuration reference](#configuration-reference) plus
a `gateway` section; every secret is a reference by name, `{ env: NAME }` or `{ file: path }` (a mounted Docker or
Kubernetes secret, re-read at each attempt so rotation needs no restart). A field that would hold a secret's value
(`apiKey`, `value`, `token`, ...) or a provider header that would carry one (`authorization`, `x-api-key`, ...) is
refused when the file loads, as is any unknown field.

```yaml
gateway:
  port: 8080                     # default 8080; or derive it from the app: appPort: 3001 (+ portOffset, default 1) serves on 3002
  host: 0.0.0.0                  # default 127.0.0.1; 0.0.0.0 in a container
  adminToken: { env: AI_ROUTER_ADMIN_TOKEN }   # absent: the admin API is off
  keyStore: { type: sqlite, path: /data/keys.sqlite }   # or { type: memory }; a relative path is from this file
  maxBodyBytes: 4194304          # default 4 MiB
stateStore: { type: sqlite, path: /data/state.sqlite }  # breakers and blacklists survive a restart; default memory
providers:
  - id: anthropic
    kind: anthropic              # base URL, x-api-key auth and the Messages adapter come with the kind
    keysFromEnv: ANTHROPIC       # ANTHROPIC_API_KEY, ANTHROPIC_API_KEY_2, ... and their _FILE twins
    models: [{ id: claude-sonnet-5-5, aliases: [smart] }]
  - id: openai
    kind: openai
    keys:
      - { alias: team-a, env: OPENAI_KEY_A }
      - { alias: team-b, file: /run/secrets/openai_key_b, maxConcurrency: 8 }
    models:
      - { id: gpt-4o-mini, aliases: [fast], cost: { input: 0.15, output: 0.6 } }
      - { id: gpt-4o, aliases: [smart], cost: { input: 2.5, output: 10 } }
      - { id: text-embedding-3-small, capabilities: [embeddings] }
  - id: openrouter
    baseUrl: https://openrouter.ai/api/v1
    keys: [{ alias: or-1, env: OPENROUTER_KEY }]
    models: [{ id: openai/gpt-4o-mini, aliases: [fast] }]
defaults: { fallbacks: [smart], deadlineMs: 60000 }
profiles:
  chat: { model: fast, fallbacks: [smart] }
  grading: { model: smart, allowFallback: false, maxAttempts: 3 }
```

### Routes

| route | auth | does |
|---|---|---|
| `POST /v1/chat/completions` | virtual key | a chat completion; `stream: true` answers OpenAI `chat.completion.chunk` events over SSE ending with `data: [DONE]` |
| `POST /v1/embeddings` | virtual key | an embeddings response |
| `POST /v1/messages` | virtual key (as `x-api-key`, or a bearer token) | an Anthropic message, untranslated, from an Anthropic provider; `stream: true` answers Anthropic's own events |
| `GET /v1/models`, `GET /v1/models/{id}` | virtual key | the profiles and pool models (ids and aliases) this key may call, each with `kind` (the protocol of its first candidate), `kinds`, `serves` and, for embeddings, `dimensions` |
| `GET /health` | none; the admin token adds the pool's breakers and keys | `{ "status": "ok" }`, or `degraded` when no provider has a usable key |
| `/admin/keys...` | admin token | the [admin API](#admin-api) |

A request's `model` names a profile (`chat`) or a pool model by id or alias (`gpt-4o-mini`, `fast`); a profile wins
when a name is both. A profile call routes by the profile's policy; a direct model call falls back only to the pool
defaults' fallbacks that the key may call itself. The answer is the provider's body without the router's `routing`
(which names a key); the lane that answered is inside its usage, `usage.served = { provider, model, attempts, cost? }`,
on every route, unary and streamed (the final usage chunk; the `message_start` event of an Anthropic stream). The
response carries `x-request-id` (the client's own when it sends a well-formed one no call in flight uses, so an app in
the router's process can match the call to the router's events; it must be unique per call), and a unary one
`x-ai-router-provider`, `x-ai-router-model`, `x-ai-router-attempts` and `x-ai-router-cost`. A request header
`x-ai-router-kind: openai` (or `anthropic`) keeps a chat call on the providers of that protocol. For a stream the gateway always asks the provider for usage (for accounting) and forwards the
usage chunk only when the client set `stream_options.include_usage`. Nothing is sent before the first chunk, so a pool
failure before the first token is an ordinary error response; after it, the stream ends with an OpenAI error event.

Errors are OpenAI error objects, `{ "error": { "message", "type", "param", "code" } }`. One that comes from the pool also
has `outcome`, `not_made` or `unknown` ([a request is paid once](#a-request-is-paid-once)). With `unknown` the answer
carries `x-should-retry: false`: the SDKs of OpenAI and Anthropic ask again after a 5xx by themselves, up to twice, and
obey that header. A client that does not know it (LangChain's own `maxRetries`, a hand-written loop) reads `outcome`. No
header arrives when the connection to the gateway itself breaks or the SDK's own timeout passes, and then those two ask
again as well: a caller that must not pay twice sets `maxRetries: 0` in any SDK.

When the router knows who failed, the error object also has `provider`, `model` and `upstream_status`, the status the
last attempt's provider answered (none for an error inside a 200 stream), in both shapes and in the event a stream ends
with. Its `error_class` is the router's class of the failure (`timeout`, `network`, `rate_limit`, ...): it tells a slow
provider from a busy one where both are a 502. They are absent when the gateway refused the call itself. No field names the key; `message` is the router's, which
may name key aliases (of a pool whose keys are all blacklisted), never a value.

| status | code | when |
|---|---|---|
| 400 | `invalid_json`, `invalid_request`, `missing_model`, `model_not_supported` | a body the gateway cannot route |
| 401 | `missing_api_key`, `invalid_api_key` | no key, an unknown, revoked or disabled key |
| 403 | `model_not_allowed` | a profile or model the key is not bound to |
| 404 | `model_not_found`, `not_found` | a name the pool does not serve, an unknown route |
| 413 | `request_too_large` | a body past `maxBodyBytes`; it is read to its end first (256 MiB past the limit at most), so that the client hears the answer |
| 429 | `requests_per_minute_exceeded`, `tokens_per_day_exceeded`, `cost_per_day_exceeded`, `cost_per_month_exceeded` | the key's quota, with `Retry-After` |
| 4xx | `upstream_invalid_request` | the provider refused the request (its status and message, e.g. a context-length error) |
| 502 | `upstream_error` | a provider failed, or did not answer (`outcome: "unknown"`), or all of them were overloaded |
| 503 | `pool_unavailable`, `pool_rate_limited` | no lane can serve it, or every key is rate limited (`Retry-After` when known); over a [live router](#keys-that-change-while-the-app-runs), also a name the calling key is bound to that the pool has not got right now (`outcome: "not_made"`) |
| 503 | `pool_quota_exhausted`, `pool_auth_failed` | every key that could serve is blacklisted: its quota or credit spent, or its secret refused (`Retry-After` until the first returns, else 300) |
| 504 | `pool_timeout` | the policy's deadline passed |

### Virtual keys

The gateway issues its own keys, `sk-starci-<label>-<48 hex>`, and stores only their SHA-256: the secret is shown once,
when the key is created or rotated, and never again. Each key is bound to:

| field | meaning | default |
|---|---|---|
| `label` | lowercase letters, digits, `_`; part of the secret | required |
| `owner` | free text naming who holds it | none |
| `profiles` | profile names it may call, or `["*"]` | `[]` |
| `models` | pool model ids or aliases it may call directly, or `["*"]` | `[]` (at least one profile or model) |
| `allowFallback` | `false` pins every call to the profile's or named model | `true` |
| `quota.requestsPerMinute` | requests per UTC minute | none |
| `quota.tokensPerDay` | prompt plus completion tokens per UTC day | none |
| `quota.costPerDay`, `quota.costPerMonth` | estimated cost per UTC day or month, from usage and the model's `cost` (a model without one counts 0) | none |
| `enabled` | a disabled key answers 401 until enabled | `true` |

Tokens and cost are counted after a call, so a quota stops the request after the one that crossed it. Every request a
key makes is accounted per UTC day: requests, successes, failures, prompt and completion tokens, estimated cost, summed
latency and the outcomes (`success`, `error:<class>`, `rejected:<code>`). No prompt, response or end-user identifier is
stored.

Keys live in a key store. `{ type: memory }` loses them on restart; `{ type: sqlite, path }` is the durable store
(`node:sqlite`, WAL, several processes may share the file). Another database implements the exported `KeyStore`
interface; `KEY_STORE_SCHEMA` is the reference schema (it carries over to Postgres with `BIGINT` times,
`DOUBLE PRECISION` cost and `JSONB` lists).

### Mounted keys

An app that already holds a key's secret (an env variable, a mounted secret file) mounts it with `mountedKeys`, so a
deploy needs no `keys create`. A mounted key is never written to the store: the gateway reads each secret once at
startup, keeps only its SHA-256 and bindings in memory, and authenticates a bearer token against the mounted keys before
the store.

```ts
AiRouterGatewayModule.registerAsync({
    useFactory: async () => ({
        keys: await openSqliteKeyStore("/data/keys.sqlite"),
        mountedKeys: [
            // The secret is sk-starci-<label>- and at least 32 letters, digits, "_" or "-": openssl rand -hex 24
            { label: "app_one", secret: () => readFileSync("/run/secrets/app_one_ai_key", "utf8").trim(), profiles: ["chat"], owner: "app-one", quota: { costPerMonth: 20 } },
        ],
        listen: true,
    }),
})
```

| case | what happens |
|---|---|
| a request bears the secret | it authenticates as the mounted key, with its bindings and quota |
| the key's id | `key_` and 16 hex of `sha256("mounted:<label>")`: stable per label, so its quota counters and usage rows carry over a new secret and every deploy |
| a new secret for the label, or new bindings | change it and redeploy; the old secret answers 401 |
| `GET /admin/keys`, `GET /admin/keys/{id}`, usage | listed and read like a stored key, with `mounted: true` |
| revoke, rotate or update (`PATCH`) | refused, 409 `key_mounted` (`KeyAdminError` code `mounted`): it changes by changing the secret and redeploying |
| a secret not starting with `sk-starci-<label>-`, too short after it, or a function that throws | `createGateway` throws `MountedKeyError` (`invalid`); the Nest module fails at init |
| `profiles` or `models` as a function | read at each request and each listing, so names follow the app without a restart; not checked against the pool at the start. Only mounted keys take one, never a stored key or the admin API |
| such a function that throws or answers no list of names | the key may call nothing for that request (403 `model_not_allowed`), and `onError` of the gateway is told |
| a label given twice | `MountedKeyError` (`duplicate_label`) |
| a stored key holds the same secret or the same id | `ready()` rejects with `MountedKeyError` (`collision`); `listen`, `handle` and the Nest module wait for `ready()`, so the app refuses to start |

A refusal names the label and key id, never the secret, and drops the cause of a secret function that threw (its
message may quote what it read). The key's `hint` shows the last four characters, as for every key.

### Admin API

Guarded by `Authorization: Bearer <admin token>` (403 `admin_disabled` when no token is configured).

| route | does |
|---|---|
| `POST /admin/keys` | create from a key spec; 201 `{ key, secret }` |
| `GET /admin/keys` | list (never a secret or hash), mounted keys with `mounted: true` |
| `GET /admin/keys/{id}`, `PATCH /admin/keys/{id}` | read, or change bindings (`owner`, `profiles`, `models`, `allowFallback`, `quota`, `enabled`) |
| `POST /admin/keys/{id}/revoke` | revoke for good |
| `POST /admin/keys/{id}/rotate` | new secret, same id, bindings and usage; 200 `{ key, secret }` |
| `GET /admin/keys/{id}/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` | day rows and totals (default: this month) |

### CLI

```sh
RUN="node node_modules/@starci/ai-router/dist/gateway/run.js"
$RUN keys create --label chat_app --profiles chat --rpm 60 --cost-per-month 20 --config pool.yaml
$RUN keys list   --config pool.yaml
$RUN keys usage  key_1a2b3c4d5e6f7a8b --from 2026-10-01 --config pool.yaml
$RUN keys rotate key_1a2b3c4d5e6f7a8b --url http://gateway:8080      # admin token from AI_ROUTER_ADMIN_TOKEN
$RUN keys revoke key_1a2b3c4d5e6f7a8b --url http://gateway:8080 --admin-token-env MY_ADMIN_TOKEN
```

`keys create|list|get|update|revoke|rotate|usage` run on the config's durable store directly (`--config`), or through a
running gateway's admin API (`--url`, required for a memory store). Every command prints JSON; `--help` lists
the flags.

### Call it from any OpenAI client

LangChain (JS):

```ts
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai"

const llm = new ChatOpenAI({
    model: "chat", // a profile, or a pool model such as "gpt-4o-mini"
    apiKey: process.env.STARCI_AI_KEY, // sk-starci-...
    maxRetries: 0, // the gateway tries again by itself
    configuration: { baseURL: "http://127.0.0.1:3002/v1" },
})
// Always .stream(): invoke() takes an answer that was cut on the way for a whole one, and loses the tokens of one it cannot parse.
let reply
for await (const piece of await llm.stream("Explain closures in one paragraph.")) reply = reply === undefined ? piece : reply.concat(piece)
console.log(reply?.text, reply?.response_metadata.finish_reason, reply?.usage_metadata)

const embeddings = new OpenAIEmbeddings({ model: "text-embedding-3-small", apiKey: process.env.STARCI_AI_KEY, configuration: { baseURL: "http://127.0.0.1:3002/v1" } })
```

LangChain (Python): `ChatOpenAI(model="chat", api_key=..., base_url="http://127.0.0.1:3002/v1")`.

The OpenAI SDK, or any compatible client:

```ts
import OpenAI from "openai"

const client = new OpenAI({ apiKey: process.env.STARCI_AI_KEY, baseURL: "http://127.0.0.1:3002/v1" })
const completion = await client.chat.completions.create({ model: "chat", messages: [{ role: "user", content: "hi" }] })
```

```sh
curl http://127.0.0.1:3002/v1/chat/completions -H "Authorization: Bearer $STARCI_AI_KEY" \
  -H "content-type: application/json" -d '{"model":"chat","stream":true,"messages":[{"role":"user","content":"hi"}]}'
```

### LangChain clients by name

An app that uses LangChain asks `@starci/ai-router/langchain` for the client of a name and never builds a provider
client itself. `kind` is the wire protocol the gateway serves that name through (`openai` for every OpenAI-compatible
provider, `anthropic` for an Anthropic one); the common path uses `model` and never reads it.

```ts
import { createRoutedModels, usageOf } from "@starci/ai-router/langchain"
import { createAgent } from "langchain"

const ai = createRoutedModels({ gatewayUrl: "http://127.0.0.1:3002", virtualKey: process.env.STARCI_AI_KEY ?? "", fetch: platformFetch, timeoutMs: 120_000 })

const picked = await ai.chat("auto-heavy") // a pool model id, an alias or a profile
const agent = createAgent({ model: picked.model, tools }) // a ChatAnthropic or a ChatOpenAI: the agent does not care
const reply = await picked.model.invoke(messages)
usageOf(reply) // { inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens, reasoningTokens, model, provider, cost }

if (picked.kind === "anthropic") {
    // a provider's own feature, on its own client: automatic prompt caching as a call option
    await picked.model.invoke(messages, { cache_control: { type: "ephemeral" } })
}

const next = picked.fallbacks[0] // the same name through its other protocol, for the app's own retry
const { embeddings, dimensions } = await ai.embeddings("embed")
```

- `ai.chat(name, { timeoutMs?, maxTokens?, fields? })` reads the gateway's `GET /v1/models` once (again when a name is
  unknown, or on `ai.refresh()`) and builds the client: `maxRetries: 0` (the router fails over between keys and
  providers; the app owns its tries), usage on streams, the injected `fetch`, the timeout. `fields.openai` and
  `fields.anthropic` are extra constructor fields of that kind's client.
- A profile whose candidates span two protocols is the client of its first candidate's protocol; `fallbacks` holds the
  other protocols' clients in the order the pool tries them, each kept on its own protocol's providers. Moving to one
  is the app's retry.
- `usageOf(reply)` has one shape for both kinds, unary and streamed (the chunks added up): `inputTokens` is the prompt
  billed at the full price, beside the cache reads and writes; `model` and `provider` are the pool's ids of the lane
  that answered.
- `@langchain/openai`, `@langchain/anthropic` and `@langchain/core` are optional peer dependencies, imported when a kind
  is first built: install the ones the pool's protocols need. A refusal is a `RoutedModelsError` with a code
  (`ROUTED_NAME_UNKNOWN`, `ROUTED_CATALOG_UNAVAILABLE`, `ROUTED_KIND_UNSUPPORTED`, `ROUTED_NOT_CHAT`,
  `ROUTED_NOT_EMBEDDINGS`, `ROUTED_PACKAGE_MISSING`).
- A new protocol is one interface member and one factory: `declare module "@starci/ai-router/langchain" { interface
  RoutedChatKinds { gemini: ChatGoogle } }` and `registerChatKind("gemini", async (context) => new ChatGoogle(...))`.

### Call it from an Anthropic client

`POST /v1/messages` speaks the Anthropic Messages protocol under the same virtual key, sent as `x-api-key`. The request
reaches an Anthropic provider untranslated (cache breakpoints, thinking blocks, betas), the answer and the stream events
come back as the provider sent them, and errors are in Anthropic's shape. A name only an OpenAI-protocol provider serves
is refused 400 `model_not_supported`.

```ts
import Anthropic from "@anthropic-ai/sdk"

const client = new Anthropic({ apiKey: process.env.STARCI_AI_KEY, baseURL: "http://127.0.0.1:3002", maxRetries: 0 })
const message = await client.messages.create({ model: "sonnet", max_tokens: 16000, messages: [{ role: "user", content: "hi" }] })
```

### Deploy

One container or process: `node node_modules/@starci/ai-router/dist/gateway/run.js serve --config
/etc/ai-router/pool.yaml` as its command, `host: 0.0.0.0` in the config, the port published,
a volume for the SQLite file, and SIGTERM for a graceful stop. The environment holds only what the config names: the
upstream key variables (`OPENAI_KEY_A`, `OPENROUTER_KEY`, ... or mounted files), and the admin token variable
(`AI_ROUTER_ADMIN_TOKEN` by convention). The CLI's `--url` mode reads the admin token from `AI_ROUTER_ADMIN_TOKEN`
unless `--admin-token-env` names another variable. Breakers and headroom are per process unless the pool's `store` is
shared; run one gateway per pool, or several behind a load balancer sharing the SQLite file on one host.

### Plain Node and in-process hosting

```ts
import { createGateway, createRouter, openSqliteKeyStore } from "@starci/ai-router/gateway"

const router = createRouter(pool) // the same engine AiRouterService wraps: chat, stream, embeddings, health, stats, on, reset, catalog
const gateway = createGateway(router, { keys: await openSqliteKeyStore("keys.sqlite"), adminToken: () => process.env.AI_ROUTER_ADMIN_TOKEN })
await gateway.listen(8080, "0.0.0.0") // or mount gateway.handle on an existing node:http, Express or Nest adapter
```

In a Nest app, `AiRouterGatewayModule` fronts a registered router (the default one, or `name` for a named one) and
listens on its own port when `listen` is given, closing at shutdown; the gateway is injected with
`@InjectAiRouterGateway(name?)` (token `AI_ROUTER_GATEWAY`):

```ts
@Module({
    imports: [
        AiRouterModule.register({ isGlobal: true, ...pool }),
        AiRouterGatewayModule.registerAsync({
            useFactory: async () => ({ keys: await openSqliteKeyStore("/data/keys.sqlite"), adminToken: () => process.env.AI_ROUTER_ADMIN_TOKEN, listen: true }),
        }),
    ],
})
export class AppModule {}
```

#### The port convention

The gateway's port is derived from the app's, so nobody configures it by hand. The StarCi port convention is
`basePort + portOffset`: the front end is base+0 (3000), the API is base+1 (3001), and the gateway is the API's port
plus an offset, 1 by default (3002).

| `listen` | gateway listens on |
|---|---|
| `true` | the app's port + 1, on `127.0.0.1` |
| `{ offset?: n, host?: h }` | the app's port + `n` (default 1, at least 1), on `h` (default `127.0.0.1`) |
| `{ port: p, host?: h }` | `p`, explicitly; the app's port is not read |
| absent | nothing; mount `gateway.handle` yourself |

The app's port is the port its HTTP server is actually bound to. Nest bootstraps before `app.listen` binds, so the
module waits for the server's `listening` event (or reads the address at once when it is already bound) and then
starts the gateway; a failure to bind the gateway's port (`EADDRINUSE`) goes to the `onError` option, not out of
`app.listen`. With an explicit `{ port }` the gateway is opened in the bootstrap, before the app listens, and a port it
cannot bind fails the start: give that where an app without its gateway must not run, as in a rolling update. An application with no HTTP server (a standalone context) reads `PORT` instead; with neither, bootstrap
fails with an `AiRouterError` saying the port is unknown and `listen.port` is the way out. The host is local to the app
(`127.0.0.1`) and is `0.0.0.0` only when you set it. With `serve`, `gateway.appPort` plus `gateway.portOffset`
(default 1) does the same; it cannot be combined with `gateway.port`.

A client of an API on 3001 uses `http://127.0.0.1:3002/v1` as its OpenAI base URL: LangChain (below) or any
OpenAI-compatible agent, with a virtual `sk-starci-...` key as its API key.

## Use it in a Nest app

The module follows the Nest configurable-module shape: `AiRouterModule.register(options)` or
`AiRouterModule.registerAsync(...)`, registered once at the app root. The options are the pool
([Configuration reference](#configuration-reference)) plus `on` (one handler per [event](#observability)), and the
extras `isGlobal` (default `false`) and `name` (for [several pools](#named-pools)).

```ts
import { Module } from "@nestjs/common"
import { AiRouterModule } from "@starci/ai-router"

@Module({
    imports: [
        AiRouterModule.register({
            isGlobal: true,
            providers: [
                {
                    id: "openai",
                    baseUrl: "https://api.openai.com/v1",
                    keys: [
                        { alias: "team-a", env: "OPENAI_KEY_A" },
                        { alias: "team-b", env: "OPENAI_KEY_B", maxConcurrency: 8 },
                    ],
                    models: [
                        { id: "gpt-4o-mini", aliases: ["fast"], contextWindow: 128_000, cost: { input: 0.15, output: 0.6 } },
                        { id: "gpt-4o", aliases: ["smart"], cost: { input: 2.5, output: 10 } },
                        { id: "text-embedding-3-small", capabilities: ["embeddings"] },
                    ],
                },
                {
                    id: "openrouter",
                    baseUrl: "https://openrouter.ai/api/v1",
                    keys: [{ alias: "or-1", env: "OPENROUTER_KEY" }],
                    models: [{ id: "openai/gpt-4o-mini", aliases: ["fast"] }],
                },
            ],
            defaults: { model: "fast", fallbacks: ["smart"], deadlineMs: 60_000 },
            profiles: { strict: { model: "smart", allowFallback: false, maxAttempts: 3 } },
        }),
    ],
})
export class AppModule {}
```

When the options come from another provider, use `registerAsync` with `imports`, `inject` and `useFactory`, or
`useClass` / `useExisting` with a class whose `createAiRouterOptions()` returns them. With `@nestjs/config`:

```ts
import { ConfigModule, ConfigService } from "@nestjs/config"
import { AiRouterModule } from "@starci/ai-router"

AiRouterModule.registerAsync({
    isGlobal: true,
    imports: [ConfigModule],
    inject: [ConfigService],
    useFactory: (config: ConfigService) => ({
        providers: [
            {
                id: "openai",
                baseUrl: config.getOrThrow<string>("OPENAI_BASE_URL"),
                keys: [{ alias: "main", resolve: () => config.get<string>("OPENAI_API_KEY") }],
                models: [{ id: "gpt-4o-mini", aliases: ["fast"] }],
            },
        ],
        defaults: { model: "fast" },
    }),
})
```

The router is created, and its pool validated, when Nest instantiates the module, so a bad pool fails the bootstrap
with an `AiRouterError` of class `config` naming the problem.

## Inject and call

Each registration provides:

| Token | Value | Inject with |
| --- | --- | --- |
| `AiRouterService` | the service: `chat`, `stream`, `embeddings`, `health`, `stats`, `on`, `reset`, and `router` | the constructor type, or `@InjectAiRouterService()` |
| `AI_ROUTER` | the raw `AiRouter` the service delegates to | `@InjectAiRouter()` |

```ts
import { Injectable } from "@nestjs/common"
import { AiRouterService } from "@starci/ai-router"

@Injectable()
export class SummaryService {
    constructor(private readonly ai: AiRouterService<"strict">) {}

    async summarise(text: string): Promise<string> {
        const reply = await this.ai.chat({ messages: [{ role: "user", content: `Summarise: ${text}` }] }, { profile: "strict" })
        return reply.choices[0]?.message.content ?? "" // reply.routing: provider, key alias, model, attempts, cost
    }

    embed(input: string[]) {
        return this.ai.embeddings({ model: "text-embedding-3-small", input })
    }
}
```

The service's type parameter names the profiles a call may select, so `{ profile: "strcit" }` does not compile; type
the options the same way (`AiRouterModuleOptions<"strict">`) to keep the two in step.

| member | does |
|---|---|
| `chat(request, options?)` | sends a chat-completions request; resolves to the OpenAI completion plus `routing` |
| `stream(request, options?)` | returns an async iterable of OpenAI chunks, with `requestId`; see [Streaming](#streaming) |
| `embeddings(request, options?)` | sends an embeddings request; resolves to the OpenAI response plus `routing` |
| `health()` | reads every breaker, blacklisted key (reason and until), headroom, budget spend and latency EWMA |
| `stats()` | this process's counters: requests, attempts, failures by class, tokens and cost per lane |
| `on(event, handler)` | subscribes to `attempt`, `request`, `breaker`, `key-disabled` or `key-restored` until shutdown; returns the unsubscribe function |
| `reset(target?)` | closes breakers, lifts blacklists and clears headroom for everything, one provider or one key |
| `catalog()` | the pool's profiles (resolved model and fallbacks) and models (ids, aliases, providers), with no key |

`options` is `{ profile?, policy?, signal?, requestId?, headers? }`. `requestId` (generated when absent) is sent as
`x-request-id` and `idempotency-key` on every attempt of the call. No provider's page promises to deduplicate by it, so the
router never counts on that.
`headers` adds headers to this call; it can never replace `authorization`.

Every failure is an `AiRouterError`, a `DomainError` of `@starci/common` whose `code` is `AI_ROUTER_` and its class in upper case
(`AI_ROUTER_QUOTA`; the table is `AI_ROUTER_ERROR_CODES`) and whose `message` is the sentence. It carries `errorClass`, `outcome`, `retryable` (never `true` when the outcome is `unknown`), `status`, `provider`, `key` (alias), `model`,
`requestId`, `attempts` (every failed attempt: where, why and its own `outcome`), `afterFirstToken` and `retryAt` (when a 429 said to
come back). `KeyAdminError` and `MountedKeyError` are `DomainError`s too, coded by the values listed for the gateway keys below.

On application shutdown (`app.close()`, or a signal after `enableShutdownHooks()`), the service aborts every call still
in flight through it (a stream ends with `cancelled`), rejects later calls as `cancelled`, and releases the `on`
handlers and every handler it subscribed. Calls made on the raw `AI_ROUTER` are the caller's to cancel.

## Named pools

Give each registration a `name` to hold several pools in one app; its tokens become `AI_ROUTER:<name>` and
`AiRouterService:<name>` (`getAiRouterToken(name)`, `getAiRouterServiceToken(name)`), injected by name:

```ts
imports: [
    AiRouterModule.register({ name: "chat", isGlobal: true, ...chatPool }),
    AiRouterModule.registerAsync({ name: "embed", isGlobal: true, imports: [ConfigModule], inject: [ConfigService], useFactory: embedPool }),
]

constructor(
    @InjectAiRouterService("chat") private readonly chat: AiRouterService,
    @InjectAiRouterService("embed") private readonly embed: AiRouterService,
) {}
```

A named registration provides no default instance; `@InjectAiRouterService()` without a name needs an unnamed one.

## Keys that change while the app runs

When keys are added, switched off or removed while the app runs, register the live form once and give it a `source`:
`providers`, `defaults` and `profiles` come from it, and everything else (the state store, the resilience and selection
settings, `fetch`, `telemetry`) is fixed for the life of the router. Never make a second router for a change.

```ts
interface PoolSource {
    read(): LivePool | Promise<LivePool> // { providers, defaults?, profiles? }: the whole pool as it is now
    subscribe(changed: () => void): () => void // call `changed` after a change; return what ends the subscription
}
```

With the module (`register` or `registerAsync`, named pools too), `KeyStore` standing for wherever the app keeps keys:

```ts
AiRouterModule.registerAsync({
    isGlobal: true,
    inject: [KeyStore],
    useFactory: (store: KeyStore) => ({
        source: {
            async read() {
                const keys = await store.enabledKeys() // [{ alias, secret }]
                return {
                    providers: keys.length === 0 ? [] : [{ id: "openai", kind: "openai", keys: keys.map(({ alias, secret }) => ({ alias, resolve: () => secret })), models: [{ id: "gpt-4o-mini" }] }],
                }
            },
            subscribe: (changed) => store.onChange(changed),
        },
        onReloadError: (error) => logger.error(error),
    }),
})
```

In plain Node:

```ts
import { createLiveRouter, followPool } from "@starci/ai-router/gateway"

const router = createLiveRouter({ providers: [] })
const followed = followPool(router, source, (error) => console.error(error))
await followed.ready
// router.chat(...) as with createRouter; followed.stop() when the app ends
```

`followPool` subscribes before the first read, never reads twice at once, and after changes that came in during a read
reads exactly once more, so the last state wins. After `stop()` (the module calls it at shutdown) a read still in flight
changes nothing. A later read that fails leaves the pool as it was; one that gives an invalid pool is refused as
`replace` refuses it (below). Both call `onReloadError` (`onError` of `followPool`) with an `AiRouterError` of class
`config`, whose message says what became of the pool; the source's own error is not passed on, since it may quote what
it read, so the source logs it if the app needs it. The first read:

- **without `onReloadError`**, a failed or invalid one fails the app at init (rejects `ready`) with that error;
- **with `onReloadError`**, it goes there, the app starts with an empty pool, and the next change reads again.

`router.replace(pool)` is the same swap without a source. It validates first and changes the pool in one step:

- A pool may hold no provider. Every call then fails `no_candidate` ("the pool holds no provider"), and `catalog()`,
  `availableModels()` and `health()` answer empty.
- Taking a key out always works. A provider left without a key is out (a `local` one needs none), and what the profiles
  and the defaults name that no provider left serves is cut from them as `poolFromEnv` does: the next candidate leads,
  unless the profile is `pinned` or has `allowFallback: false`. A profile with nothing left is not in the pool until a
  key brings it back. A misspelt model is cut the same way, without an error: check the names a person may type.
- A pool that is wrong in itself (an id or alias twice, a key without a source, a bad URL or number) throws, and **a
  removed key still goes**: every provider and key alias of the old pool that the new one does not name is taken out (a
  provider named without a key too, unless it is `local`), with what the profiles named of it. Everything else stays as
  it was: addresses, models, profiles, and the old source of an alias still named (its new secret is not taken, since it
  could be sent to an old address). The message ends "the pool stays, without the keys the new one does not name". An
  answer that cannot be read at all (`undefined`, no list of providers) changes nothing: "the pool stays as it was". Keep
  a key's `resolve` to the value it was read with, or the old pool reads the new one.
- A call naming a profile or model the pool has not got right now is `no_candidate`, not the `config` error of
  `createRouter`.
- The state store, the event subscriptions, the totals and the in-flight counts stay. A blacklisted key stays out while
  its alias and secret are unchanged; a new secret under the same alias comes back.
- A request already sent finishes and is counted. A later attempt of that call uses only keys and models still in the
  pool, with their current configuration, and never one added since; a call waiting for capacity looks again.

A gateway over a live router reads the catalog at each request, so its model list, routing and admin key checks follow
the pool. A [mounted key](#mounted-keys) may then name profiles and models the pool has not got yet (a static router
refuses that at start, which also catches a misspelt name); calling one answers 503 `pool_unavailable` until the pool
has it. Hand `createGateway` the live router itself, not a wrapper of it: `replace` is how it knows.

## Configuration reference

| field | meaning | default |
|---|---|---|
| `providers[].id` | a name, unique, without `/` | required |
| `providers[].kind` | `anthropic`, `openrouter`, `qwen`, `deepseek`, `openai`, `gemini`, `groq`, `local` or `openai-compatible`: protocol, auth header, default base URL, embeddings support and error classification ([provider matrix](docs/design.md#provider-matrix)) | `openai-compatible` |
| `providers[].baseUrl` | the URL the API paths hang from (`.../v1`) | the kind's; required for `openai-compatible` |
| `providers[].headers` | extra headers for every request (the auth header, `authorization` or `x-api-key`, is ignored here) | none |
| `providers[].weight` | multiplies the round-robin share of every lane of the provider | 1 |
| `providers[].maxConcurrency` | in-flight requests across the provider's keys, in this process | unbounded |
| `providers[].defaultMaxTokens` | the `max_tokens` sent to Anthropic, which requires one, when neither the request nor the model's `params` sets one | 16000 |
| `providers[].thinking` | on an `anthropic` provider: `drop` never sends an answer's thinking blocks back; `replay` sends a tool-calling turn back as it was received | `drop` |
| `providers[].budget` | `{ costPerDay?, costPerMonth? }` in the models' cost unit; past it the provider is out until the next UTC day or month | none |
| `providers[].keys[]` | `{ alias, env }` or `{ alias, resolve }`, plus `weight`, `maxConcurrency` (`keysFromEnv` builds them) | at least one |
| `providers[].models[]` | `{ id, aliases?, contextWindow?, cost?, capabilities?, weight?, identity?, dimensions?, params?, omit?, forcedToolUse?, cacheControl? }` | at least one |
| `defaults` | the policy every call starts from | none |
| `profiles` | named policies a call selects with `{ profile }` | none |
| `resilience.keyBreaker` | `{ failureThreshold, cooldownMs, maxCooldownMs }` per key | 3, 15000, 300000 |
| `resilience.providerBreaker` | the same per provider, fed by all its keys | 8, 30000, 300000 |
| `resilience.backoff` | `{ baseMs, factor, maxMs }` between attempts after a transient failure | 100, 2, 5000 |
| `resilience.authDisableMs` | how long a key whose secret was refused stays out; `null` until its secret changes or `reset()` | `null` |
| `resilience.rateLimitCooldownMs` | a 429's cooldown when it has no `retry-after` | 10000 |
| `resilience.quotaBlacklistMs` | how long a key whose quota is spent stays out when the provider names no window | 21600000 (6 h) |
| `selection.latencyTolerance`, `latencySlackMs` | how far above the best latency EWMA a lane still ties | 1.5, 50 |
| `selection.ewmaAlpha` | the weight of the newest latency sample | 0.3 |
| `selection.lowHeadroom` | remaining requests at or below which a lane is used only when nothing else is | 1 |
| `telemetry.includeContent` | adds request and response bodies to `attempt` events | `false` |
| `store`, `storeNamespace` | where shared state lives, and its key prefix | in memory, `ai-router` |
| `fetch` | the `fetch` to use (a proxy agent, a test double) | global `fetch` |
| `random` | the jitter source | `Math.random` |

A model's `id` is the name sent to the provider; a caller may name it by `id` or any alias, and an alias shared by
several providers makes them interchangeable for that call. `cost` is per one million tokens, `input` and `output`
plus the optional `cacheRead`, `cacheWrite` and `cacheWrite1h` (each `input` when left out), in whatever unit you
budget in. `params`, `omit`, `forcedToolUse` and `cacheControl` shape the request for that model
([One model's shape](#one-models-shape-never-the-apps)). `capabilities` defaults to `chat`, `streaming`, `tools` and `json`; an embeddings model
declares `["embeddings"]` (refused on a kind with no embeddings API: `anthropic`, `deepseek`, `groq`). `identity` names
one model served under different ids (`openai/text-embedding-3-small` at OpenRouter is `text-embedding-3-small`), and
`dimensions` the vector length an embeddings model answers: a response of another length fails the attempt.

## Prompt caching

Mark cache breakpoints once, in the OpenAI shape; each lane receives them as its provider takes them, and a provider
that caches a prefix on its own (DeepSeek, OpenAI, Gemini, most OpenAI-compatible endpoints) receives none:

```ts
await router.chat({
    model: "auto-heavy",
    messages: [
        { role: "system", content: [
            { type: "text", text: craft, cache_control: { type: "ephemeral", ttl: "1h" } }, // the tools render before it
            { type: "text", text: shopRules, cache_control: { type: "ephemeral" } },
            { type: "text", text: stepGoal, cache_control: { type: "ephemeral" } },
        ] },
        ...conversation,
    ],
    tools,
    cache_control: { type: "ephemeral" }, // automatic: one breakpoint on the last cacheable block
})
```

A breakpoint sits on a content part, on a message (its last part), on a tool, or at the top level. Anthropic takes at
most four, the top-level one included: a request with more is refused as `invalid_request` before it is sent. `ttl` is
`"5m"` (the default) or `"1h"`. An `anthropic` provider and `anthropic/*` models on `openrouter` take breakpoints;
`cacheControl: true` on a model says its provider does too. [docs/design.md](docs/design.md#prompt-caching) has the
table per provider.

Usage reports the cache in one shape for every provider, and `cost` prices each part:

```ts
reply.usage
// { prompt_tokens: 10000, completion_tokens: 500, total_tokens: 10500,
//   prompt_tokens_details: { cached_tokens: 6000, cache_write_tokens: 3000, cache_write_1h_tokens: 1000 },
//   completion_tokens_details: { reasoning_tokens: 200 } }
// with cost: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, cacheWrite1h: 4 } (Claude Sonnet 5.5's list prices,
// per million tokens, read 2026-11-10): 1000 at 2, 6000 at 0.1, 2000 at 2.5, 1000 at 4, 500 at 10.
```

`prompt_tokens` is the whole prompt; the cache reads and writes are parts of it. A cache price a model does not declare
is its `input` price.

## One model's shape, never the app's

A request that fails over reaches the next model in that model's own shape, from the model's config:

```ts
{
    id: "claude-sonnet-5-5",
    cost: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, cacheWrite1h: 4 },
    params: { max_tokens: 32000, output_config: { effort: "medium" } }, // sent when the request sets none
    omit: ["temperature", "top_p", "top_k"], // never sent: this model refuses non-default sampling
    forcedToolUse: false, // a forced tool_choice becomes auto plus an instruction: this model refuses to be forced
}
```

With `forcedToolUse: false` a call is not guaranteed, so the caller checks that one was made and retries when none
was, as it would for any optional tool call.

On an `anthropic` provider, `thinking: "replay"` keeps the thinking blocks of an answer that calls tools in this
process and sends the turn back exactly as it was received on the next request of the loop, while the conversation
before it is unchanged; the default, `"drop"`, never sends them back, which the API accepts.
[docs/design.md](docs/design.md#thinking-with-tools) says why, and what a client that speaks the Anthropic protocol to
the gateway gets instead.

## Policies

A call's policy is `defaults`, then the selected profile, then `options.policy`, merged field by field (later wins).
The preferred model is the call policy's `model`, else the profile's, else the request's own `model`, else the
defaults'.

| field | meaning | default |
|---|---|---|
| `model` | the preferred model | the request's |
| `fallbacks` | models tried in order once the preferred one has no usable lane | none |
| `allowFallback` | `false` pins the call to the preferred model | `true` |
| `maxAttempts` | attempts across keys, providers and models | 4 |
| `repeatUnknown` | `true` lets the call go on after an attempt the provider may have done and billed ([a request is paid once](#a-request-is-paid-once)) | `false` |
| `timeoutMs` | one attempt (a stream: until the first token, then between chunks) | 60000 |
| `deadlineMs` | the whole call, waits and backoff included | 120000 |
| `budget.maxCost` | a model whose worst-case cost for this request is higher is no candidate | none |
| `providers` | restrict the call to these provider ids | all |
| `require` | capabilities needed beyond those the request implies | none |
| `candidates` | in place of `model` and `fallbacks`: ordered tiers of `{ model, provider?, weight? }`; a tier that is a list shares its load by weight; `allowFallback: false` keeps the first tier | none |
| `pinned` | a profile whose candidates are all one model `identity` and `dimensions` (refused at startup otherwise); a call cannot name another model | `false` |

A call's own `model` wins over a profile's candidates, except on a pinned profile. An embeddings call always stays on
the model identity of its first lane: another model is another vector space.

The request implies its own needs: `tools` needs `tools`, a non-text `response_format` needs `json`, `stream()` needs
`streaming`, `embeddings()` needs `embeddings`. A model is also no candidate when its `contextWindow` is smaller than
the estimated prompt (four characters a token) plus `max_tokens`. When nothing is left, the call fails at once with
class `no_candidate`.

## Selection

A candidate ("lane") is one provider, key and model. A lane is out while its key is disabled, its key's or provider's
breaker is open, a 429 cooldown holds it, its last reported remaining requests are 0 (or remaining tokens are below
the estimate) until the reported reset, or its key or provider is at its concurrency cap. Among the lanes left, tiers
decide, in order:

1. a lane this call has not tried yet;
2. the policy's model order (preferred, then each fallback);
3. a key this call has not tried yet, then a provider it has not tried yet;
4. enough headroom (lanes at `lowHeadroom` or below come last).

Within the first non-empty tier: the fewest in-flight requests on the key, then latency (lanes whose EWMA is within
`best * latencyTolerance + latencySlackMs`; a lane never measured stays in), then smooth weighted round-robin by
`provider.weight * key.weight * model.weight`. Equal keys therefore alternate deterministically rather than randomly.

When no lane is usable now but one will be before the deadline (a cooldown, a breaker, a concurrency slot), the call
waits for it rather than failing. When none will be, it fails at once with the class of the last failure (or
`no_candidate`) and `retryAt`.

## Resilience

| what happened | class | effect | another lane is asked |
|---|---|---|---|
| 429, or a rate error object | `rate_limit` | the lane (key and model) cools down until `retry-after` / `retry-after-ms`, else `rateLimitCooldownMs` | yes, at once, on another lane |
| 402, or a quota, credit or billing code or message (`insufficient_quota`, `billing_error`, `Arrearage`, ...; per provider in [the classification table](docs/design.md#error-classification)) | `quota` | the key is blacklisted until the provider's window ends (a monthly cap, a daily free tier), else `quotaBlacklistMs`, or until its secret changes; `key-disabled` event with the provider's `code` | yes, at once, on another key |
| 401, 403, an auth error object | `auth` | the key is blacklisted until its secret changes (or `authDisableMs`); `key-disabled` event | yes, at once, on another key |
| a resolver that returns nothing or throws, an unset env var | `auth` | the key is blacklisted with reason `missing` until a secret is set; nothing is sent | yes |
| 503 or 529 with an error of the provider's own, Groq's 498, any 5xx of Gemini and a 500 or 502 of Groq, which do not bill them | `transient` | counts toward the key's and the provider's breakers; a `retry-after` also cools the lane | yes, after backoff |
| a connection that was never opened (refused, no such host) | `network` | as transient | yes, after backoff |
| any other 5xx, 408, 409, 425, a 5xx with `x-should-retry: false` or without the provider's own JSON error (a proxy's), a 200 whose body is no answer | `transient` | as transient | no: outcome `unknown` |
| a redirect (3xx), which is not followed | `transient` | as transient | no: outcome `unknown` |
| an error object inside a 200 | the class of the error | the effect of that class | no: outcome `unknown` |
| a connection that broke | `network` | as transient | no: outcome `unknown` |
| attempt timeout | `timeout` | as transient | no: outcome `unknown` |
| broken or malformed stream | `stream` (or the streamed error's class) | as transient | no: outcome `unknown` |
| a `local` provider's 404 with a JSON error body (the model is not pulled) | `model_not_found` | none | no |
| 400, 404, 422, other 4xx, an invalid-request error object | `invalid_request` | none | no |
| the caller's signal aborted | `cancelled` | the attempt in flight is aborted | no |
| the call's deadline passed | `deadline` | the attempt in flight is aborted | no |

### A request is paid once

A provider that did not answer may still have done the work and billed it. So a call goes on to another key, provider or
model by itself only when the one before surely did not do it: it refused (429, 503, 529, 401, 402, 403), or the
connection was never opened. A 5xx of Gemini and a 500 or 502 of Groq go on too, for their pages say that
they are not billed. After anything else the call ends, and the error says so. A redirect is not followed: the request may
have been done before it, so the call ends too, and the base URL has to be the final address.

```ts
try {
    return await ai.chat(request)
} catch (error) {
    if (error instanceof AiRouterError && error.outcome === "not_made") return later(request) // nothing was done: ask again
    throw error // "unknown": it may be done and paid. A person decides, or a job for which twice does no harm.
}
```

`outcome` speaks for the whole call: one attempt that may have been done makes it `unknown`, whatever came after. A caller
for whom an answer is worth paying twice sets `repeatUnknown: true` in the pool's `defaults`, a profile or one call's
`policy`; the call then goes on as long as `maxAttempts` allows, and may be paid that many times. A deadline or a
cancellation that catches a request on its way is `unknown` too. What each provider's page says stands in
[the design](docs/design.md#a-request-is-paid-once).

Breakers are closed, open or half-open. A closed breaker opens after `failureThreshold` consecutive transient
failures (a success resets the count), for `cooldownMs` or until a `retry-after`, whichever is later. Past its
cooldown it is half-open: exactly one attempt, the probe, holds a lease and goes through while every other call waits.
A successful probe closes it; a failed one reopens it with the cooldown doubled, up to `maxCooldownMs`. Rate limits,
invalid requests and cancellations never count against a breaker.

Backoff after a transient failure is `min(maxMs, baseMs * factor^(n-1))` scaled by a random factor in `[0.5, 1)`, and
the next attempt goes to a different lane by the tiers above. Rate, quota and auth failures belong to one key, so the
next key is tried without waiting.

A blacklisted key keeps a 64-bit fingerprint of the secret it was refused with (never the secret): each pick resolves
its secret again, and a new one (a rotated variable, a re-sealed file) lifts the blacklist at once with a
`key-restored` event. When every key that could serve is blacklisted and none returns before the deadline, the call
fails at once with class `quota` or `auth`, naming the keys, with `retryAt` at the earliest return.

## Streaming

`stream()` sends `stream: true` with `accept: text/event-stream` and parses the server-sent events itself. The body is
read only when you ask for the next chunk, so a slow consumer holds the connection back instead of buffering the whole
reply; breaking out of the loop cancels the body and frees the key's slot.

- **Before the first token** (the first chunk whose delta carries anything besides `role`), chunks are held back.
  If the provider refuses then, the next lane is asked as for any call. If the stream breaks, carries malformed data or a
  streamed `error` object, the provider had begun: the call ends with `outcome: "unknown"`. With `repeatUnknown` it goes
  on, and the held chunks are dropped: you never see two role chunks or half an answer.
- **After the first token**, chunks are yielded as they arrive and a failure is thrown as an `AiRouterError` with
  `afterFirstToken: true`. The router does not retry it, since a second answer cannot be spliced onto the first; retry
  the whole call if your use allows it.
- `timeoutMs` bounds the wait for the first token and then each gap between chunks; `deadlineMs` bounds the whole
  stream. A provider that shows it is at work before its first token (Anthropic's pings and hidden thinking) restarts
  that wait, so a model that thinks for a minute is not timed out; a unary call has no such sign, so give a thinking
  model's profile a `timeoutMs` that covers its thinking, or stream.
- Stopping early counts as a success of the lane. Usage is read from a final usage chunk when the provider sends one
  (OpenAI does when you pass `stream_options: { include_usage: true }`).
- Policy errors (an unknown model or profile) throw from `stream()` itself; everything else is thrown from iteration.

## Observability

Handlers given in the options as `on` are subscribed when the module is instantiated; `service.on(event, handler)`
subscribes later. Both are released at application shutdown.

```ts
AiRouterModule.register({
    ...pool,
    on: {
        attempt: (event) => metrics.histogram("llm.attempt", event.latencyMs, { provider: event.provider, key: event.key, model: event.model, outcome: event.outcome, class: event.errorClass }),
        breaker: (event) => log.warn("breaker", event),
        "key-disabled": (event) => alert(`key ${event.provider}/${event.key} disabled: ${event.reason}`),
        request: (event) => log.info("llm call", event),
    },
})
```

| event | when | carries |
|---|---|---|
| `attempt` | every attempt | `requestId`, `operation`, `attempt`, `provider`, `key` alias, `model`, `latencyMs`, `outcome`, `errorClass`, `status`, `usage`, `cost` |
| `request` | every call, once | `requestId`, `operation`, `outcome`, `attempts`, `latencyMs`, the answering lane or the `errorClass` |
| `breaker` | a breaker changes state | `scope` (`key` or `provider`), `provider`, `key`, `from`, `to` |
| `key-disabled` | a key is blacklisted | `provider`, `key`, `reason` (`auth`, `missing` or `quota`), `until` (null: until its secret changes or `reset()`), `code` (the provider's error code, when it sent one) |
| `key-restored` | a blacklisted key's secret changed | `provider`, `key`, `was` (the reason it was out), `reason` (`secret_changed`) |

Events never carry message content unless `telemetry.includeContent` is `true`; then `attempt` events add `content`
with the request body and, for `chat` and `embeddings`, the response. A handler that throws is isolated from the call.
The module itself logs nothing.

## Sharing state between processes

Breakers, blacklisted keys, headroom and budgets live in the `store` option; the default keeps them in memory, so a
restart forgets which keys are dead and tries them again. Two durable stores ship:

- `openSqliteStateStore(path)` (`node:sqlite`, Node 22.13 or newer): one file, which processes on one host may share
  (it may be the key store's file); `stateStore: { type: sqlite, path }` in the config file.
- `redisStateStore(client)`: every gateway process of an app sees the same blacklist; `client` is five commands
  (`get`, `set`, `setIfAbsent` as `SET NX PX`, `del`, `keys`), a few lines over node-redis or ioredis.

Another adapter implements the exported `StateStore` type (`get`, `set`, `delete`, `keys(prefix)`, and an atomic
`lease(key, ttlMs)` / `release(key)` pair for the half-open probe), parsing what it stored with `toHealthRecord` or
`parseHealthRecord`. Methods may return values or promises. In-flight counts, latency EWMAs and round-robin positions
stay per process. Updates are read-modify-write, so two processes failing at the same instant may count one failure
between them: breakers are a health signal, not a ledger.

## Testing

`@starci/ai-router/testing` holds an in-process OpenAI-compatible fake provider and `AiRouterTestingModule`, which
registers the real module (the same options, `isGlobal` and `name`) with every request sent to the fake and a fixed
jitter. Script replies per base URL, key, model or path; replies are used in order and the last one repeats.

```ts
import { Test } from "@nestjs/testing"
import { AiRouterService } from "@starci/ai-router"
import { AiRouterTestingModule, createFakeProvider } from "@starci/ai-router/testing"

const fake = createFakeProvider()
fake.on({ key: "sk-test-1" }, { status: 429, headers: { "retry-after": "30" } })
fake.on({ key: "sk-test-2" }, { latencyMs: 20, text: "hello" })
fake.on({ model: "m-stream" }, { stream: { chunks: ["a", "b"], failAfter: 1 } })

const app = await Test.createTestingModule({
    imports: [
        AiRouterTestingModule.register({
            fake,
            isGlobal: true,
            providers: [{ id: "p", baseUrl: "https://p.test/v1", keys: [{ alias: "one", resolve: () => "sk-test-1" }, { alias: "two", resolve: () => "sk-test-2" }], models: [{ id: "m" }, { id: "m-stream" }] }],
        }),
    ],
    providers: [SummaryService],
}).compile()

const reply = await app.get(AiRouterService).chat({ model: "m", messages: [{ role: "user", content: "hi" }] })
// reply.routing.key === "two"; fake.calls lists both requests with their key, model, headers and body
await app.close()
```

A reply may set `status`, `headers`, `latencyMs`, `error: "network"`, `text`, `toolCalls` (`{ id, name, arguments,
argumentChunks? }`), `thinking` (`{ text?, signature? }` blocks before the text), `usage`, `cache` (`{ read?, write?,
write1h? }`, parts of the prompt, reported in the protocol's own usage shape), `reasoningTokens`, `embedding`, a raw
`body`, and `stream: { chunks, delayMs, failAfter, failWith: "network" |
"error-event", stallAfter, stallMs, includeUsage }`. A request to `/messages` (an `anthropic` provider) is answered in
the Anthropic shape, unary and SSE, and its key is read from `x-api-key`. Each recorded call lists where its request
marked cache breakpoints, `call.cacheBreakpoints` (`top`, `system.<i>`, `tools.<i>`, `messages.<i>`,
`messages.<i>.content.<j>`), the same for either protocol, so a spec asserts `["system.0", "system.1"]` reached Claude
and `[]` reached DeepSeek. `PROVIDER_ERRORS[kind][case]` holds each
provider's real error answers (`rate_limited`, `quota_exhausted`, `invalid_key`, `overloaded`, `bad_request`, and a
provider's second shapes such as `anthropic.spend_cap` or `openrouter.free_daily`), to script with
`fake.on({ key }, PROVIDER_ERRORS.anthropic.quota_exhausted)`. Everything is deterministic except the latencies you
script.

## Security notes

- A key is given as an environment variable name or a resolver; the package never needs a literal in configuration.
  It is read at each attempt (so rotation needs no restart) and is sent only in its provider's auth header
  (`authorization`, or `x-api-key` for Anthropic) to that provider's base URL.
- A blacklist record keeps a 64-bit fingerprint of the refused secret to notice a new one, never the secret.
- Keys are never logged, never put in events, errors, `health()` or `stats()`; every surface names them by alias. An
  error body that echoes the key has it replaced by `[redacted]`.
- Prompts and responses are not in events unless you set `telemetry.includeContent`.
- `headers` in a provider or a call cannot override the auth header.
- The fake provider records the key values your tests send in `fake.calls`; it is a test double, use test values.
- The gateway never forwards a client's `Authorization` upstream, never answers with `routing` (the key alias), and keeps
  virtual keys as SHA-256 hashes; the admin token is compared in constant time.

## FAQ

**Is this a proxy server?** It can be: `run.js serve` is an OpenAI-compatible gateway with virtual keys. Inside a Nest
app it is also a module you call directly, and `AiRouterGatewayModule` serves the gateway from that process.

**Can I use it outside Nest?** Yes: through the gateway over HTTP from any language, or in Node with `createRouter` and
`createGateway` from `@starci/ai-router/gateway`, which loads no Nest code.

**Does it work with providers that are not OpenAI-compatible?** Anthropic, through its own protocol adapter (`kind:
anthropic`: chat, streaming, tools, structured output). Callers always speak OpenAI chat-completions and embeddings.

**Why did my call wait instead of failing?** A lane was going to be usable before the deadline (a `retry-after`, a
breaker cooldown, a concurrency slot). Lower `deadlineMs` to fail sooner.

**Why is a key never used again?** It answered 401/403, or its resolver returned nothing, and `authDisableMs` is `null`
by default; or its quota is spent until its window ends (`health()` shows `disabledReason` and `disabledUntil`). Give
it a new secret (it comes back at the next pick) or call `service.reset({ provider, key })`.

**How do I keep calls on one model?** `allowFallback: false` in the policy or a profile. `providers: [...]` keeps them
on chosen providers.

**Why does a call end after one attempt?** The provider may have done it, and a second one could be paid too; see
[a request is paid once](#a-request-is-paid-once).

**Why does a stream throw instead of failing over?** The provider had begun; see [Streaming](#streaming).

**Are costs exact?** They are usage times your configured price; the budget check before a call uses an estimate (four
characters a token, plus `max_tokens`).

## License

MIT
