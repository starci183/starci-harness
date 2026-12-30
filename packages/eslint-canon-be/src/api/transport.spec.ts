/**
 * Twin tests for the transport law (`be-transport-shape` `BE_TRANSPORT_SHAPE`).
 *
 *   node --test src/api/transport.spec.ts
 *
 * Typed cases over the fixture repository (`fixtures/typed`): the path of a case decides its slot, the stubs of
 * `@nestjs/cqrs`, `typeorm` and the fixture platform capabilities decide what a receiver IS.
 */
// proves: BE_REST_DOOR_EVIDENCE
// proves: BE_REST_DOOR_EVIDENCE
import assert from "node:assert/strict"
import test from "node:test"
import { BE_DECLARATION, at, typedTester } from "../../fixtures/typed/tester.ts"
import { noGraphqlJson, noResponseEnvelope, rules, transportIsThin } from "./transport.ts"

const tester = typedTester()
/** The fixture with the feature kinds enabled (a webhook door has its own slot). */
const kinds = typedTester({ declaration: { ...BE_DECLARATION, patterns: ["webhooks", "realtime"] } })
const WEBHOOK = at("src/features/webhooks/payment/transport/http/payment.webhook.ts")
const T = "src/features/api/plan/transport"
const RESOLVER = at(`${T}/graphql/place-order.resolver.ts`)
const DTO = at(`${T}/graphql/dto/place-order.input.ts`)
const CONTROLLER = at(`${T}/http/pay.controller.ts`)
const CONSUMER = at(`${T}/message/paid.consumer.ts`)
const CLI = at(`${T}/cli/seed.cli.ts`)
const DOMAIN = at("src/modules/domain/order/order.service.ts")
const PLATFORM = at("src/modules/platform/graphql/graphql.module.ts")

const BUS = `import { Command, CommandBus, Query, QueryBus } from "@nestjs/cqrs"
import { EntityManager } from "typeorm"
import { Get, Inject, Post, Controller } from "@nestjs/common"
import { Mutation, Query as GqlQuery, Resolver } from "@nestjs/graphql"
import { InjectCommandBus, InjectQueryBus } from "@modules/platform/cqrs/cqrs.decorators"
import type { RequestLocale } from "@modules/platform/i18n"
import { unwrapOutcome } from "@modules/platform/primitives"
import { unwrapOutcome as lookalike } from "./local"
class Place extends Command<string> {}
class Ask extends Query<string> {}
interface OrderService { place(): number }
`

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("transport-is-thin: a door injects only the bus, dispatches exactly once and holds no logic", () => {
    assert.doesNotThrow(() => { tester.run("transport-is-thin", transportIsThin, {
        valid: [
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(@InjectCommandBus() private readonly commandBus: CommandBus) {} @Mutation(() => String, { name: "place" }) async place() { return this.commandBus.execute(new Place()) } }` },
            // a renamed receiver and a query bus
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(@InjectQueryBus() private readonly q: QueryBus, @InjectCommandBus() readonly c: CommandBus) {} @GqlQuery(() => String) async ask() { return this.q.execute(new Ask()) } }` },
            // REST content negotiation
            { filename: CONTROLLER, code: `${BUS}@Controller() export class C { constructor(@InjectCommandBus() private readonly bus: CommandBus, private readonly locale: RequestLocale) {} @Post() async pay() { return this.bus.execute(new Place()) } }` },
            { filename: CLI, code: `${BUS}export class S { constructor(private readonly bus: CommandBus) {} async run() { await this.bus.execute(new Place()) } }` },
            // mapping the input and the result with pure mapper functions is mapping
            { filename: RESOLVER, code: `${BUS}import { doubled as toCommand, total as toView } from "@modules/domain/order/function-subject.mapper"\n@Resolver() export class R { constructor(@InjectCommandBus() private readonly commandBus: CommandBus) {} @Mutation(() => String) async place(input: string) { const command = toCommand(input); return toView(await this.commandBus.execute(command)) } }` },
            // unwrapOutcome of platform/primitives, resolved by its symbol, sits between the bus and the mapper\n            { filename: RESOLVER, code: `${BUS}import { toView } from "./place.mapper"\n@Resolver() export class R { constructor(@InjectCommandBus() private readonly commandBus: CommandBus) {} @Mutation(() => String) async place() { return toView(unwrapOutcome(await this.commandBus.execute(new Place()), Error)) } }` },\n            // a class with no handler method is not a door (a guard, an interceptor, a plain provider)
            { filename: at(`${T}/http/session.guard.ts`), code: `${BUS}export class G { canActivate(x: number) { if (x > 1) { return true } return x ? Date.now() > 1 : false } }` },
            // a Nest module wires consumers and jobs into a registry at startup: it is not a door
            { filename: CONSUMER, code: `${BUS}import { Module } from "@nestjs/common"
import type { OnModuleInit } from "@nestjs/common"
interface Registry { add(x: object): void }
@Module({})
export class PlanMessageModule implements OnModuleInit { constructor(private readonly registry: Registry) {} onModuleInit(): void { this.registry.add({}) } }` },
            // a DTO class carries decorated fields and no injection
            { filename: DTO, code: `import { Field } from "@nestjs/graphql"\nexport class PlaceInput { @Field() name!: string }` },
            // outside the transport slots the rule is silent
            { filename: DOMAIN, code: `${BUS}export class S { constructor(private readonly em: EntityManager) {} go() { return 1 } }` },
        ],
        invalid: [
            // the exemption is the Module decorator only: an undecorated class that registers at startup is a consumer with no dispatch
            { filename: CONSUMER, code: `${BUS}interface Registry { add(x: object): void }
export class PlanMessageModule { constructor(private readonly registry: Registry) {} onModuleInit(): void { this.registry.add({}) } }`, errors: [ { messageId: "none" }, { messageId: "call" }] },
            // a lookalike bus declared in the file is not the cqrs one
            { filename: RESOLVER, code: `${BUS}class Fake { execute(x: unknown) { return x } }\n@Resolver() export class R { constructor(private readonly bus: Fake) {} @Mutation(() => String) place() { return this.bus.execute(1) } }`, errors: [ { messageId: "none" }, { messageId: "call" }] },
            // an untyped parameter cannot be judged
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus) {} @Mutation(() => String) place() { return this.bus.execute(new Place()) } }`, errors: [ { messageId: "none" }, { messageId: "call" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place() { return 1 } }`, errors: [{ messageId: "none" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus, private readonly q: QueryBus) {} @Mutation(() => String) async place() { await this.q.execute(new Ask()); return this.bus.execute(new Place()) } }`, errors: [{ messageId: "many" }] },
            { filename: CONTROLLER, code: `${BUS}@Controller() export class C { constructor(private readonly bus: CommandBus) {} @Get() list() { return 1 } }`, errors: [{ messageId: "none" }] },
            { filename: CONSUMER, code: `${BUS}export class C { constructor(private readonly bus: CommandBus) {} async handle() { return 1 } }`, errors: [{ messageId: "none" }] },
            { filename: RESOLVER, code: `${BUS}import { pretend } from "./missing.mapper"\n@Resolver() class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place() { return this.bus.execute(pretend()) } }`, errors: [{ messageId: "call" }] },
            // a decision, a loop or a throw in a door is logic no unit spec covers
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(flag: boolean) { if (flag) { return "" } return this.bus.execute(new Place()) } }`, errors: [{ messageId: "branch" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(flag: boolean) { return this.bus.execute(flag ? new Place() : new Place()) } }`, errors: [{ messageId: "branch" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(id?: string) { return this.bus.execute(new Place(id ?? "x")) } }`, errors: [{ messageId: "branch" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(a: boolean, b: boolean) { return this.bus.execute(new Place(a && b || a)) } }`, errors: [{ messageId: "branch" }, { messageId: "branch" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) async place() { try { return await this.bus.execute(new Place()) } catch { throw new Error("x") } } }`, errors: [{ messageId: "branch" }, { messageId: "branch" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(ids: string[]) { for (const id of ids) { void id } return this.bus.execute(new Place()) } }`, errors: [{ messageId: "branch" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(kind: string) { switch (kind) { default: break } return this.bus.execute(new Place()) } }`, errors: [{ messageId: "branch" }] },
            // a lookalike unwrapOutcome from another module is a foreign call\n            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(@InjectCommandBus() private readonly commandBus: CommandBus) {} @Mutation(() => String) async place() { return lookalike(await this.commandBus.execute(new Place())) } }`, errors: [{ messageId: "call" }] },\n            // an inbox is not a door dependency\n            { filename: CONSUMER, code: `${BUS}interface Inbox { claim(s: string, id: string): Promise<boolean> }\nexport class C { constructor(private readonly inbox: Inbox, private readonly bus: CommandBus) {} async handle(id: string) { if (!(await this.inbox.claim("s", id))) return; await this.bus.execute(new Place()) } }`, errors: [{ messageId: "injects" }, { messageId: "branch" }, { messageId: "call" }] },\n            // a call a door does not make: a global, a helper on the class, a function that is not a mapper
            { filename: RESOLVER, code: `${BUS}import { normalise } from "./normalise.helper"\n@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(raw: string) { return this.bus.execute(new Place(normalise(raw))) } }`, errors: [{ messageId: "call" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(raw: string) { return this.bus.execute(new Place(JSON.parse(raw))) } }`, errors: [{ messageId: "call" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place(raw: string[]) { return this.bus.execute(new Place(raw.map((x) => x))) } }`, errors: [{ messageId: "call" }] },
            { filename: CONSUMER, code: `${BUS}export class C { constructor(private readonly bus: CommandBus) {} async handle() { await this.bus.execute(new Place()); this.helper() } private helper() { return 1 } }`, errors: [{ messageId: "call" }] },
            // logic hidden in a private helper of the door is still logic in the door
            { filename: CONSUMER, code: `${BUS}export class C { constructor(private readonly bus: CommandBus) {} async handle(x: number) { await this.bus.execute(new Place()) } private pick(x: number) { return x > 1 ? 1 : 2 } }`, errors: [{ messageId: "branch" }] },
            // an action that dispatches and returns nothing
            { filename: CONTROLLER, code: `${BUS}@Controller() export class C { constructor(private readonly bus: CommandBus) {} @Post() async pay() { await this.bus.execute(new Place()) } }`, errors: [{ messageId: "noReturn" }] },
        ],
    }) })
})

test("no-response-envelope: no envelope class, decorator, mapping interceptor or { success, data } literal", () => {
    assert.doesNotThrow(() => { tester.run("no-response-envelope", noResponseEnvelope, {
        valid: [
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { @Mutation(() => String) place() { return { id: 1 } } }` },
            { filename: RESOLVER, code: `import { UseInterceptors } from "@nestjs/common"\nimport { PlainInterceptor } from "./plain.interceptor"\n@UseInterceptors(PlainInterceptor) export class R {}` },
            // only one of the two envelope keys is not an envelope
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { @Mutation(() => String) place() { return { success: true } } }` },
            // a nested function of a method is not the method's return
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { @Mutation(() => String) place() { return [1].map((x) => { return { success: true, data: x } }) } }` },
            // an interceptor the repository does not declare is judged by nobody here
            { filename: RESOLVER, code: `import { UseInterceptors, ClassSerializerInterceptor } from "@nestjs/common"\n@UseInterceptors(ClassSerializerInterceptor) export class R {}` },
        ],
        invalid: [
            { filename: RESOLVER, code: `import { UseInterceptors } from "@nestjs/common"\nimport { WrapInterceptor } from "./wrap.interceptor"\n@UseInterceptors(WrapInterceptor) export class R {}`, errors: [{ messageId: "interceptor" }] },
            { filename: RESOLVER, code: `import { UseInterceptors } from "@nestjs/common"\nimport { WrapInterceptor } from "./wrap.interceptor"\n@UseInterceptors(new WrapInterceptor()) export class R {}`, errors: [{ messageId: "interceptor" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { @Mutation(() => String) place() { return { success: true, data: 1 } } }`, errors: [{ messageId: "literal" }] },
            { filename: RESOLVER, code: `${BUS}@Resolver() export class R { @Mutation(() => String) async place(ok: boolean) { if (ok) { return await ({ success: true, message: "ok", data: 1 } as never) } return null } }`, errors: [{ messageId: "literal" }] },
            { filename: CONTROLLER, code: `${BUS}@Controller() export class C { @Get() list() { return { "success": true, "data": [] } } }`, errors: [{ messageId: "literal" }] },
        ],
    }) })
})

test("no-graphql-json: no GraphQLJSON, no unknown body, no switch on operation", () => {
    assert.doesNotThrow(() => { tester.run("no-graphql-json", noGraphqlJson, {
        valid: [
            { filename: RESOLVER, code: `import { GraphQLDateTime } from "graphql-scalars"\nexport const x = GraphQLDateTime` },
            { filename: CONTROLLER, code: `import { Body, Post } from "@nestjs/common"\nclass PayRequest { id!: string }\nexport class C { @Post() pay(@Body() body: PayRequest) { return body } }` },
            { filename: RESOLVER, code: `export function f(input: { kind: string }) { switch (input.kind) { case "a": return 1 } return 2 }` },
            // an untyped parameter that is not a body
            { filename: CONTROLLER, code: `export class C { pay(body: unknown) { return body } }` },
            // outside the transport slots the rule is silent
            { filename: PLATFORM, code: `import GraphQLJSON from "graphql-type-json"\nexport const x = GraphQLJSON` },
        ],
        invalid: [
            { filename: CONTROLLER, code: `import { Body, Post } from "@nestjs/common"\nexport class C { @Post() pay(@Body() body: unknown) { return body } }`, errors: [{ messageId: "body" }] },
            { filename: CONTROLLER, code: `import { Body, Post } from "@nestjs/common"\nexport class C { @Post() pay(@Body() body: Record<string, unknown>) { return body } }`, errors: [{ messageId: "body" }] },
            { filename: CONTROLLER, code: `import { Body as Payload, Post } from "@nestjs/common"\ntype Bag = Record<string, unknown>\nexport class C { @Post() pay(@Payload() body: Bag) { return body } }`, errors: [{ messageId: "body" }] },
            { filename: RESOLVER, code: `export function f(input: { operation: string }) { switch (input.operation) { case "a": return 1 } return 2 }`, errors: [{ messageId: "operation" }] },
            { filename: RESOLVER, code: `export function f(input: { operation: string }) { switch (input["operation"]) { case "a": return 1 } return 2 }`, errors: [{ messageId: "operation" }] },
        ],
    }) })
})

test("transport-is-thin: the doors of the webhook and realtime kinds answer to their own kind laws, not to the one-dispatch shape", () => {
    assert.doesNotThrow(() => { kinds.run("transport-is-thin", transportIsThin, {
        valid: [
            { filename: WEBHOOK, code: `import { Controller, Post } from "@nestjs/common"
@Controller() export class C { @Post() receive() { this.payments.accept(1) } }` },
        ],
        invalid: [],
    }) })
})
