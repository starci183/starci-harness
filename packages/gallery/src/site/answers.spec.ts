// What a frame is answered with: `answers.json` under, the shape's own mock over it, its patch last; nothing from another record.
import assert from "node:assert/strict"
import { test } from "node:test"
import { answersOf, defaultsOf, emptied, patched } from "./answers.ts"
import { completer, operationsOf } from "./complete.ts"

const SCHEMA = `
type Query { order: Order!, orders: Orders! }
type Order { id: String!, code: String!, status: Status!, note: String, lines: [Line!]! }
type Line { title: String!, count: Int! }
type Orders { total: Int!, items: [Line!]! }
enum Status { WAITING PAID }
`
const SOURCE = `const LINES = gql\`lines { title count }\`
export const ORDER = gql\`query Order { order { id code status note \${LINES} } }\`
export const ORDERS = gql\`query Orders { orders { total items { title count } } }\``

const complete = completer(SCHEMA, operationsOf([SOURCE]))

test("an answer is made whole against the schema, a missing word taken from answers.json", () => {
    const answer = complete("Order", { data: { order: { status: "PAID", lines: [{ title: "a" }] } } }, { data: { order: { code: "DH1" } } })
    assert.deepEqual((answer as { data: { order: unknown } }).data.order, { __typename: "Order", id: "", code: "DH1", status: "PAID", note: null, lines: [{ __typename: "Line", title: "a", count: 0 }] })
    assert.deepEqual(complete("Order", { errors: [1] }), { errors: [1] })
})

test("the shape's mock lies over answers.json and its patch over both", () => {
    const under = { Order: { data: { order: { id: "1", code: "DH1", status: "WAITING", note: null, lines: [] } } }, Orders: { data: { orders: { total: 2, items: [{ title: "a" }] } } } }
    const own = answersOf({ Orders: "empty", "GET /x": { a: 1 } }, { Order: [["data.order.status", "PAID"]], "GET /x": [["a", 2]] }, under, complete)
    assert.deepEqual(Object.keys(own).sort(), ["GET /x", "Order", "Orders"])
    assert.deepEqual(own["GET /x"], { a: 2 })
    assert.equal((own.Order as { data: { order: { status: string } } }).data.order.status, "PAID")
    assert.deepEqual((own.Orders as { data: { orders: { total: number; items: unknown[] } } }).data.orders.items, [])
    assert.equal((own.Orders as { data: { orders: { total: number } } }).data.orders.total, 0)
})

test("a directive keeps its shape and every answer of it is changed", () => {
    const defaults = defaultsOf({ Order: { $sequence: [{ data: { order: {} } }, "hang"] } }, complete)
    const sequence = (defaults.Order as { $sequence: unknown[] }).$sequence
    assert.equal(sequence[1], "hang")
    assert.equal((sequence[0] as { data: { order: { status: string } } }).data.order.status, "WAITING")
})

test("a patch adds to a list with `+` and passes over a path that is not there", () => {
    assert.deepEqual(patched({ a: [1] }, [["a.+", 2], ["b.c", 3]]), { a: [1, 2] })
    assert.deepEqual(emptied({ total: 3, items: [{ x: 1 }], tabs: [{ count: 4 }] }), { total: 0, items: [], tabs: [{ count: 0 }] })
})
