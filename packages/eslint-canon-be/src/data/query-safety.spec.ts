/**
 * Twin tests for the query-safety rules (R36, `be-sql-interpolated`, `be-query-unbounded`, `be-query-in-loop`).
 *
 *   node --test src/data/query-safety.spec.ts
 *
 * Cases are virtual files under the typed fixture root: the slot comes from the path, `EntityManager` from the `typeorm`
 * stub, `SqlText`, `SqlIdent` and the `sql` tag from the fixture `platform/database/database.sql.ts`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { noInterpolatedSql, noQueryInLoop, queryNeedsLimit, rules } from "./query-safety.ts"
import { at, typedTester } from "../../fixtures/typed/tester.ts"

const tester = typedTester()

const HANDLER = at("src/features/api/checkout/application/place.handler.ts")
const HANDLER_SPEC = at("src/features/api/checkout/application/place.handler.spec.ts")
const SQL_FILE = at("src/modules/domain/order/persistence/order.sql.ts")
const MIGRATION = at("src/modules/domain/order/persistence/migrations/1730000000000-create-orders.ts")

const HEAD = [
    'import { DataSource, EntityManager, QueryRunner } from "typeorm"',
    'import { ident, sql, type SqlIdent, type SqlText } from "@modules/platform/database/database.sql"',
    "declare class OrderEntity {}",
    "declare const manager: EntityManager",
    "declare const runner: QueryRunner",
    "declare const source: DataSource",
    "declare const FIND_ORDERS: SqlText",
    "declare const owner: string",
    "",
].join("\n")
const code = (body: string) => `${HEAD}${body}`

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})



test("`be-sql-interpolated`: a substitution in the sql tag is a SqlIdent; a .query string is never built", () => {
    assert.doesNotThrow(() => { tester.run("no-interpolated-sql", noInterpolatedSql, {
        valid: [
            { filename: SQL_FILE, code: code("export const A = sql`SELECT id FROM orders WHERE owner = $1`") },
            { filename: SQL_FILE, code: code("export const B = sql`SELECT ${ident('id', ['id'])} FROM orders`") },
            { filename: SQL_FILE, code: code("declare const column: SqlIdent\nexport const C = sql`SELECT ${column} FROM orders`") },
            { filename: HANDLER, code: code("await manager.query(FIND_ORDERS, [owner])") },
            // a template that is not a database call
            { filename: HANDLER, code: "declare const queue: { query(text: string): void }\ndeclare const name: string\nqueue.query(`hello ${name}`)" },
        ],
        invalid: [
            // a migrations/ folder of the back end is no exception
            { filename: MIGRATION, code: code("await runner.query(`ALTER TABLE ${owner} ADD COLUMN x int`)"), errors: [{ messageId: "built" }] },
            { filename: SQL_FILE, code: code("export const A = sql`SELECT id FROM orders WHERE owner = '${owner}'`"), errors: [{ messageId: "substitution" }] },
            { filename: SQL_FILE, code: code("const name: string = 'id'\nexport const C = sql`SELECT ${name} FROM orders`"), errors: [{ messageId: "substitution" }] },
            { filename: SQL_FILE, code: code("declare const size: number\nexport const D = sql`SELECT id FROM orders LIMIT ${size}`"), errors: [{ messageId: "substitution" }] },
            // a renamed tag is the same tag
            { filename: SQL_FILE, code: 'import { sql as q } from "@modules/platform/database/database.sql"\ndeclare const name: string\nexport const E = q`SELECT ${name} FROM orders`', errors: [{ messageId: "substitution" }] },
            { filename: HANDLER, code: code("await manager.query(`SELECT id FROM orders WHERE owner = '${owner}'`)"), errors: [{ messageId: "built" }] },
            { filename: HANDLER, code: code("await manager.query('SELECT id FROM orders WHERE owner = ' + owner)"), errors: [{ messageId: "built" }] },
            { filename: HANDLER, code: code("const db = manager\nawait db.query(`SELECT ${owner}`)"), errors: [{ messageId: "built" }] },
            { filename: HANDLER_SPEC, code: code("await runner.query(`SELECT ${owner}`)"), errors: [{ messageId: "built" }] },
        ],
    }) })
})

const CALL_CLIENT = at("src/modules/platform/database/database.client.ts")
const OTHER_DATABASE_CLIENT = at("src/modules/platform/database/session.client.ts")
const DOMAIN_CLIENT = at("src/modules/domain/order/order.client.ts")

/** The brands, the checked parts and the call of the `be-persistence-no-raw-sql` call-statement file, as the skeleton writes them. */
const CALL_HEAD = [
    'import { EntityManager } from "typeorm"',
    "declare const functionPartBrand: unique symbol",
    "declare const parameterListBrand: unique symbol",
    "type DbFunctionPart = string & { readonly [functionPartBrand]: true }",
    "type DbParameterList = string & { readonly [parameterListBrand]: true }",
    "declare const manager: EntityManager",
    "declare const schema: DbFunctionPart",
    "declare const fn: DbFunctionPart",
    "declare const parameters: DbParameterList",
    "declare const owner: string",
    "",
].join("\n")
const call = (body: string) => `${CALL_HEAD}${body}`
const CHECKED_CALL = 'export const run = () => manager.query(`SELECT * FROM "${schema}"."${fn}"(${parameters})`, [owner])'

test("`be-sql-interpolated` with `be-persistence-no-raw-sql`: only the call-statement file splices its own checked parts into a .query template", () => {
    assert.doesNotThrow(() => { tester.run("no-interpolated-sql", noInterpolatedSql, {
        valid: [
            { filename: CALL_CLIENT, code: call(CHECKED_CALL) },
            { filename: CALL_CLIENT, code: call("export const lock = () => manager.query('SELECT pg_notify($1, $2)', [owner, owner])") },
        ],
        invalid: [
            // any other substitution in the owner file stays refused, beside checked parts or alone
            { filename: CALL_CLIENT, code: call('export const run = () => manager.query(`SELECT * FROM "${schema}"."${owner}"(${parameters})`)'), errors: [{ messageId: "built" }] },
            { filename: CALL_CLIENT, code: call("export const run = () => manager.query(`SELECT * FROM orders WHERE owner = '${owner}'`)"), errors: [{ messageId: "built" }] },
            // a look-alike string, unbranded, is not a checked part
            { filename: CALL_CLIENT, code: call('declare const loose: string\nexport const run = () => manager.query(`SELECT * FROM "${loose}"."${fn}"()`)'), errors: [{ messageId: "built" }] },
            // concatenation stays refused in the owner file
            { filename: CALL_CLIENT, code: call("export const run = () => manager.query('SELECT * FROM ' + schema)"), errors: [{ messageId: "built" }] },
            // the same pattern in any other file is refused: another client of platform/database, a domain client
            { filename: OTHER_DATABASE_CLIENT, code: call(CHECKED_CALL), errors: [{ messageId: "built" }] },
            { filename: DOMAIN_CLIENT, code: call(CHECKED_CALL), errors: [{ messageId: "built" }] },
        ],
    }) })
})

test("`be-query-unbounded`: find, findBy and findAndCount on an EntityManager state take", () => {
    assert.doesNotThrow(() => { tester.run("query-needs-limit", queryNeedsLimit, {
        valid: [
            { filename: HANDLER, code: code("await manager.find(OrderEntity, { where: { owner }, take: 50 })") },
            { filename: HANDLER, code: code("const options = { take: 50 }; await manager.find(OrderEntity, options)") },
            { filename: HANDLER, code: code("await manager.find(OrderEntity, { where: { owner }, ...{ take: 5 } })") },
            { filename: HANDLER, code: code("await manager.findAndCount(OrderEntity, { take: 50, skip: 0 })") },
            // Array.prototype.find is not a query
            { filename: HANDLER, code: "declare const items: Array<{ id: string }>\nitems.find((item) => item.id === 'x')" },
            // a `find` on something that is not an EntityManager, whatever it is called
            { filename: HANDLER, code: "declare const manager: { find(options: object): void }\nmanager.find({ where: {} })" },
        ],
        invalid: [
            { filename: HANDLER, code: code("await manager.find(OrderEntity, { where: { owner } })"), errors: [{ messageId: "find" }] },
            { filename: HANDLER, code: code("await manager.find(OrderEntity)"), errors: [{ messageId: "find" }] },
            // a bound must be written where it can be read
            { filename: HANDLER, code: code("declare const options: object\nawait manager.find(OrderEntity, options)"), errors: [{ messageId: "find" }] },
            { filename: HANDLER, code: code("await manager.find(OrderEntity, { take: undefined })"), errors: [{ messageId: "find" }] },
            { filename: HANDLER, code: code("await manager.find(OrderEntity, { take: 5, ...{ take: undefined } })"), errors: [{ messageId: "find" }] },
            { filename: HANDLER, code: code("declare const options: { take?: number }; await manager.find(OrderEntity, options)"), errors: [{ messageId: "find" }] },
            { filename: HANDLER, code: code("await manager.findAndCount(OrderEntity, { where: { owner } })"), errors: [{ messageId: "find" }] },
            { filename: HANDLER, code: code("await manager.findBy(OrderEntity, { owner })"), errors: [{ messageId: "findBy" }] },
            // a renamed receiver, and a spec, are the same rule
            { filename: HANDLER, code: code("const db = manager\nawait db.find(OrderEntity, { where: { owner } })"), errors: [{ messageId: "find" }] },
            { filename: HANDLER_SPEC, code: code("await manager.find(OrderEntity, { where: { owner } })"), errors: [{ messageId: "find" }] },
        ],
    }) })
})

test("`be-query-in-loop`: an EntityManager read does not run once per element of a loop", () => {
    assert.doesNotThrow(() => { tester.run("no-query-in-loop", noQueryInLoop, {
        valid: [
            // one read before the loop
            { filename: HANDLER, code: code("declare const ids: Array<string>\nconst rows = await manager.find(OrderEntity, { take: 50 })\nfor (const id of ids) { use(rows, id) }") },
            // a write per element is not this rule's business
            { filename: HANDLER, code: code("declare const plans: Array<object>\nfor (const plan of plans) { await manager.save(plan) }") },
            // a polling loop waits for state to change
            { filename: HANDLER, code: code("while (true) { const row = await manager.findOne(OrderEntity, { where: {} }); if (row) break }") },
            // a receiver that is not a manager, and Array.prototype.find
            { filename: HANDLER, code: "declare const ids: Array<string>\ndeclare const mailer: { find(id: string): void }\nfor (const id of ids) { mailer.find(id) }" },
            { filename: HANDLER, code: "declare const items: Array<{ id: string }>\ndeclare const lookup: Array<{ id: string }>\nitems.map((item) => lookup.find((entry) => entry.id === item.id))" },
        ],
        invalid: [
            { filename: HANDLER, code: code("declare const ids: Array<string>\nfor (const id of ids) { await manager.findOne(OrderEntity, { where: { id } }) }"), errors: [{ messageId: "inLoop" }] },
            { filename: HANDLER, code: code("declare const ids: Array<string>\nfor (let i = 0; i < ids.length; i += 1) { await manager.count(OrderEntity, { where: { owner: ids[i] } }) }"), errors: [{ messageId: "inLoop" }] },
            { filename: HANDLER, code: code("declare const ids: Array<string>\nawait Promise.all(ids.map((id) => manager.findOne(OrderEntity, { where: { id } })))"), errors: [{ messageId: "inLoop" }] },
            { filename: HANDLER, code: code("declare const ids: Array<string>\nids.forEach(async (id) => { await manager.find(OrderEntity, { where: { id }, take: 1 }) })"), errors: [{ messageId: "inLoop" }] },
            // a renamed receiver is the same manager
            { filename: HANDLER, code: code("declare const ids: Array<string>\nconst db = manager\nfor (const id of ids) { await db.findOne(OrderEntity, { where: { id } }) }"), errors: [{ messageId: "inLoop" }] },
            { filename: HANDLER_SPEC, code: code("declare const ids: Array<string>\nfor (const id of ids) { await manager.findOne(OrderEntity, { where: { id } }) }"), errors: [{ messageId: "inLoop" }] },
        ],
    }) })
})
