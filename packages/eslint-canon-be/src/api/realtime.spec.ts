/**
 * Twin tests for the realtime kind (`be-realtime-shape` `BE_REALTIME_SHAPE`, `be-realtime-writes` `BE_REALTIME_WRITES`, `be-realtime-topic-scope` `BE_REALTIME_TOPIC_SCOPE`).
 *
 *   node --test src/api/realtime.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester, typedTester } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { realtimeTopicScope, rules } from "./realtime.ts"

const tester = typedTester({ declaration: { ...BE_DECLARATION, patterns: ["webhooks", "realtime"] } })
const GATEWAY = at("src/features/realtime/order-status/transport/websocket/order-status.gateway.ts")
const SUBSCRIPTION = at("src/features/realtime/order-status/transport/graphql/order-status.subscription.ts")
const SSE = at("src/features/realtime/order-status/transport/sse/order-status.controller.ts")
const OTHER_SLOT = at("src/features/plan/transport/graphql/order-status.subscription.ts")

const SOCKET_HEAD = `import { SubscribeMessage, WebSocketGateway } from "@nestjs/websockets"
import { CurrentPrincipal } from "@modules/domain/identity"
import { RealtimeHub } from "@modules/platform/realtime"
`
const GRAPHQL_HEAD = `import { Args, Resolver, Subscription } from "@nestjs/graphql"
import { CurrentPrincipal } from "@modules/domain/identity"
import { RealtimeHub } from "@modules/platform/realtime"
`
const PUSH_HEAD = `import { WebSocketGateway, WebSocketServer } from "@nestjs/websockets"
import type { Principal } from "@modules/platform/cqrs"
import { RealtimeHub } from "@modules/platform/realtime"
`

const SSE_HEAD = `import { Controller, Headers, Sse } from "@nestjs/common"
import { CurrentPrincipal } from "@modules/domain/identity"
import { RealtimeHub } from "@modules/platform/realtime"
`

const STREAM_HEAD = `${SSE_HEAD}import { OrderStreamService } from "@modules/domain/order/order-stream.service"
import { AuditStreamService } from "@modules/domain/order/audit-stream.service"
import { MixedStreamService } from "@modules/domain/order/mixed-stream.service"
import { CheckedStreamService } from "@modules/domain/order/checked-stream.service"
import { UnionStreamService } from "@modules/domain/order/union-stream.service"
`
/** A gateway whose one handler body and constructor are given. */
const gateway = ({ head = SOCKET_HEAD, ctor = "private readonly hub: RealtimeHub", params = "@CurrentPrincipal() principal: { id: string }", body = "return this.hub.subscribe(`orders:${principal.id}`)", extra = "" } = {}) => `${head}
@WebSocketGateway()
export class OrderStatusGateway {
    constructor(${ctor}) {}

    @SubscribeMessage("orders")
    watch(${params}): AsyncIterable<object> {
        ${body}
    }
    ${extra}
}`

/** An SSE controller whose one `@Sse` method body and constructor are given. */
const controller = ({ head = SSE_HEAD, ctor = "private readonly hub: RealtimeHub", params = "@CurrentPrincipal() principal: { id: string }, @Headers(\"last-event-id\") lastEventId?: string", body = "return this.hub.stream(`orders:${principal.id}`, { after: lastEventId })", extra = "" } = {}) => `${head}
@Controller("orders")
export class OrderStatusController {
    constructor(${ctor}) {}

    @Sse("stream")
    stream(${params}): AsyncIterable<object> {
        ${body}
    }
    ${extra}
}`

/** A subscription resolver whose one operation body and constructor are given. */
const subscription = ({ head = GRAPHQL_HEAD, ctor = "private readonly hub: RealtimeHub", params = "@CurrentPrincipal() principal: { id: string }, @Args(\"orderId\") orderId: string", body = "return this.hub.subscribe(`orders:${principal.id}:${orderId}`)", extra = "" } = {}) => `${head}
@Resolver()
export class OrderStatusSubscription {
    constructor(${ctor}) {}

    @Subscription(() => Object)
    orderStatusChanged(${params}): AsyncIterable<object> {
        ${body}
    }
    ${extra}
}`

/** A server-owned push stream receives the authenticated principal from socket middleware. */
const pushGateway = ({ head = PUSH_HEAD, ctor = "private readonly hub: RealtimeHub", params = "principal: Principal", body = "return this.hub.subscribe(`orders:${principal.id}`)", extra = "", server = "@WebSocketServer()\n    namespace!: object" } = {}) => `${head}
@WebSocketGateway()
export class OrderStatusGateway {
    constructor(${ctor}) {}
    ${server}
    frames(${params}): AsyncIterable<object> {
        ${body}
    }
    ${extra}
}`

/** The typed rule surface. */
const realtimeTester = () => {
    const declaration = { ...appDeclaration("be", { ...BE_DECLARATION, patterns: ["realtime"] }) }
    return ruleTester({ root: TYPED_ROOT, hfs: hfsFromDeclaration(declaration, TYPED_ROOT) })
}

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule?.meta && rule.create, `${name} is not a rule`)
})

test("realtime-topic-scope: the topic is built from the principal parameter", () => {
    assert.doesNotThrow(() => { tester.run("realtime-topic-scope", realtimeTopicScope, {
        valid: [
            { filename: GATEWAY, code: gateway() },
            { filename: SUBSCRIPTION, code: subscription() },
            { filename: SSE, code: controller() },
            // the Last-Event-ID only picks the replay point inside a topic built from the principal
            { filename: SSE, code: controller({ body: "return this.hub.stream(['orders', principal.id].join(':'), { after: lastEventId })" }) },
            // the principal id may be passed through a call
            { filename: SUBSCRIPTION, code: subscription({ body: "return this.hub.subscribe(['orders', principal.id].join(':'))" }) },
            // a call to the stream read service passes the principal, which builds the principal-first topic
            { filename: SSE, code: controller({ head: STREAM_HEAD, ctor: "private readonly stream: OrderStreamService", body: "return this.stream.open(principal, 'room', lastEventId)" }) },
            // a service whose right check answers a Promise of the stream is a stream read service too
            { filename: SSE, code: controller({ head: STREAM_HEAD, ctor: "private readonly stream: CheckedStreamService", body: "return this.stream.open(principal, 'room', lastEventId) as never" }) },
            // a union with something that is no Observable is no stream read service: `be-realtime-writes` refuses its injection, this rule does not read the call
            { filename: SSE, code: controller({ head: STREAM_HEAD, ctor: "private readonly stream: UnionStreamService", body: "return this.stream.watch({ id: 'room' }) as never" }) },
            // a handler that never subscribes is not judged
            { filename: SUBSCRIPTION, code: subscription({ body: "return this.hub.subscribe.name as never" }) },
            // outside the realtime slot nothing is judged
            { filename: OTHER_SLOT, code: subscription({ params: "@Args(\"orderId\") orderId: string", body: "return this.hub.subscribe(orderId)" }) },
        ],
        invalid: [
            // a topic from client input only
            { filename: SUBSCRIPTION, code: subscription({ body: "return this.hub.subscribe(`orders:${orderId}`)" }), errors: [{ messageId: "scope" }] },
            { filename: SUBSCRIPTION, code: subscription({ body: "return this.hub.subscribe('orders')" }), errors: [{ messageId: "scope" }] },
            // a topic from the Last-Event-ID header or the client alone is a leak
            { filename: SSE, code: controller({ body: "return this.hub.stream(`orders:${lastEventId}`)" }), errors: [{ messageId: "scope" }] },
            { filename: SSE, code: controller({ body: "return this.hub.subscribe(`orders:${lastEventId}`)" }), errors: [{ messageId: "scope" }] },
            { filename: SSE, code: controller({ params: "@Headers(\"last-event-id\") lastEventId?: string", body: "return this.hub.stream('orders')" }), errors: [{ messageId: "scope" }] },
            // a stream read service called with the client's selector alone is a leak
            { filename: SSE, code: controller({ head: STREAM_HEAD, ctor: "private readonly stream: OrderStreamService", body: "return this.stream.open({ id: 'room' }, 'room', lastEventId)" }), errors: [{ messageId: "serviceScope" }] },
            // the Promise-answering service is called with the principal as any other
            { filename: SSE, code: controller({ head: STREAM_HEAD, ctor: "private readonly stream: CheckedStreamService", body: "return this.stream.open({ id: 'room' }, 'room', lastEventId) as never" }), errors: [{ messageId: "serviceScope" }] },
            // no principal parameter at all
            { filename: GATEWAY, code: gateway({ params: "", body: "return this.hub.subscribe('orders')" }), errors: [{ messageId: "scope" }] },
            // a principal parameter that is a lookalike decorator of another owner proves nothing
            { filename: SUBSCRIPTION, code: subscription({ head: GRAPHQL_HEAD.replace('"@modules/domain/identity"', '"@modules/domain/payment/payment.decorators"') }), errors: [{ messageId: "scope" }] },
            // a name that merely looks like the parameter: the parameter of an inner function is not the principal
            { filename: SUBSCRIPTION, code: subscription({ body: "return ((principal: { id: string }) => this.hub.subscribe(`orders:${principal.id}`))({ id: 'x' })" }), errors: [{ messageId: "scope" }] },
        ],
    }) })
})

  test(`realtime-topic-scope: push streams retain principal scope`, () => {
      assert.doesNotThrow(() => { realtimeTester().run("realtime-topic-scope", realtimeTopicScope, {
          valid: [
              { filename: GATEWAY, code: pushGateway() },
              { filename: GATEWAY, code: pushGateway({ params: "principal: Principal, verifiedId: string", body: "return this.hub.subscribe(['orders', principal.id, verifiedId].join(':'))" }) },
          ],
          invalid: [
              { filename: GATEWAY, code: pushGateway({ body: "return this.hub.subscribe('orders')" }), errors: [{ messageId: "scope" }] },
              { filename: GATEWAY, code: pushGateway({ params: "principal: Principal, topic: string", body: "return this.hub.subscribe(topic)" }), errors: [{ messageId: "scope" }] },
              { filename: GATEWAY, code: pushGateway({ params: "principal: { id: string }" }), errors: [{ messageId: "scope" }] },
              { filename: GATEWAY, code: pushGateway({ head: PUSH_HEAD.replace('import type { Principal } from "@modules/platform/cqrs"', 'import { PaymentService as Principal } from "@modules/domain/payment"') }), errors: [{ messageId: "scope" }] },
              { filename: GATEWAY, code: pushGateway({ body: "return ((principal: Principal) => this.hub.subscribe(`orders:${principal.id}`))({ id: 'x' })" }), errors: [{ messageId: "scope" }] },
              // An inbound handler still needs the identity decorator; a client argument's type proves no authentication.
              { filename: GATEWAY, code: gateway({ head: SOCKET_HEAD + 'import type { Principal } from "@modules/platform/cqrs"\n', params: "principal: Principal" }), errors: [{ messageId: "scope" }] },
          ],
      }) })
  })
