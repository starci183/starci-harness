---
slots: [be.app, be.app.api, be.app.worker, be.app.cli, be.app.client-cli, be.feature]
---
# Architecture

The tiers and the one direction between them, what an app holds, the one module shape and how trigger kinds meet.
Placement is folder.md, the env reader config.md, the boot proof test.md (BE-TEST-12).

## BE-ARCHITECTURE-1 Dependencies follow the tier matrix

An app imports features and modules; a feature imports modules, never another feature; a domain capability imports
domain (acyclic), platform and integrations; an integration imports platform only; platform imports platform only.
`import type`, re-exports and dynamic imports count like value imports.

Why: domain owns invariants, platform is technical runtime and integrations translate providers; an upward edge makes
an owner impossible to test or split.

- When platform needs a domain value → the app passes it through `register(options)` (as the error-kind and message
  bundles are), never an import.
- When a domain capability needs a provider → it imports the integration's public entry; the integration never imports
  the domain.

Enforced by: `tier-direction`, `package-imports-app`, `owner-cycle`, `feature-imports-feature` (R26, R27, R28).

## BE-ARCHITECTURE-2 An app owns bootstrap and composition only

`be/apps/<app>/src` holds `main.ts`, `<app>.env.ts`, `<app>.options.ts`, `compose/<area>.ts` and `app.module.ts`, each
within its slot budget, counted in lines excluding imports. Each app declares its `appKinds.be` kind (`api`, `worker`,
`cli`, `client-cli`, or `server` with explicit `transports: [...]` for custom 24/7 Lego assembly; BE-BACKGROUND-1) and
composes only the feature Lego blocks allowed for that kind. `main.ts` builds `EnvSource` once, calls `read<App>Env`, boots `AppModule.register(options)`,
applies the edge settings and logs a startup failure with the failing key. A worker's `main.ts` then calls `process.exit(1)` (`BE_WORKER_START_EXIT`, R189): it serves no port, its health check sees only the process, and an open connection keeps a failed one alive. `<app>.env.ts` declares the `<App>Options`
interface of parsed members and `read<App>Env` (BE-CONFIG-1). `<app>.options.ts` holds port maps (`{ notifier:
NotifierService }`) and re-exports the options type, with no parsing. A `compose/<area>.ts` returns a typed
`Array<DynamicModule>` for one area; `app.module.ts` spreads the groups and provides only `APP_FILTER` and the
`APP_GUARD` chain. An area group may also export its capabilities' catalogs as typed lists
(`ReadonlyArray<Readonly<Record<string, ErrorKind>>>` of their `<C>_ERROR_KINDS`, `MessageBundle[]` of their `<C>_MESSAGES`), which
`compose/platform.ts` spreads into `ErrorsModule.register({ kinds })` and `I18nModule.register({ bundles })`, so a large app keeps
each compose file within its budget.

Why: a thin root makes startup explicit and keeps behaviour testable below it; one group per area keeps options pure
data and the root a table of contents.

```ts
static register(options: ApiOptions): DynamicModule {
    return {
        module: AppModule,
        imports: [...platformModules(options), ...salesModules()],
        providers: [
            { provide: APP_FILTER, useClass: ErrorsFilter },
            { provide: APP_GUARD, useClass: RateLimitGuard },
            { provide: APP_GUARD, useClass: OriginGuard },
            { provide: APP_GUARD, useClass: CredentialGuard },
            { provide: APP_GUARD, useClass: AuthGuard },
        ],
    }
}
```

Enforced by: `app-composition-only`, `entrypoint-only-in-apps`, `app-options-composition-free`, `app-file-budget`,
`app-composition-typed`, `app-env-required`, `app-module-list-inline` (R32, R33, R245, R246, R265, R289).

## BE-ARCHITECTURE-3 One module shape; a capability is registered once, at the app root

Every Nest module has `<x>.module-definition.ts` (one call of `@starci/nest-kit`: `defineConfigurableModule<XOptions>()`, or `defineCapabilityModule<XOptions>()` for a capability's representative module),
`<x>.options.ts` (`EmptyOptions` until it takes options) and `<x>.module.ts` extending
`ConfigurableModuleClass`, and is listed only as `X.register({...})`. A capability's definition adds the `isGlobal`
extra and its module overrides `static register` to add providers and exports; the app root registers it once as
`X.register({ isGlobal: true, ...options.x })`. A feature or transport module carries only `@Module` metadata, and the
one legal cross-module import is a transport module importing its own feature's application module. No `@Global()`,
no `new` of a provider, no module-level `let`, one module per file.

An options type with no options is `export type XOptions = EmptyOptions` with `import type { EmptyOptions } from "@starci/common"`
(`Record<never, never>`), never a type of its own. `Record<string, never>` is wrong because its index signature forces the
`isGlobal` extra the capability's definition adds to `never`, so `X.register({ isGlobal: true })` stops compiling. An empty
`interface {}` is wrong because `@typescript-eslint/no-empty-object-type` rejects it. One named type keeps every app on the
form that compiles with the extra and passes the lint.

A class holds no process-wide mutable state: no `static` property that is not `readonly` and no write to a static member (`no-module-let` keeps the module-scope `let` out). Keep the state on an instance created once per app in the composition root and hand it to both sides as a DI value; two apps in one process and parallel tests would otherwise share one slot.

The helper states the types of every name it returns, so the definition is a surface R368 accepts without a `Host` type and re-exports, and one line that two modules cannot make a clone (R21).

Why: a stateful module imported by two consumers is two instances (two pools, two clients); registering it once at the
root makes globality a composition decision.

```ts
export const { ConfigurableModuleClass, OPTIONS_TYPE } = defineCapabilityModule<OrdersOptions>()

@Module({})
/** The orders of a workspace: the only writer of the orders table. */
export class OrdersModule extends ConfigurableModuleClass {
    /** Registers the capability once in the app root. */
    static register(options: typeof OPTIONS_TYPE): DynamicModule {
        const base = super.register(options)
        return { ...base, providers: [...(base.providers ?? []), OrdersService], exports: [OrdersService] }
    }
}
```

Enforced by: `module-definition-required`, `capability-module-shape`, `typed-module-definition`,
`static-module-register`, `no-global-decorator`, `is-global-only-in-app`, `no-cross-owner-module-import`,
`register-once`, `module-per-transport`, `module-registration`, `no-new-injectable`, `no-module-let`,
`one-module-per-file`, `empty-options-type`, `no-shared-mutable-state` (R45, R295).

## BE-ARCHITECTURE-4 Application contracts know no transport

`application/` imports no transport DTO, GraphQL type, request object or protocol decorator, and no persistence row or
entity travels in a message. Transports import application messages, never the reverse.

Why: several protocols reuse one operation only when its contract depends on none of their shapes.

Enforced by: `application-never-imports-transport`, `feature-layout`, `no-entity-in-contract` (R29, R37).

## BE-ARCHITECTURE-5 Every feature is composed; owners form no cycle

Every feature, transport and capability module is composed by an app in the same change that adds it, and no cycle
exists between owners. Api features are static: one `<feature>.module.ts` for the handlers and one
`<feature>-<protocol>.module.ts` per transport folder.

Why: code no app composes never runs even when its specs pass, and a cycle prevents splitting and separate testing.

Enforced by: `feature-not-composed`, `owner-cycle` (R31, R27); the boot proof of BE-TEST-12 (R272).

## BE-ARCHITECTURE-6 Trigger kinds never import each other

Features under `be/src/features/*` are single-purpose Lego blocks grouped by what starts them (`api`, `webhooks`, `realtime`, `jobs`, `cli`, `client-cli`; `reactors` and `saga` when the app declares those patterns).
A kind imports only `modules/*`; work that crosses kinds goes through durable state: a domain service enqueues a job
in its transaction (BE-QUEUES-1) or publishes to the realtime hub (BE-REALTIME-2); with the event-bus pattern an event
through `@starci/bus` (event-bus.md). Apps under `be/apps/*` assemble those Lego blocks by declaring a preset `kind` or
`kind: "server"` with explicit `transports: [...]` (BE-BACKGROUND-1).

Why: a direct import runs the callee inside the caller's process and transaction; a durable hand-over is retried and
observable, and kinds scale apart.

- When a request must start background work → the domain service the handler calls enqueues the job; the jobs feature
  never appears in an api import.

Enforced by: `kind-isolation` (R156), `feature-imports-feature` (R28).
