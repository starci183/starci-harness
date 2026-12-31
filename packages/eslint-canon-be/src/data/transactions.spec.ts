/**
 * The two rules on what may stand inside a database transaction (`be-transaction-external-call`, `be-unnamed-data-access`).
 *
 * Each case is one file and its place: the rule reads its text and its path, no type and no other file. What the rule lets through
 * stands among the valid cases, marked LET THROUGH.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { noExternalCallInTransaction, noOuterManagerInTransaction } from "./data-access.ts"
import { at, plainTester } from "../../fixtures/plain-tester.ts"

const HANDLER = at("src/features/api/checkout/application/place.handler.ts")
const HANDLER_SPEC = at("src/features/api/checkout/application/place.handler.spec.ts")
const SERVICE = at("src/modules/domain/order/order.service.ts")

const TYPEORM = 'import { DataSource, EntityManager, QueryRunner, Repository, TreeRepository } from "typeorm"\ndeclare class OrderEntity {}\n'

test("`be-unnamed-data-access`: everything inside a transaction receives the transactional manager", () => {
  assert.doesNotThrow(() => {
      const head = `${TYPEORM}class H {\n constructor(private readonly entityManager: EntityManager, private readonly clock: Date) {}\n async run() {\n`
      const inside = (body: string) => `${head}${body}\n }\n}`
      plainTester().run("no-outer-manager-in-transaction", noOuterManagerInTransaction, {
          valid: [
              // the callback uses only the manager it was handed, under any name
              { filename: HANDLER, code: inside("return this.entityManager.transaction(async (manager) => { await manager.save(OrderEntity); return manager.query('x') })") },
              { filename: HANDLER, code: inside("return this.entityManager.transaction(async (tx) => { await tx.save(OrderEntity) })") },
              // an isolation level before the callback
              { filename: HANDLER, code: inside("return this.entityManager.transaction('SERIALIZABLE', async (tx) => { await tx.save(OrderEntity) })") },
              // a value that is not a manager
              { filename: HANDLER, code: inside("return this.entityManager.transaction(async (tx) => { this.clock.getTime(); return tx.save(OrderEntity) })") },
              // not a transaction call
              { filename: HANDLER, code: inside("return this.entityManager.find(OrderEntity)") },
              // a manager declared inside the callback is the callback's own
              { filename: HANDLER, code: inside("return this.entityManager.transaction(async (tx) => { const inner = tx; await inner.save(OrderEntity) })") },
              // LET THROUGH: nobody writes the type of the outer value in this file
              { filename: HANDLER, code: `${TYPEORM}import { shared } from "./shared"\nasync function run(manager: EntityManager) { await manager.transaction(async (tx) => { await shared.save(OrderEntity) }) }` },
              // a transaction that is not typeorm's
              { filename: HANDLER, code: "declare const queue: { transaction(work: () => void): void }\ndeclare const outer: { save(): void }\nqueue.transaction(() => outer.save())" },
          ],
          invalid: [
              { filename: HANDLER, code: inside("return this.entityManager.transaction(async (tx) => { await this.entityManager.save(OrderEntity) })"), errors: [{ messageId: "outerManager" }] },
              // the second write is the one that escapes
              { filename: HANDLER, code: inside("return this.entityManager.transaction(async (tx) => { await tx.save(OrderEntity); await this.entityManager.save(OrderEntity) })"), errors: [{ messageId: "outerManager" }] },
              // a renamed outer manager is found by type, not by `this.<field>`
              { filename: HANDLER, code: inside("const outer = this.entityManager\n return this.entityManager.transaction(async (tx) => { await outer.save(OrderEntity) })"), errors: [{ messageId: "outerManager" }] },
              // a manager parameter of the enclosing method is outside the callback too
              { filename: HANDLER, code: `${TYPEORM}async function run(manager: EntityManager, other: EntityManager) { await manager.transaction(async (tx) => { await other.save(OrderEntity) }) }`, errors: [{ messageId: "outerManager" }] },
              // a manager reached through a data source
              { filename: HANDLER, code: `${TYPEORM}async function run(source: DataSource) { await source.transaction(async (tx) => { await source.manager.save(OrderEntity) }) }`, errors: [{ messageId: "outerManager" }] },
              // an alias of the type, a `!`, and a manager known by its injector alone
              { filename: HANDLER, code: `${TYPEORM}type Db = EntityManager\nasync function run(manager: Db, other: Db | null) { await manager.transaction(async (tx) => { await other!.save(OrderEntity) }) }`, errors: [{ messageId: "outerManager" }] },
              { filename: HANDLER, code: `${TYPEORM}class H { constructor(@InjectEntityManagerOf("core") private readonly db) {}\n run() { return this.db.transaction(async (tx) => { await this.db.save(OrderEntity) }) } }`, errors: [{ messageId: "outerManager" }] },
              { filename: HANDLER_SPEC, code: inside("return this.entityManager.transaction(async (tx) => { await this.entityManager.save(OrderEntity) })"), errors: [{ messageId: "outerManager" }] },
          ],
      })
  })
})

test("`be-transaction-external-call`: no transaction spans an external call", () => {
  assert.doesNotThrow(() => {
      const head = `${TYPEORM}import { StripeClient } from "@modules/integrations/stripe/stripe.client"\nimport { BetaPayGateway } from "@modules/integrations/beta-pay/beta-pay.gateway"\nimport { HttpClient } from "@modules/platform/http/http.client"\nimport { EventBus as MessagePublisher } from "@modules/platform/event-bus/event-bus.port"\nimport { HttpClient as LocalClient } from "@modules/domain/order/http.client"\n`
      const S = `${head}class S {\n constructor(private readonly entityManager: EntityManager, private readonly stripe: StripeClient, private readonly betaPay: BetaPayGateway, private readonly http: HttpClient, private readonly publisher: MessagePublisher, private readonly local: LocalClient, private readonly deps: { stripe: StripeClient }) {}\n`
      const inside = (body: string) => `${S} async run() { ${body} }\n}`
      plainTester().run("no-external-call-in-transaction", noExternalCallInTransaction, {
          valid: [
              // only the transactional manager
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await tx.save(OrderEntity) })") },
              // commit first, then call out
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await tx.save(OrderEntity) })\n await this.stripe.charge('1')") },
              // fetch outside a transaction
              { filename: HANDLER, code: "async function run() { await fetch('x') }" },
              // the event bus writes the outbox through the transaction: publishing inside it is the one allowed way to announce a change
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await this.publisher.publish({}, tx) })") },
              // a receiver typed from neither an integration nor the platform is not external, whatever it is called
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await this.local.get('x') })") },
              // LET THROUGH: nobody writes here what the factory returns
              { filename: HANDLER, code: inside("const client = this.local.client()\n await this.entityManager.transaction(async (tx) => { await client.charge('1') })") },
              // a transaction that is not typeorm's
              { filename: HANDLER, code: `${head}declare const queue: { transaction(work: () => void): void }\ndeclare const stripe: StripeClient\nqueue.transaction(() => stripe.charge('1'))` },
          ],
          invalid: [
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await tx.save(OrderEntity); await this.stripe.charge('1') })"), errors: [{ messageId: "external" }] },
              // an integration type that is not named like a client
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await this.betaPay.create('1') })"), errors: [{ messageId: "external" }] },
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await this.http.get('x') })"), errors: [{ messageId: "external" }] },
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await fetch('x') })"), errors: [{ messageId: "external" }] },
              // the integration reached by a relative path, and its own exported object
              { filename: SERVICE, code: `${TYPEORM}import { stripe } from "../../integrations/stripe"\nexport const run = (manager: EntityManager) => manager.transaction(async (tx) => { await stripe.charge("1") })`, errors: [{ messageId: "external" }] },
              // a chain whose receiver is an integration object
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await this.deps.stripe.charge('1') })"), errors: [{ messageId: "external" }] },
              // a renamed receiver is still the integration
              { filename: HANDLER, code: inside("const gateway = this.betaPay\n await this.entityManager.transaction(async (tx) => { await gateway.create('1') })"), errors: [{ messageId: "external" }] },
              { filename: HANDLER_SPEC, code: inside("await this.entityManager.transaction(async (tx) => { await this.stripe.charge('1') })"), errors: [{ messageId: "external" }] },
          ],
      })
  })
})
