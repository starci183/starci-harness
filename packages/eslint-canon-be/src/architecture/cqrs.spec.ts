/**
 * Twin tests for the CQRS law (`be-cqrs-shape` `BE_CQRS_SHAPE`).
 *
 *   node --test src/architecture/cqrs.spec.ts
 *
 * Typed cases over the fixture repository (`fixtures/typed`): a case's file path decides its slot, and the types come
 * from the stubs of `@nestjs/cqrs`, `typeorm` and the fixture `platform/cqrs` capability.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import tsParser from "@typescript-eslint/parser"
import { executeParamsShape, handlerIsThin, noEventBus, noUseCase, rules } from "./cqrs.ts"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"

const tester = typedTester()
const APP = "src/features/api/plan/application"
const COMMAND = at(`${APP}/place-order.command.ts`)
const HANDLER = at(`${APP}/place-order.handler.ts`)
const SUPPORT = at(`${APP}/support/order-math.service.ts`)
const RESOLVER = at("src/features/api/plan/transport/graphql/place-order.resolver.ts")
const DOMAIN = at("src/modules/domain/order/order.service.ts")

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("a rule that needs the slot view refuses to run without it", () => {
    const bare = canonRuleTester({ languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" } })
    assert.throws(() => bare.run("no-use-case", noUseCase, { valid: [{ filename: HANDLER, code: "export const a = 1" }], invalid: [] }), /settings\.starci\.hfs/)
})

const THIN_HEAD = `
import { CommandHandler } from "@nestjs/cqrs"
import { CommandBus } from "@nestjs/cqrs"
import { EntityManager } from "typeorm"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { OrderService } from "@modules/domain/order"
import { UserScoreProjection } from "@modules/projections/user-score"
import { UserScoreProjectionEntity } from "@modules/projections/user-score/user-score.projection-entity"
import type { Logger } from "@modules/platform/logging"
class PlaceOrderCommand { constructor(readonly params: { id: string; flag: boolean }) {} }
`

/** A handler class whose constructor is `ctor` and whose `process` body is `body`. */
const thin = (ctor: string, body: string) => `${THIN_HEAD}
@CommandHandler(PlaceOrderCommand) class H extends ICQRSHandler<PlaceOrderCommand, string> {
  constructor(${ctor}) { super() }
  protected override async process(command: PlaceOrderCommand): Promise<string> { ${body} }
}`

test("handler-is-thin: a handler maps input, calls one service method and returns its result", () => {
  assert.doesNotThrow(() => {
      tester.run("handler-is-thin", handlerIsThin, {
          valid: [
              { filename: HANDLER, code: thin("logger: Logger, private readonly orders: OrderService", "return this.orders.open(command.params.id)") },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return await this.orders.open(command.params.id)") },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "const id = command.params.id; return this.orders.open(id)") },
              // mapping the input into an object literal is mapping
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return this.orders.open(`${command.params.id}`)") },
              // the Logger the template needs, and several services, are allowed dependencies
              { filename: HANDLER, code: thin("logger: Logger, private readonly a: OrderService, private readonly b: OrderService", "return this.a.open(command.params.id)") },
              // a projection is a handler collaborator too: a reactor handler asks it to recompute, an api handler reads with get*
              { filename: HANDLER, code: thin("logger: Logger, private readonly score: UserScoreProjection", "return this.score.recomputeUserScore(command.params.id, 1)") },
              // a class without the cqrs handler decorator is not a handler
              { filename: HANDLER, code: `${THIN_HEAD}
  class Plain { constructor(private readonly em: EntityManager) {} async process() { if (this.em) { return 1 } return 2 } }` },
              // outside the application slot the rule is silent
              { filename: RESOLVER, code: thin("private readonly em: EntityManager", "if (command.params.flag) { return '' } return ''") },
          ],
          invalid: [
              // a lookalike name that is not a service class
              { filename: HANDLER, code: `${THIN_HEAD}
  class Helper {}
  @CommandHandler(PlaceOrderCommand) class H extends ICQRSHandler<PlaceOrderCommand, string> { constructor(private readonly helper: Helper) { super() } protected override async process(): Promise<string> { return this.helper.run() } }`, errors: [ { messageId: "call" }] },
              // more than one statement, or no return
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "let id = command.params.id; return this.orders.open(id)"), errors: [{ messageId: "body" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "await this.orders.open(command.params.id); return ''"), errors: [{ messageId: "body" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "this.orders.open(command.params.id)"), errors: [{ messageId: "body" }] },
              // two service calls, or none, or a call that is not on a service
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return this.orders.open(this.orders.open(command.params.id))"), errors: [{ messageId: "call" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return command.params.id"), errors: [{ messageId: "call" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return String(command.params.id)"), errors: [{ messageId: "call" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return this.other.open(command.params.id)"), errors: [{ messageId: "call" }] },
              // decisions and repetitions
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "if (command.params.flag) { return '' } return this.orders.open(command.params.id)"), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return this.orders.open(command.params.flag ? 'a' : 'b')"), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return this.orders.open(command.params.id ?? 'x')"), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "return this.orders.open(command.params.flag && command.params.id)"), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "try { return this.orders.open(command.params.id) } catch { return '' }"), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "for (const x of [1]) { break } return this.orders.open(command.params.id)"), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: thin("private readonly orders: OrderService", "switch (command.params.id) { default: return '' }"), errors: [{ messageId: "branch" }] },
          ],
      })
  })
})

test("execute-params-shape: params is ExecuteParams<X> of platform/cqrs and X holds no entity", () => {
  assert.doesNotThrow(() => {
      const head = `import { Command } from "@nestjs/cqrs"\nimport type { ExecuteParams, PublicExecuteParams } from "@modules/platform/cqrs"\nimport { OrderEntity } from "@modules/domain/order/persistence/entities/order.entity"\n`
      tester.run("execute-params-shape", executeParamsShape, {
          valid: [
              { filename: COMMAND, code: `${head}export class A extends Command<string> { constructor(readonly params: ExecuteParams<{ id: string }>) { super() } }` },
              { filename: COMMAND, code: `${head}export class A extends Command<string> { constructor(readonly params: PublicExecuteParams<{ id: string }>) { super() } }` },
              // an id or a plain projection of an entity is fine; only the entity class travels badly
              { filename: COMMAND, code: `${head}export class A extends Command<string> { constructor(readonly params: ExecuteParams<{ orderId: OrderEntity["id"] }>) { super() } }` },
          ],
          invalid: [
              { filename: COMMAND, code: `${head}export class A extends Command<string> { constructor(readonly params: { request: { id: string } }) { super() } }`, errors: [{ messageId: "shape" }] },
              // a local alias hides the platform type behind a name of its own
              { filename: COMMAND, code: `${head}type Mine<T> = ExecuteParams<T>\nexport class A extends Command<string> { constructor(readonly params: Mine<{ id: string }>) { super() } }` , errors: [{ messageId: "shape" }] },
              // a lookalike declared in the feature is not the platform type
              { filename: COMMAND, code: `import { Command } from "@nestjs/cqrs"\ninterface ExecuteParams<T> { request: T }\nexport class A extends Command<string> { constructor(readonly params: ExecuteParams<{ id: string }>) { super() } }`, errors: [{ messageId: "shape" }] },
              { filename: COMMAND, code: `${head}export class A extends Command<string> { constructor(readonly params: ExecuteParams<OrderEntity>) { super() } }`, errors: [{ messageId: "entity" }] },
              // reachable through a property, an array and a union
              { filename: COMMAND, code: `${head}export class A extends Command<string> { constructor(readonly params: ExecuteParams<{ order: OrderEntity }>) { super() } }`, errors: [{ messageId: "entity" }] },
              { filename: COMMAND, code: `${head}export class A extends Command<string> { constructor(readonly params: ExecuteParams<{ orders: Array<OrderEntity> }>) { super() } }`, errors: [{ messageId: "entity" }] },
              { filename: COMMAND, code: `${head}export class A extends Command<string> { constructor(readonly params: PublicExecuteParams<{ order: OrderEntity | null }>) { super() } }`, errors: [{ messageId: "entity" }] },
              // reachable through an alias
              { filename: COMMAND, code: `${head}type Payload = { deep: { order: OrderEntity } }\nexport class A extends Command<string> { constructor(readonly params: ExecuteParams<Payload>) { super() } }`, errors: [{ messageId: "entity" }] },
          ],
      })
  })
})

test("no-use-case: no use-case file, no UseCase class, no forwarder service", () => {
  assert.doesNotThrow(() => {
      const bus = `import { CommandBus, QueryBus } from "@nestjs/cqrs"\n`
      tester.run("no-use-case", noUseCase, {
          valid: [
              { filename: HANDLER, code: "export class PlaceOrderHandler {}" },
              { filename: COMMAND, code: "export class PlaceOrderCommand {}" },
              // a service that decides something is not a forwarder
              { filename: at(`${APP}/order-math.service.ts`), code: `${bus}export class OrderMathService { constructor(private readonly bus: CommandBus) {} async total(id: string) { const x = id.length; return this.bus.execute(x as never) } }` },
              // a forwarder-shaped service in the support folder is out of the rule's slots
              { filename: SUPPORT, code: `${bus}export class OrderMathService { constructor(private readonly bus: CommandBus) {} total(x: never) { return this.bus.execute(x) } }` },
              // a service with a method that does not dispatch
              { filename: at(`${APP}/order-math.service.ts`), code: `${bus}export class Math { constructor(private readonly bus: CommandBus) {} plain() { return 1 } }` },
              // a class named UseCase in a domain file is out of scope of the application slot
              { filename: DOMAIN, code: "export class BillingUseCase {}" },
              // a forwarder-shaped class in a file that is not a service file
              { filename: HANDLER, code: `${bus}export class Fwd { constructor(private readonly bus: CommandBus) {} go() { return this.bus.execute(null as never) } }` },
              // `execute` on a receiver that is not a bus
              { filename: at(`${APP}/thing.service.ts`), code: "export class Thing { constructor(private readonly runner: { execute(x: number): number }) {} go() { return this.runner.execute(1) } }" },
          ],
          invalid: [
              { filename: at(`${APP}/place-order.service.ts`), code: `${bus}export class PlaceOrderService { constructor(private readonly commandBus: CommandBus) {} execute(x: never) { return this.commandBus.execute(x) } }`, errors: [{ messageId: "forwarder" }] },
              // a renamed receiver, an awaited dispatch and a query bus are still a forwarder
              { filename: at(`${APP}/list-orders.service.ts`), code: `${bus}export class ListOrdersService { constructor(private readonly q: QueryBus) {} async run(x: never) { return await this.q.execute(x) } }`, errors: [{ messageId: "forwarder" }] },
              // a forwarder parked in a transport slot
              { filename: at("src/features/api/plan/transport/graphql/place-order.service.ts"), code: `${bus}export class PlaceOrderService { constructor(private readonly b: CommandBus) {} go(x: never) { return this.b.execute(x) } }`, errors: [{ messageId: "forwarder" }] },
          ],
      })
  })
})

test("no-event-bus: no EventBus, @EventsHandler, IEventHandler or @nestjs/event-emitter", () => {
  assert.doesNotThrow(() => {
      tester.run("no-event-bus", noEventBus, {
          valid: [
              { filename: HANDLER, code: `import { CommandBus, CommandHandler, QueryBus } from "@nestjs/cqrs"\nexport const x = [CommandBus, CommandHandler, QueryBus]` },
              // the event bus port of platform/event-bus shares the name and is the one allowed way to announce a change
              { filename: DOMAIN, code: `import { EventBus } from "@modules/platform/event-bus"
  export const x = EventBus` },
              // a local class with the same name is not the package's
              { filename: HANDLER, code: "class EventBus {}\nexport const x = new EventBus()" },
              { filename: DOMAIN, code: `import { Module } from "@nestjs/common"\nexport const x = Module` },
              // a local class named like the Node one is not the package's; a collection of data is not a listener list
              { filename: DOMAIN, code: "class EventEmitter {}\nexport const x = new EventEmitter()" },
              { filename: DOMAIN, code: "export class Seen { private readonly ids = new Set<string>()\n mark(id: string) { this.ids.add(id) } }" },
              // a callback the class only runs, never stores, is not a registry
              { filename: DOMAIN, code: "export class Runner { run(work: () => void) { work() } }" },
              // an Observable is a read-only stream, not a channel
              { filename: DOMAIN, code: `import { Observable } from "rxjs"\nexport const stream = (): Observable<number> | null => null` },
          ],
          invalid: [
              { filename: DOMAIN, code: "export class Listeners { private readonly listeners = new Set<(id: string) => void>()\n on(listener: (id: string) => void) { this.listeners.add(listener) } }", errors: [{ messageId: "registry" }] },
              { filename: DOMAIN, code: "export class Hooks { private handlers: Array<() => void> = []\n subscribe(callback: () => void) { this.handlers.push(callback) } }", errors: [{ messageId: "registry" }] },
          ],
      })
  })
})
