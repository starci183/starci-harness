/**
 * Twin tests for the data-access rules (`be-unnamed-data-access`); the two transaction rules are in transactions.spec.ts.
 *
 *   node --test src/data/data-access.spec.ts
 *
 * Every case is a virtual file under the typed fixture root, so slots come from the path and `EntityManager`, `DataSource`,
 * `QueryRunner` and the repository types from the `typeorm` stub. The loopholes each rule closes are cases here: a renamed
 * variable, a type alias, property injection, a lookalike injector name, a spec file.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { namedEntityManagerOnly, noEagerRelation, rules } from "./data-access.ts"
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

test("contexts/code/data.md: a relation carries no eager: true", () => {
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
