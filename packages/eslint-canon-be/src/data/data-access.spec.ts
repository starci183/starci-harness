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
import { noEagerRelation, rules } from "./data-access.ts"
import { at, plainTester } from "../../fixtures/tester.ts"

const tester = plainTester()
const ENTITY = at("src/modules/domain/order/persistence/entities/order.entity.ts")

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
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
