# @starci/nest-kit

The building blocks of a StarCi back end that no capability owns: the module definition and the class of a flow failure.

Every module of a back end has a `<x>.module-definition.ts` (`be-module-definition-missing`). Written with Nest's `ConfigurableModuleBuilder` it is either an inferred surface (a destructured export the lint on stated export types, `explicit-export-surface`, refuses) or a typed builder with a `Host` type and re-exports that two modules of the same shape make a clone (`duplicate-code`, `HFS_DUPLICATE_CODE`). This package states the types once, so the definition is one call.

```ts
// platform/clock/clock.module-definition.ts: the representative module of a capability
import { defineCapabilityModule } from "@starci/nest-kit"
import type { ClockOptions } from "./clock.options"

export const { ConfigurableModuleClass, OPTIONS_TYPE } = defineCapabilityModule<ClockOptions>()

// features/api/hours/hours.module-definition.ts: any other module
import { defineConfigurableModule } from "@starci/nest-kit"
import type { HoursOptions } from "./hours.options"

export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE, ASYNC_OPTIONS_TYPE } = defineConfigurableModule<HoursOptions>()
```

| export | for |
|---|---|
| `defineConfigurableModule<Options>()` | a sub-module, feature, transport or cli group: `register` / `registerAsync`, never global |
| `defineCapabilityModule<Options>(settings?)` | the representative module of a capability: the same plus the `isGlobal` extra (default `false`); `settings.optionsInjectionToken` names the options token |

## Breaking a constructor cycle: `LazyRef`

Two services that need each other cannot both take the other in their constructors. The one legal break (`contexts/code/be/injection/forbidden.yaml`, `be-raw-inject`) is a lazy handle: never `ModuleRef`, a static holder, a module `let` or a forwarder, which `no-module-ref` and `no-shared-mutable-state` refuse.

```ts
// room-messages.service.ts: the side that closes the cycle
import { InjectLazy, lazyProvider } from "@starci/nest-kit"
import type { LazyRef } from "@starci/nest-kit"

@Injectable()
export class RoomMessagesService {
    constructor(@InjectLazy(WorkflowRoomPostedService) private readonly workflows: LazyRef<WorkflowRoomPostedService>) {}

    async post(message: RoomMessage): Promise<void> {
        await this.workflows.get().posted(message)
    }
}

// the module that provides RoomMessagesService
@Module({ providers: [RoomMessagesService, lazyProvider(WorkflowRoomPostedService)] })
```

The first `get()` resolves the token through the app's own `ModuleRef` with `{ strict: false }` and caches the instance on the handle, never in a static, so two apps built in one process each get their own instance. `get()` throws `LazyRefError` with `code`:

| code | when |
|---|---|
| `too-early` | asked during construction (a constructor, a factory); ask from a method or `onApplicationBootstrap` |
| `scoped` | the token is transient or request-scoped; a lazy handle holds one singleton |
| `missing` | no provider of the app resolves the token |

`lazyTokenOf(token)` names the provider token of the handle, for a test that builds the module by hand.

## Tests

`npm test` typechecks, lints and runs the `node:test` specs under 100% line coverage.

## The class of a flow failure

`classifyFailure(cause, DomainError)` names what a failure means for a flow (`contexts/code/be/resilience/failure-class.yaml`): `transient` (a dropped or refused connection, a database that is away, starting up or out of resources, a timeout, a lock or serialisation conflict; a refused, broken or slow call also when the client keeps it in the `cause`, as `fetch` does) is retried with backoff; `input` (a `DomainError` of `@starci/common`, the base of every app and package error), `config` (a domain code naming a configuration or connection) and `code` (anything else) park the flow, since a retry cannot help until the cause is fixed. An error that carries a `failureClass` names its own. The job runner of `platform/jobs`, and the pgmq consumer both call it, so the rule has one home and no app capability exports a copy.

```ts
import { classifyFailure } from "@starci/nest-kit"
import { DomainError } from "@starci/common"

const parked = classifyFailure(cause, DomainError) !== "transient"
```
