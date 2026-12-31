/** Specs of `no-raw-sql`: the chosen way passes, the other one is refused. */
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { noRawSql } from "./no-raw-sql.ts"

const SERVICE = at("src/modules/domain/order/order.service.ts")
const HEAD = "import { EntityManager } from \"typeorm\"\nclass OrderService { constructor(private readonly manager: EntityManager) {} read() { return "
const inService = (expression: string) => `${HEAD}${expression} } }`

test("no-raw-sql: entities on the manager pass, SQL text and a repository are refused", () => {
    plainTester().run("no-raw-sql", noRawSql, {
        valid: [
            { filename: SERVICE, code: inService("this.manager.find(Order, { take: 20 })") },
            { filename: SERVICE, code: inService("this.manager.createQueryBuilder(Order, \"order\").getMany()") },
            { filename: SERVICE, code: "const rows = await reach.objects(Order).query({ limit: 20 })" },
            { filename: at("src/tests/world/probe.ts"), code: "await manager.query(\"SELECT 1\")" },
            // a test makes a state the app refuses to make
            { filename: at("src/tests/integration/order/late.integration-spec.ts"), code: "await manager.query(\"alter table events disable trigger refuse\")" },
            { filename: at("src/modules/platform/database/database.sql.ts"), code: "export const text = 1" },
            { filename: at("src/tests/world/a.sql.ts"), code: "import { sql } from \"@modules/platform/database\"" },
        ],
        invalid: [
            // one line: at the use when the tag is used, at the import when it is not
            { filename: SERVICE, code: "import { sql } from \"typeorm\"\nconst text = sql`SELECT 1`", errors: [{ messageId: "template", line: 2 }] },
            { filename: SERVICE, code: "import { sql, SqlIdent as I } from \"@modules/platform/database\"", errors: [{ messageId: "imported" }, { messageId: "imported" }] },
            { filename: at("src/modules/domain/order/order.sql.ts"), code: "export const COLUMNS = \"id, total\"", errors: [{ messageId: "file" }] },
            { filename: SERVICE, code: inService("this.manager.query(statement)"), errors: [{ messageId: "query" }] },
            { filename: SERVICE, code: "await client.query(`SELECT * FROM orders`)", errors: [{ messageId: "query" }] },
            { filename: SERVICE, code: "const text = sql`SELECT 1`", errors: [{ messageId: "template" }] },
            { filename: SERVICE, code: inService("this.manager.getRepository(Order).find()"), errors: [{ messageId: "builder" }] },
            { filename: SERVICE, code: "await callDbFunction(manager, \"order_total\", [id])", errors: [{ messageId: "unlisted" }] },
        ],
    })
})
