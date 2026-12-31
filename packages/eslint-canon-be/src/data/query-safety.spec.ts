/** Specs of `query-needs-limit`: a read with `take` passes, a read of the whole table is refused. */
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { queryNeedsLimit } from "./query-safety.ts"

const filename = at("src/modules/domain/order/order.service.ts")
const inService = (body: string) => `import { EntityManager } from "typeorm"\nclass OrderService { constructor(private readonly manager: EntityManager) {} read(options: Options) { ${body} } }`

test("query-needs-limit: a list read carries `take`", () => {
    plainTester().run("query-needs-limit", queryNeedsLimit, {
        valid: [
            { filename, code: inService("return this.manager.find(Order, { where: { id }, take: 20 })") },
            { filename, code: inService("const page = { take: 20 }; return this.manager.find(Order, { ...page, where })") },
            // told by another place: not known here
            { filename, code: inService("return this.manager.find(Order, options)") },
            { filename, code: "const found = orders.find((order) => order.id === id)" },
        ],
        invalid: [
            { filename, code: inService("return this.manager.find(Order)"), errors: [{ messageId: "limit" }] },
            { filename, code: inService("const where = { where: { id } }; return this.manager.find(Order, where)"), errors: [{ messageId: "limit" }] },
            { filename, code: inService("return this.manager.findBy(Order, { id })"), errors: [{ messageId: "limit" }] },
            { filename, code: inService("return this.manager.transaction(async (tx) => tx.find(Order, {}))"), errors: [{ messageId: "limit" }] },
        ],
    })
})
