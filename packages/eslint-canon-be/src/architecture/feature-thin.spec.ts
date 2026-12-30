/**
 * Twin tests for the thin-feature law (`be-feature-thin` `BE_FEATURE_THIN`).
 *
 *   node --test src/architecture/feature-thin.spec.ts
 */
// proves: HFS_FEATURE_LOGIC_ROLE
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import ts from "typescript"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester, typedTester } from "../../fixtures/typed/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { featureLogicRole, featureThin, rules } from "./feature-thin.ts"

const tester = typedTester({ declaration: { ...BE_DECLARATION, patterns: ["webhooks", "realtime", "fenced-job", "event-bus", "saga"] } })

const HANDLER = at("src/features/api/checkout/application/place-order.handler.ts")
const RESOLVER = at("src/features/api/checkout/transport/graphql/place-order.resolver.ts")
const MAPPER = at("src/features/api/checkout/transport/graphql/place-order.mapper.ts")
const CONSUMER = at("src/features/reactors/order-paid-loyalty/transport/message/order-paid.consumer.ts")
const PROCESSOR = at("src/features/jobs/expire-orders/transport/queue/expire-orders.processor.ts")
const STEP = at("src/features/jobs/expire-orders/steps/expire-overdue.step.ts")
const COMPENSATION = at("src/features/saga/place-order/compensations/reserve-order.compensation.ts")
const SAGA_STEP = at("src/features/saga/place-order/steps/reserve-order.saga-step.ts")
const WEBHOOK = at("src/features/webhooks/acme-pay/transport/http/acme-pay.webhook.ts")
const SSE_DOOR = at("src/features/realtime/job-progress/transport/sse/job-progress.controller.ts")
const SUBSCRIPTION = at("src/features/realtime/order-status/transport/graphql/order-status.subscription.ts")
const CLI = at("src/features/cli/migrate/subs/run.cli.ts")
const COMMAND = at("src/features/api/checkout/application/place-order.command.ts")
const HANDLER_SPEC = at("src/features/api/checkout/application/place-order.handler.spec.ts")
const DECLARATION_FILE = at("src/features/api/checkout/application/place-order.d.ts")
const DOMAIN_SERVICE = at("src/modules/domain/order/order.service.ts")

const GRAPHQL_TYPE = at("src/features/api/checkout/transport/graphql/dto/price.type.ts")

const SERVICES = `import { OrderService } from "@modules/domain/order"
`

/** A feature door class whose `handle` holds the given body. */
const door = (body: string, { imports = SERVICES, ctor = "private readonly orders: OrderService", params = "input: { orderId: string }" } = {}) => `${imports}
export class Door {
    constructor(${ctor}) {}

    async handle(${params}): Promise<unknown> {
        ${body}
    }
}`

const BUS = `import { CommandBus } from "@nestjs/cqrs"
import { OrderService } from "@modules/domain/order"
class PlaceOrderCommand { constructor(readonly orderId: string) {} }
`

const WEBHOOK_DOOR = (body: string) => `import { WebhookSignatureService } from "@modules/platform/http-security"
import { PaymentService } from "@modules/domain/payment"
export class Door {
    constructor(private readonly signature: WebhookSignatureService, private readonly payments: PaymentService) {}

    async receive(signature: string, body: object): Promise<void> {
        ${body}
    }
}`

/** A signed provider door with a typed domain verifier and a separate intake. */
const DOMAIN_WEBHOOK_DOOR = (body: string, { post = true, declaration = false } = {}) => `import { Controller, Post } from "@nestjs/common"
import { PaymentService } from "@modules/domain/payment"
import { PaymentWebhookVerifier } from "@modules/domain/payment/payment-verifier.service"
${declaration ? 'import { webhookVerifiers } from "./payment-http.module"' : ""}
@Controller("webhooks/payment")
export class Door {
    constructor(private readonly verifier: PaymentWebhookVerifier, private readonly payments: PaymentService) {}

    ${post ? "@Post()" : ""}
    async receive(body: object): Promise<void> {
        ${body}
    }
}`

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
    const logic = featureLogicRole.meta.messages.logic
    assert.ok(logic)
    assert.match(logic, /^\[HFS_FEATURE_LOGIC_ROLE\] /)
})

test(`feature-logic-role: non-door feature roles cannot hide logic`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      const support = (role: string) => at(`src/features/api/checkout/application/support/price.${role}.ts`)
      const data = `export interface PriceInput { readonly id: string }
export type PriceResult = Readonly<{ id: string }>
export const PRICE_LABELS = { accepted: "accepted", rejected: "rejected", offset: -1 } as const
export class PriceInputData { constructor(readonly id: string) {} }`
      const logic = { messageId: "logic" }
      ruleTester({ root: TYPED_ROOT, hfs }).run("feature-logic-role", featureLogicRole, {
          valid: [
              // The suffix alone does not reject a support file: data and contracts are valid.
              ...["policy", "guard", "client", "filter", "interceptor", "projection", "contracts"].map((role) => ({ filename: support(role), code: data })),
              { filename: COMMAND, code: "export class PlaceOrderCommand { constructor(readonly orderId: string) {} }" },
              ...["Command", "Query"].map((base) => ({
                  filename: at(`src/features/api/checkout/application/place-order.${base.toLowerCase()}.ts`),
                  code: `import { ${base} as DataBase } from "@nestjs/cqrs"; export class PlaceOrder extends DataBase<string> { constructor(readonly orderId: string) { super() } }`,
              })),
              {
                  filename: COMMAND,
                  code: 'import * as Cqrs from "@nestjs/cqrs"; export class PlaceOrder extends Cqrs.Command<string> { constructor(readonly orderId: string) { super() } }',
              },
              // DTO metadata and a signed literal type execute no business logic.
              {
                  filename: support("input"),
                  code: `import { Inject } from "@nestjs/common"
export class PriceInput {
    @Inject("PRICE") readonly price!: number
    readonly delta: -1 = -1
}`,
              },
              // Nest feature composition keeps its own laws.
              {
                  filename: at("src/features/api/checkout/checkout.module.ts"),
                  code: 'import { Module } from "@nestjs/common"; @Module({ providers: [] }) export class CheckoutModule {}',
              },
              // `be-feature-thin` remains the sole thin-role judge; no duplicate findings from `feature-logic-role`.
              { filename: HANDLER, code: "export const choose = (ok: boolean) => ok ? 1 : 0" },
              { filename: DOMAIN_SERVICE, code: "export const choose = (ok: boolean) => ok ? 1 : 0" },
              // A top-level registerEnumType is the schema enum declaration, allowed in a graphql transport `.type.ts`.
              { filename: GRAPHQL_TYPE, code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })` },
              { filename: support("policy").replace(".ts", ".spec.ts"), code: "if (true) throw new Error('proof')" },
              { filename: support("policy").replace(".ts", ".d.ts"), code: "export declare const x: number" },
          ],
          invalid: [
              // V-01: changing a handler suffix to a support role cannot hide the decision.
              ...["policy", "guard", "client", "filter", "interceptor", "projection", "contracts"].map((role) => ({
                  filename: support(role),
                  code: "export class PricePolicy { choose(ok: boolean): number { if (ok) return 1; return 0 } }",
                  errors: [logic],
              })),
              { filename: support("policy"), code: "export const choose = (ok: boolean) => ok ? 1 : 0", errors: [logic] },
              { filename: support("guard"), code: "export const choose = (ok: boolean) => ok && 'accepted'", errors: [logic] },
              { filename: support("projection"), code: "export function choose(ids: string[]): void { for (const id of ids) { const same = id } }", errors: [logic] },
              { filename: support("filter"), code: "export function choose(): number { try { return 1 } catch { return 0 } }", errors: [logic] },
              { filename: support("policy"), code: "export const add = (x: number, y: number) => x + y", errors: [logic] },
              { filename: support("policy"), code: "export const negate = (ok: boolean) => !ok", errors: [logic] },
              { filename: support("policy"), code: 'export const label = (id: string) => `price:${id}`', errors: [logic] },
              { filename: support("client"), code: 'export const parse = (text: string) => JSON.parse(text)', errors: [logic] },
              { filename: support("policy"), code: 'declare const mutate: (parts: TemplateStringsArray) => void; export const execute = () => mutate`delivery`', errors: [logic] },
              { filename: support("contracts"), code: "export const now = new Date()", errors: [logic] },
              // The exemption is for the graphql transport `.type.ts` only: another role, another slot, a nested call or another import still fail.
              { filename: support("policy"), code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })`, errors: [logic] },
              { filename: at("src/features/api/checkout/transport/graphql/dto/price.input.ts"), code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })`, errors: [logic] },
              { filename: at("src/features/api/checkout/transport/http/dto/price.type.ts"), code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })`, errors: [logic] },
              { filename: GRAPHQL_TYPE, code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
export const register = () => { registerEnumType(Status, { name: "Status" }) }`, errors: [logic] },
              { filename: GRAPHQL_TYPE, code: `import { registerEnumType } from "./local"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })`, errors: [logic] },
              { filename: GRAPHQL_TYPE, code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })
console.log("x")`, errors: [logic] },
              // A module suffix under support/ cannot buy the composition exception.
              { filename: support("module"), code: 'export const parsed = JSON.parse("{}")', errors: [logic] },
              // Only the decorator application is metadata; an inner executable call is judged.
              {
                  filename: support("input"),
                  code: 'import { Inject } from "@nestjs/common"; @Inject(JSON.parse("{}")) export class PriceInput {}',
                  errors: [logic],
              },
              { filename: COMMAND, code: "export class PlaceOrderCommand { choose(ok: boolean): number { if (ok) return 1; return 0 } }", errors: [logic] },
              // A local lookalike or a base initializer with input is executable work, not Nest data initialization.
              { filename: COMMAND, code: "class Command {}; export class PlaceOrder extends Command { constructor() { super() } }", errors: [logic] },
              { filename: COMMAND, code: 'import { Command } from "@nestjs/cqrs"; export class PlaceOrder extends Command<string> { constructor(readonly id: string) { super(id) } }', errors: [logic] },
          ],
      })
  })

test("feature-thin: a feature file of a thin role maps parameters and makes one delegating call; every other shape is refused", () => {
  assert.doesNotThrow(() => {
      tester.run("feature-thin", featureThin, {
          valid: [
              // The specialized rule owns branches and calls in a decorated CQRS process or transport action.
              { filename: HANDLER, code: `import { CommandHandler } from "@nestjs/cqrs"
import { OrderService } from "@modules/domain/order"
@CommandHandler(Command) class H {
    constructor(private readonly orders: OrderService) {}
    process(input: { id: string }) { if (input.id) return this.orders.open(input.id); return this.orders.open(input.id) }
}` },
              { filename: RESOLVER, code: `import { Mutation } from "@nestjs/graphql"
import { CommandBus } from "@nestjs/cqrs"
class R {
    constructor(private readonly bus: CommandBus) {}
    @Mutation(() => String) async place(flag: boolean) { if (flag) await this.bus.execute(new Place()); return this.bus.execute(new Place()) }
}` },
              // a handler delegates to its injected service once
              { filename: HANDLER, code: door("return this.orders.open(input.orderId)") },
              // a handler over the command bus: `execute` is the one delegating call and `new` is not a call
              {
                  filename: HANDLER,
                  code: `${BUS}export class Door {
      constructor(private readonly bus: CommandBus) {}

      handle(input: { orderId: string }): Promise<unknown> {
          return this.bus.execute(new PlaceOrderCommand(input.orderId))
      }
  }`,
              },
              // a consumer hands the event payload to one domain service call
              { filename: CONSUMER, code: door("await this.orders.open(input.orderId)") },
              // Later reactors and jobs may dispatch commands; this exemption never reaches the webhook HTTP slot.
              { filename: CONSUMER, code: door("return this.bus.execute(new PlaceOrderCommand(input.orderId))", { imports: BUS, ctor: "private readonly bus: CommandBus" }) },
              { filename: PROCESSOR, code: door("return this.bus.execute(new PlaceOrderCommand(input.orderId))", { imports: BUS, ctor: "private readonly bus: CommandBus" }) },
              // a processor delegates to the injected runner
              { filename: PROCESSOR, code: door("await this.orders.open(input.orderId)") },
              // a step makes one service call
              { filename: STEP, code: door("await this.orders.open(input.orderId)") },
              // a job step records its fence through the JobClaims port (free) and makes one delegating call: the effect
              {
                  filename: STEP,
                  code: `import type { ClaimedJob, JobClaims } from "@modules/platform/jobs"
  import { OrderService } from "@modules/domain/order"
  export class Door {
      constructor(private readonly claims: JobClaims, private readonly orders: OrderService) {}

      async run(job: ClaimedJob): Promise<void> {
          await this.claims.advance({ jobId: job.jobId, expectedFencingToken: job.fencingToken, step: "expire" })
          await this.orders.open(job.jobId)
      }
  }`,
              },
              // a compensation delegates once
              { filename: COMPENSATION, code: door("return this.orders.open(input.orderId)") },
              // a saga-step is a contract: constants only, no call at all
              {
                  filename: SAGA_STEP,
                  code: `export class ReserveOrderSagaStep {
      readonly name = "reserve-order"
      readonly event = "order.reserved"
  }`,
              },
              // a resolver: one bus call plus a pure mapper call is still one delegating call
              {
                  filename: RESOLVER,
                  code: `import { CommandBus } from "@nestjs/cqrs"
  import { doubled as toOrder } from "@modules/domain/order/function-subject.mapper"
  class GetOrder { constructor(readonly id: string) {} }
  export class Door {
      constructor(private readonly bus: CommandBus) {}

      async resolve(orderId: string): Promise<number> {
          return toOrder(await this.bus.execute<number>(new GetOrder(orderId)))
      }
  }`,
              },
              // a mapper may map a collection item by item and write a date as text: shape conversions that decide nothing
              {
                  filename: MAPPER,
                  code: `export const toCart = (view: { items: Array<{ id: string }>; at: Date }) => ({ lines: view.items.map((item) => ({ id: item.id })), at: view.at.toISOString() })`,
              },
              // a cli group command shows its help through the command nest-commander gives it
              {
                  filename: CLI,
                  code: `export class Door {
      command = { help: () => undefined }

      async run(): Promise<void> {
          this.command.help()
      }
  }`,
              },
              // a mapper maps properties and calls another mapper
              {
                  filename: MAPPER,
                  code: `import { doubled as toMoney } from "@modules/domain/order/function-subject.mapper"
  export const toOrder = (input: { id: string; amount: number }) => ({ id: input.id, total: toMoney(input.amount) })`,
              },
              // a webhook proves the signature (verify is free) and hands the delivery to one intake method
              { filename: WEBHOOK, code: WEBHOOK_DOOR(`this.signature.verify({ rawBody: body, signature })
          await this.payments.acceptNotification(body)`) },
              { filename: WEBHOOK, code: `export const PROVIDER_ACK = { code: -1 } as const\n${WEBHOOK_DOOR("this.signature.verify({ rawBody: body, signature })\n        await this.payments.acceptNotification(body)\n        return PROVIDER_ACK")}` },
              { filename: WEBHOOK, code: 'export const PROVIDER_ACK: { readonly code: -1 } = { code: -1 }' },
              // an unconditional domain proof is free beside the one intake, including an explicit module declaration
              { filename: WEBHOOK, code: DOMAIN_WEBHOOK_DOOR("await this.verifier.verifyDelivery(body)\n        await this.payments.acceptNotification(body)") },
              { filename: WEBHOOK, code: DOMAIN_WEBHOOK_DOOR("this.verifier.assertDelivery(body)\n        await this.payments.acceptNotification(body)") },
              { filename: WEBHOOK, code: DOMAIN_WEBHOOK_DOOR("await this.verifier.acceptGammaPay(body)") },
              { filename: at("src/features/webhooks/payment/transport/http/payment.webhook.ts"), code: DOMAIN_WEBHOOK_DOOR("await this.payments.acceptVerifiedNotification(body)\n        await this.payments.acceptNotification(body)", { declaration: true }) },
              // a subscription: one hub call; the modules function sits in its arguments (parameter mapping)
              {
                  filename: SUBSCRIPTION,
                  code: `import { label } from "@modules/domain/order/order.pause.policy"
  import { RealtimeHub } from "@modules/platform/realtime"
  export class Door {
      constructor(private readonly hub: RealtimeHub) {}

      orderStatusChanged(principal: { id: string }, orderId: string): AsyncIterable<object> {
          return this.hub.subscribe(label(principal.id))
      }
  }`,
              },
              // a stream door that opens one stream read service (current state, then live) makes one delegating call
              {
                  filename: SSE_DOOR,
                  code: `import { Headers, Sse } from "@nestjs/common"
  import { OrderStreamService } from "@modules/domain/order/order-stream.service"
  export class Door {
      constructor(private readonly stream: OrderStreamService) {}

      open(principal: { id: string }, room: string, lastEventId?: string): unknown {
          return this.stream.open(principal, room, lastEventId)
      }
  }`,
              },
              // the same modules function extracted to a const stays parameter mapping
              {
                  filename: SUBSCRIPTION,
                  code: `import { label } from "@modules/domain/order/order.pause.policy"
  import { RealtimeHub } from "@modules/platform/realtime"
  export class Door {
      constructor(private readonly hub: RealtimeHub) {}

      orderStatusChanged(principal: { id: string }, orderId: string): AsyncIterable<object> {
          const topic = label(principal.id)
          return this.hub.subscribe(topic)
      }
  }`,
              },
              // a logger call on the injected Logger is free beside the one delegating call
              {
                  filename: HANDLER,
                  code: `import type { Logger } from "@modules/platform/logging"
  import { OrderService } from "@modules/domain/order"
  export class Door {
      constructor(private readonly logger: Logger, private readonly orders: OrderService) {}

      handle(input: { orderId: string }): string {
          this.logger.info("order.opening")
          return this.orders.open(input.orderId)
      }
  }`,
              },
              // optional chaining is not a branch
              { filename: HANDLER, code: door("return this.orders.open(input.order?.id)", { params: "input: { order?: { id: string } }" }) },
              // an awaited delegating call is still one call
              { filename: HANDLER, code: door("await this.orders.open(input.orderId)\n        return input.orderId") },
              // a cli command delegates once
              { filename: CLI, code: door("await this.orders.open(input.orderId)") },
              // a file outside the feature tier is never judged (its own laws apply)
              { filename: DOMAIN_SERVICE, code: `export class S { f(x: number): number { if (x > 0) return x + 1; for (;;) return x } }` },
              // a feature file whose role is not a thin role is never judged
              { filename: COMMAND, code: `export class PlaceOrderCommand { readonly total = 1 + 2 }` },
              // a spec file is never judged
              { filename: HANDLER_SPEC, code: `const x = 1 === 1 ? "a" : "b"\nif (x) throw new Error(x)` },
              // a declaration file is never judged
              { filename: DECLARATION_FILE, code: `export declare const x: number` },
          ],
          invalid: [
              // the shape conversions are a mapper's: any other call on a value is still refused there
              { filename: MAPPER, code: `export const toId = (input: { ids: Array<string> }) => ({ first: input.ids.reduce((a, b) => a + b, "") })`, errors: [{ messageId: "call" }, { messageId: "compute" }] },
              // the JobClaims fence is free only in a job step: a processor that calls it and a service is orchestrating
              {
                  filename: PROCESSOR,
                  code: `import type { ClaimedJob, JobClaims } from "@modules/platform/jobs"
  import { OrderService } from "@modules/domain/order"
  export class Door {
      constructor(private readonly claims: JobClaims, private readonly orders: OrderService) {}

      async process(job: ClaimedJob): Promise<void> {
          await this.claims.advance({ jobId: job.jobId, expectedFencingToken: job.fencingToken, step: "expire" })
          await this.orders.open(job.kind)
      }
  }`,
                  errors: [{ messageId: "many" }],
              },
              // an `if`
              { filename: HANDLER, code: door(`if (input.orderId) return this.orders.open(input.orderId)
          return "none"`), errors: [{ messageId: "branch" }] },
              // a ternary
              { filename: HANDLER, code: door("return input.orderId ? this.orders.open(input.orderId) : \"none\""), errors: [{ messageId: "branch" }] },
              // `&&`, `||` and `??`
              { filename: HANDLER, code: door("const ok = input.orderId && input.name\n        return this.orders.open(input.orderId)"), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: door("const id = input.orderId || \"none\"\n        return this.orders.open(id)"), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: door("const id = input.orderId ?? \"none\"\n        return this.orders.open(id)"), errors: [{ messageId: "branch" }] },
              // loops and a `try`
              { filename: HANDLER, code: door("for (const id of input.ids) await this.orders.open(id)", { params: "input: { ids: string[] }" }), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: door("while (input.more) { return \"x\" }", { params: "input: { more: boolean }" }), errors: [{ messageId: "branch" }] },
              { filename: HANDLER, code: door("try { return this.orders.open(input.orderId) } catch { return \"x\" }"), errors: [{ messageId: "branch" }] },
              // a `throw`
              { filename: HANDLER, code: door("throw new Error(\"bad\")"), errors: [{ messageId: "branch" }] },
              // computation: comparison, arithmetic, unary, update, assignment, `in`, template with an expression
              { filename: HANDLER, code: door("const same = input.orderId === \"x\"\n        return this.orders.open(input.orderId)"), errors: [{ messageId: "compute" }] },
              { filename: HANDLER, code: door("const n = input.a + input.b\n        return this.orders.open(input.orderId)", { params: "input: { a: number, b: number, orderId: string }" }), errors: [{ messageId: "compute" }] },
              { filename: HANDLER, code: door("const no = !input.ok\n        return this.orders.open(input.orderId)", { params: "input: { ok: boolean, orderId: string }" }), errors: [{ messageId: "compute" }] },
              { filename: HANDLER, code: door("input.n++", { params: "input: { n: number }" }), errors: [{ messageId: "compute" }] },
              { filename: HANDLER, code: door("input.orderId = \"x\""), errors: [{ messageId: "compute" }] },
              { filename: HANDLER, code: door("const has = \"id\" in input\n        return this.orders.open(input.orderId)"), errors: [{ messageId: "compute" }] },
              { filename: HANDLER, code: door("const t = `order:${input.orderId}`\n        return this.orders.open(t)"), errors: [{ messageId: "compute" }] },
              // two delegating calls: the second is orchestration, wherever it nests
              { filename: HANDLER, code: door("await this.orders.open(input.orderId)\n        await this.orders.open(input.orderId)"), errors: [{ messageId: "many" }] },
              {
                  filename: HANDLER,
                  code: `import { OrderService } from "@modules/domain/order"
  class Runner { constructor(readonly f: () => unknown) {} }
  export class Door {
      constructor(private readonly orders: OrderService, private readonly runner: Runner) {}

      async handle(input: { orderId: string }): Promise<unknown> {
          return this.runner.run(() => this.orders.open(input.orderId))
      }
  }`,
                  errors: [{ messageId: "many" }],
              },
              // a modules function is the delegating call when it IS the statement - two of them is orchestration
              {
                  filename: HANDLER,
                  code: `import { label } from "@modules/domain/order/order.pause.policy"
  import { OrderService } from "@modules/domain/order"
  export class Door {
      constructor(private readonly orders: OrderService) {}

      handle(input: { orderId: string }): string {
          label(input.orderId)
          return this.orders.open(input.orderId)
      }
  }`,
                  errors: [{ messageId: "many" }],
              },
              // calls a thin file does not make: a global, a conversion, a method on a plain value
              { filename: HANDLER, code: door("const parsed = JSON.parse(input.orderId)\n        return this.orders.open(parsed)"), errors: [{ messageId: "call" }] },
              { filename: HANDLER, code: door("const n = Number(input.orderId)\n        return this.orders.open(String(n))"), errors: [{ messageId: "call" }, { messageId: "call" }] },
              { filename: HANDLER, code: door("const names = input.ids.map((id) => id)\n        return this.orders.open(input.orderId)", { params: "input: { ids: string[], orderId: string }" }), errors: [{ messageId: "call" }] },
              // a call on a member that is not injected is a call like any other
              {
                  filename: HANDLER,
                  code: `import { OrderService } from "@modules/domain/order"
  export class Door {
      constructor(private readonly orders: OrderService) {}

      private readonly helper = { go: (id: string) => id }

      handle(input: { orderId: string }): string {
          return this.helper.go(input.orderId)
      }
  }`,
                  errors: [{ messageId: "call" }],
              },
              // a function imported from another feature file is not a modules call
              {
                  filename: HANDLER,
                  code: `import { StartCheckoutHandler } from "@features/api/checkout/application/start-checkout.handler"
  import { OrderService } from "@modules/domain/order"
  export class Door {
      constructor(private readonly orders: OrderService) {}

      handle(input: { orderId: string }): string {
          StartCheckoutHandler(input.orderId)
          return this.orders.open(input.orderId)
      }
  }`,
                  errors: [{ messageId: "call" }],
              },
              // a mapper may not call a service: only `*.mapper.ts` calls and `new`
              {
                  filename: MAPPER,
                  code: `import { OrderService } from "@modules/domain/order"
  export const toOrder = (orders: OrderService, input: { id: string }) => orders.open(input.id)`,
                  errors: [{ messageId: "call" }],
              },
              // a webhook calls `verify` and one delegate - anything else is a call
              { filename: WEBHOOK, code: 'declare const input: number; export const PROVIDER_ACK = { code: -input } as const', errors: [{ messageId: "compute" }] },
              { filename: WEBHOOK, code: door("return this.bus.execute(new PlaceOrderCommand(input.orderId))", { imports: BUS, ctor: "private readonly bus: CommandBus" }), errors: [{ messageId: "call" }] },
              { filename: WEBHOOK, code: door("return this.bus.execute(input.orderId)", { imports: 'import { QueryBus as LookupBus } from "@nestjs/cqrs"', ctor: "private readonly bus: LookupBus" }), errors: [{ messageId: "call" }] },
              { filename: WEBHOOK, code: door("return this.handler.handle()", { imports: 'import { StartCheckoutHandler } from "@features/api/checkout/application/start-checkout.handler"', ctor: "private readonly handler: StartCheckoutHandler" }), errors: [{ messageId: "call" }] },
              { filename: WEBHOOK, code: door("return this.bus.execute(input.orderId)", { imports: 'import { ProviderDispatchBus } from "@modules/domain/payment/payment-dispatch.service"', ctor: "private readonly bus: ProviderDispatchBus" }), errors: [{ messageId: "call" }] },
              { filename: WEBHOOK, code: WEBHOOK_DOOR(`this.signature.verify({ rawBody: body, signature })
          const parsed = JSON.parse(JSON.stringify(body))
          await this.payments.acceptNotification(parsed)`), errors: [{ messageId: "call" }, { messageId: "call" }] },
              // the exemption cannot hide late, unawaited or extra delegation
              { filename: WEBHOOK, code: DOMAIN_WEBHOOK_DOOR("await this.payments.acceptNotification(body)\n        await this.verifier.verifyDelivery(body)"), errors: [{ messageId: "many" }] },
              { filename: WEBHOOK, code: DOMAIN_WEBHOOK_DOOR("this.verifier.verifyDelivery(body)\n        await this.payments.acceptNotification(body)"), errors: [{ messageId: "many" }] },
              { filename: WEBHOOK, code: DOMAIN_WEBHOOK_DOOR("await this.verifier.verifyDelivery(body)\n        await this.payments.acceptNotification(body)\n        await this.payments.refund('x')"), errors: [{ messageId: "many" }] },
              // a verifier declaration does not permit calls on dependencies the controller did not inject
              { filename: WEBHOOK, code: DOMAIN_WEBHOOK_DOOR("PaymentWebhookVerifier.prototype.assertDelivery(body)\n        await this.payments.acceptNotification(body)"), errors: [{ messageId: "call" }] },
              // only a webhook slot's actual @Post handler gets the domain proof exemption
              { filename: WEBHOOK, code: DOMAIN_WEBHOOK_DOOR("await this.verifier.verifyDelivery(body)\n        await this.payments.acceptNotification(body)", { post: false }), errors: [{ messageId: "many" }] },
              { filename: at("src/features/api/checkout/transport/http/payment.webhook.ts"), code: DOMAIN_WEBHOOK_DOOR("await this.verifier.verifyDelivery(body)\n        await this.payments.acceptNotification(body)"), errors: [{ messageId: "many" }] },
          ],
      })
  })
})

test(`feature-thin resolves a mapper's declaration through public facades`, (t) => {
    assert.doesNotThrow(() => {
        const root = mkdtempSync(join(tmpdir(), "starci-feature-thin-facade-"))
        t.after(() => rmSync(root, { recursive: true, force: true }))
        const fixture = (file: string, code: string) => {
            const filename = join(root, file)
            mkdirSync(dirname(filename), { recursive: true })
            writeFileSync(filename, code)
            return filename
        }
        const config = {
            compilerOptions: {
                target: "ES2022", module: "ESNext", moduleResolution: "Bundler", strict: true,
                noEmit: true, types: [], paths: { "@modules/*": ["./src/modules/*"] },
            },
            include: ["src/**/*.ts"],
        }
        fixture("tsconfig.json", JSON.stringify(config))
        fixture("src/modules/domain/status/status.mapper.ts", "export const mapState = (value: string) => ({ state: value })")
        fixture("src/modules/domain/status/status.service.ts", "export const loadState = (value: string) => value")
        fixture("src/modules/domain/status/index.ts", `export { mapState } from "./status.mapper"
  export { loadState } from "./status.service"`)
        fixture("src/modules/domain/status/nested/exports.ts", 'export { mapState as nestedState } from "../status.mapper"')
        fixture("src/modules/domain/status/nested/index.ts", 'export * from "./exports"')
        fixture("src/modules/domain/status/chain.ts", 'export * from "./nested"')
        fixture("src/modules/domain/status/deceptive.mapper.ts", 'export { loadState as mapState } from "./status.service"')
        const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, root)
        const mapping = (name: string, source: string, imported = "mapState") => {
            const code = `import { ${imported} as toState } from "${source}"
  export const toTransport = (value: string) => toState(value)`
            return { filename: fixture(`src/features/api/checkout/transport/graphql/${name}.mapper.ts`, code), code }
        }
        const cases = {
            valid: [
                // The public domain facade preserves the declaring mapper's role.
                mapping("facade", "@modules/domain/status"),
                // Aliases and nested export-star barrels still lead to the same mapper declaration.
                mapping("nested", "@modules/domain/status/chain", "nestedState"),
                // A direct literal mapper import remains accepted.
                mapping("direct", "@modules/domain/status/status.mapper"),
            ],
            invalid: [
                // A facade's service export is not a mapper, even when its body is pure.
                { ...mapping("service", "@modules/domain/status", "loadState"), errors: [{ messageId: "call" }] },
                // Naming a barrel as a mapper cannot hide the service declaration behind it.
                { ...mapping("deceptive", "@modules/domain/status/deceptive.mapper"), errors: [{ messageId: "call" }] },
                // An unresolved mapper-looking import proves no mapper declaration.
                { ...mapping("unresolved", "@modules/domain/status/missing.mapper"), errors: [{ messageId: "call" }] },
            ],
        }
        const parsed = ts.parseJsonConfigFileContent(config, ts.sys, root)
        const program = ts.createProgram(parsed.fileNames, parsed.options)
        const withProgram = <T extends object>(candidate: T) => ({
            ...candidate,
            languageOptions: { parserOptions: { projectService: false, programs: [program] } },
        })
        ruleTester({ root, hfs }).run("feature-thin", featureThin, {
            valid: cases.valid.map(withProgram),
            invalid: cases.invalid.map(withProgram),
        })
    })
  })
