/**
 * Twin tests for the data-access rules (`be-transaction-external-call`, `be-unnamed-data-access`).
 *
 *   node --test src/data/data-access.spec.ts
 *
 * Every case is a virtual file under the typed fixture root, so slots come from the path and `EntityManager`, `DataSource`,
 * `QueryRunner` and the repository types from the `typeorm` stub. The loopholes each rule closes are cases here: a renamed
 * variable, a type alias, property injection, a lookalike injector name, a spec file.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { namedEntityManagerOnly, noEagerRelation, noExternalCallInTransaction, noOuterManagerInTransaction, rules } from "./data-access.ts"
import { at, typedTester } from "../../fixtures/typed/tester.ts"

const tester = typedTester()

const HANDLER = at("src/features/api/checkout/application/place.handler.ts")
const HANDLER_SPEC = at("src/features/api/checkout/application/place.handler.spec.ts")
const SERVICE = at("src/modules/domain/order/order.service.ts")
const DATABASE_MODULE = at("src/modules/platform/database/database.module.ts")
const MIGRATE = at("apps/cli/src/main.ts")
const E2E_WORLD = at("src/tests/world/use-test-world.ts")
const E2E_SPEC = at("src/tests/e2e/checkout/place-order.e2e-spec.ts")
const ENTITY = at("src/modules/domain/order/persistence/entities/order.entity.ts")

const TYPEORM = 'import { DataSource, EntityManager, QueryRunner, Repository, TreeRepository } from "typeorm"\ndeclare class OrderEntity {}\n'
const constructorOf = (parameter: string) => `${TYPEORM}class S { constructor(${parameter}) {} }`

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

test("`be-unnamed-data-access`: no property injection, no injected DataSource or QueryRunner outside the platform database capability, no getRepository", () => {
  assert.doesNotThrow(() => {
      tester.run("named-entity-manager-only", namedEntityManagerOnly, {
          valid: [
              { filename: HANDLER, code: constructorOf("@InjectEntityManagerOf('core') private readonly entityManager: EntityManager") },
              // the platform database capability and the cli hold the connections
              { filename: DATABASE_MODULE, code: constructorOf("private readonly dataSource: DataSource") },
              { filename: DATABASE_MODULE, code: constructorOf("private readonly runner: QueryRunner") },
              { filename: MIGRATE, code: constructorOf("private readonly dataSource: DataSource") },
              // the test world (slot be.tests.world) owns the shared test infrastructure
              { filename: E2E_WORLD, code: constructorOf("private readonly dataSource: DataSource") },
              // a getRepository that is not typeorm's
              { filename: HANDLER, code: "declare const registry: { getRepository(name: string): string }\nregistry.getRepository('orders')" },
              // the database capability may return and provide the connection
              { filename: DATABASE_MODULE, code: `${TYPEORM}export class Wrapper { open(): Promise<DataSource> { return Promise.resolve(new DataSource({ type: "postgres" })) } }\nexport const p = { provide: "X", useFactory: () => new DataSource({ type: "postgres" }) }` },
              // a service receiving a class that hands out no connection
              { filename: SERVICE, code: `${TYPEORM}class Clock { now(): number { return 1 } }\nclass S { constructor(private readonly clock: Clock) {} }` },
              // a manager written as a type is the handler's and service's business, not a connection
              { filename: SERVICE, code: `${TYPEORM}export const run = (manager: EntityManager): Promise<unknown> => manager.query("select 1")` },
          ],
          invalid: [
              { filename: HANDLER, code: `${TYPEORM}declare const manager: EntityManager\nmanager.getRepository(OrderEntity)`, errors: [{ messageId: "getRepository" }] },
              { filename: HANDLER, code: `${TYPEORM}declare const source: DataSource\nsource.getRepository(OrderEntity)`, errors: [{ messageId: "getRepository" }] },
              // a renamed receiver is still the manager
              { filename: HANDLER, code: `${TYPEORM}declare const manager: EntityManager\nconst db = manager\ndb.getRepository(OrderEntity)`, errors: [{ messageId: "getRepository" }] },
              // a spec is not exempt
              { filename: HANDLER_SPEC, code: `${TYPEORM}declare const source: DataSource\nsource.getRepository(OrderEntity)`, errors: [{ messageId: "getRepository" }] },
              { filename: E2E_SPEC, code: `${TYPEORM}declare const source: DataSource
  source.getRepository(OrderEntity)`, errors: [{ messageId: "getRepository" }] },
              // the bootstrap may hold a DataSource but still never binds a repository
              { filename: E2E_WORLD, code: `${TYPEORM}declare const source: DataSource
  source.getRepository(OrderEntity)`, errors: [{ messageId: "getRepository" }] },
              { filename: SERVICE, code: `${TYPEORM}declare const wrapper: { connect(): Promise<DataSource> }
  export const use = async () => { const source = await wrapper.connect(); return source }`, errors: [{ messageId: "exposed" }] },
          ],
      })
  })
})

test("`be-unnamed-data-access`: everything inside a transaction receives the transactional manager", () => {
  assert.doesNotThrow(() => {
      const head = `${TYPEORM}class H {\n constructor(private readonly entityManager: EntityManager, private readonly clock: Date) {}\n async run() {\n`
      const inside = (body: string) => `${head}${body}\n }\n}`
      tester.run("no-outer-manager-in-transaction", noOuterManagerInTransaction, {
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
              { filename: HANDLER_SPEC, code: inside("return this.entityManager.transaction(async (tx) => { await this.entityManager.save(OrderEntity) })"), errors: [{ messageId: "outerManager" }] },
          ],
      })
  })
})

test("contexts/code/be/persistence/entity.yaml: a relation carries no eager: true", () => {
  assert.doesNotThrow(() => {
      tester.run("no-eager-relation", noEagerRelation, {
          valid: [
              { filename: ENTITY, code: "class C { @ManyToOne(() => ProjectEntity, (c) => c.items) project: ProjectEntity }" },
              { filename: ENTITY, code: "class C { @ManyToOne(() => ProjectEntity, (c) => c.items, { eager: false }) project: ProjectEntity }" },
              { filename: ENTITY, code: "class C { @Column({ eager: true }) name: string }" },
          ],
          invalid: [
              { filename: ENTITY, code: "class C { @ManyToOne(() => ProjectEntity, (c) => c.items, { eager: true }) project: ProjectEntity }", errors: [{ messageId: "eager" }] },
              { filename: ENTITY, code: "class C { @OneToMany(() => ItemEntity, (i) => i.project, { eager: true }) items: ItemEntity[] }", errors: [{ messageId: "eager" }] },
          ],
      })
  })
})

test("`be-transaction-external-call`: no transaction spans an external call", () => {
  assert.doesNotThrow(() => {
      const head = `${TYPEORM}import { StripeClient } from "@modules/integrations/stripe/stripe.client"\nimport { BetaPayGateway } from "@modules/integrations/beta-pay/beta-pay.gateway"\nimport { HttpClient } from "@modules/platform/http/http.client"\nimport { EventBus as MessagePublisher } from "@modules/platform/event-bus/event-bus.port"\nimport { HttpClient as LocalClient } from "@modules/domain/order/http.client"\n`
      const S = `${head}class S {\n constructor(private readonly entityManager: EntityManager, private readonly stripe: StripeClient, private readonly betaPay: BetaPayGateway, private readonly http: HttpClient, private readonly publisher: MessagePublisher, private readonly local: LocalClient, private readonly deps: { stripe: StripeClient }) {}\n`
      const inside = (body: string) => `${S} async run() { ${body} }\n}`
      tester.run("no-external-call-in-transaction", noExternalCallInTransaction, {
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
              // a transaction that is not typeorm's
              { filename: HANDLER, code: `${head}declare const queue: { transaction(work: () => void): void }\ndeclare const stripe: StripeClient\nqueue.transaction(() => stripe.charge('1'))` },
          ],
          invalid: [
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await tx.save(OrderEntity); await this.stripe.charge('1') })"), errors: [{ messageId: "external" }] },
              // an integration type that is not named like a client
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await this.betaPay.create('1') })"), errors: [{ messageId: "external" }] },
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await this.http.get('x') })"), errors: [{ messageId: "external" }] },
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await fetch('x') })"), errors: [{ messageId: "external" }] },
              // a chain whose receiver is an integration object
              { filename: HANDLER, code: inside("await this.entityManager.transaction(async (tx) => { await this.deps.stripe.charge('1') })"), errors: [{ messageId: "external" }] },
              // a renamed receiver is still the integration
              { filename: HANDLER, code: inside("const gateway = this.betaPay\n await this.entityManager.transaction(async (tx) => { await gateway.create('1') })"), errors: [{ messageId: "external" }] },
              { filename: HANDLER_SPEC, code: inside("await this.entityManager.transaction(async (tx) => { await this.stripe.charge('1') })"), errors: [{ messageId: "external" }] },
          ],
      })
  })
})
