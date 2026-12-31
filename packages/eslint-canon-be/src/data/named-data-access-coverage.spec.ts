/** `be-unnamed-data-access` proves every shipped data-access enforcer. */
// proves: BE_UNNAMED_DATA_ACCESS
// proves: BE_UNNAMED_DATA_ACCESS
import test from "node:test"
import { namedEntityManagerOnly, noEagerRelation, noOuterManagerInTransaction } from "./data-access.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from "../../fixtures/typed/tester.ts"
import { at as plainAt, plainTester } from "../../fixtures/plain-tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"

const PLAIN_HANDLER = plainAt("src/features/api/checkout/application/place.handler.ts")
const HANDLER = at("src/features/api/checkout/application/place.handler.ts")
const ENTITY = at("src/modules/domain/order/persistence/entities/order.entity.ts")
const TYPEORM = 'import { EntityManager, DataSource, Repository } from "typeorm"; declare class OrderEntity {};\n'
const NAMED_MANAGER = TYPEORM + "class Service { constructor(@InjectEntityManagerOf('core') private readonly entityManager: EntityManager) {} }"

test(`\`be-unnamed-data-access\` accepts direct named data access and rejects every forbidden alternative`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      ruleTester({ root: TYPED_ROOT, hfs }).run("named-entity-manager-only", namedEntityManagerOnly, {
          valid: [{ filename: HANDLER, code: NAMED_MANAGER }],
          invalid: [
              { filename: HANDLER, code: TYPEORM + "declare const manager: EntityManager; manager.getRepository(OrderEntity)", errors: [{ messageId: "getRepository" }] },
          ],
      })

      ruleTester({ root: TYPED_ROOT, hfs }).run("no-eager-relation", noEagerRelation, {
          valid: [{ filename: ENTITY, code: "class CartItemEntity { @ManyToOne(() => OrderEntity, { eager: false }) order: OrderEntity }" }],
          invalid: [{ filename: ENTITY, code: "class CartItemEntity { @ManyToOne(() => OrderEntity, { eager: true }) order: OrderEntity }", errors: [{ messageId: "eager" }] }],
      })

      plainTester().run("no-outer-manager-in-transaction", noOuterManagerInTransaction, {
          valid: [{ filename: PLAIN_HANDLER, code: TYPEORM + "declare const manager: EntityManager; await manager.transaction(async (tx) => { await tx.save(OrderEntity) })" }],
          invalid: [{ filename: PLAIN_HANDLER, code: TYPEORM + "declare const manager: EntityManager; await manager.transaction(async (tx) => { await manager.save(OrderEntity) })", errors: [{ messageId: "outerManager" }] }],
      })
  })
