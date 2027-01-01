// The records beside the components: what a folder says, how `shared` and a shape join, and what a review makes a thing stand at.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { expandShared, joined, kindOfFolder, readRecords, readThings, sharedOf } from "./records.ts"
import { shapeStateOf, shapeStatus } from "./shape.ts"

const RECORD = `title: Đơn hàng
area: checkout
at: /orders/[code]
parts:
  qr: { title: mã QR }
  cancel: { title: nút Huỷ đơn, place: open, why: lý do }
shapes:
  waiting: { title: Chờ chuyển khoản, has: [qr, cancel] }
  closed: { title: Đã đóng, has: [qr], covers: [hết hạn], widths: [390] }
views:
  confirm:
    kind: overlay
    title: Hỏi lại
    purpose: hỏi trước khi huỷ
    parts: { ask: { title: câu hỏi } }
    shapes: { open: { title: Đang hỏi, has: [ask] } }
review:
  by: a-model
  at: "2026-01-02T03:04:05Z"
  seen: [waiting, confirm/open]
  findings:
    - { shape: waiting, says: chữ bị cắt, verdict: open }
`

test("a folder says what it holds", () => {
    assert.equal(kindOfFolder("apps/web/src/components/blocks/Order"), "block")
    assert.equal(kindOfFolder("packages/ui/src/frames/Frame"), "block")
    assert.equal(kindOfFolder("apps/web/src/features/pages/OrderPage"), "page")
    assert.equal(kindOfFolder("apps/web/src/features/layouts/Shell"), "layout")
    assert.equal(kindOfFolder("apps/web/src/features/overlays/Sheet"), "overlay")
})

test("params and mock of `shared` and of a shape join by key, everything else is replaced whole", () => {
    const sample = joined({ params: { a: "1", b: "2" }, mock: { A: 1, B: 1 }, actions: [{ press: "a" }] }, { params: { b: "3" }, mock: { B: 2 }, actions: [] })
    assert.deepEqual(sample, { params: { a: "1", b: "3" }, mock: { A: 1, B: 2 }, actions: [] })
})

test("$shared takes the file of its name, and never itself", () => {
    const files: Record<string, unknown> = { one: { two: { $shared: "two" } }, two: [2], self: { $shared: "self" } }
    const shared = (name: string): unknown => files[name]
    assert.deepEqual(expandShared({ x: { $shared: "one" } }, shared), { x: { two: [2] } })
    assert.throws(() => expandShared({ $shared: "self" }, shared), /takes itself/u)
})

test("the things of a tree: views are shapes of the thing, a shared name carries its path, a broken file is told", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "starci-records-"))
    const write = (file: string, text: string): void => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), text)
    }
    write("apps/web/src/components/blocks/Order/shape.yaml", RECORD)
    write("apps/web/src/components/blocks/Order/shape.json", JSON.stringify({ shared: { mock: { Order: { $shared: "order" } } }, closed: { params: { code: "D2" } } }))
    write("apps/admin/src/components/blocks/Order/shape.yaml", "title: x\nshapes: { a: {} }\n")
    write("apps/web/src/features/pages/Broken/shape.yaml", "title: [\n")
    write("gallery/shared/order.json", "{}")
    write("node_modules/x/shape.yaml", RECORD)
    const read = readRecords(root)
    assert.equal(read.problems.length, 1)
    const { things } = readThings(read.records, "web", ["admin", "web"])
    assert.deepEqual(things.map((thing) => [thing.doc.id, thing.doc.app]), [["blocks/apps.admin.src.components.blocks.Order", "admin"], ["blocks/apps.web.src.components.blocks.Order", "web"]])
    const order = things[1]
    assert.ok(order)
    assert.deepEqual(things.map((thing) => thing.doc.shapes[0]?.file), ["Order__a", "Order__waiting"], "a frame belongs to its app, where the name is one alone")
    const alone = readThings(read.records, "web", ["web"]).things.map((thing) => thing.doc.shapes[0]?.file)
    assert.deepEqual(alone, ["apps.admin.src.components.blocks.Order__a", "apps.web.src.components.blocks.Order__waiting"], "one app draws both")
    assert.deepEqual(order.doc.shapes.map((shape) => [shape.id, shape.title, shape.widths, shape.parts]), [
        ["waiting", "Chờ chuyển khoản", ["1440", "390"], ["mã QR", "nút Huỷ đơn"]],
        ["closed", "Đã đóng", ["390"], ["mã QR"]],
        ["confirm/open", "Hỏi lại: Đang hỏi", ["1440", "390"], ["câu hỏi"]],
    ])
    assert.equal(order.draws["confirm/open"]?.kind, "overlay")
    assert.equal(order.draws["confirm/open"].at, "/orders/[code]")
    assert.deepEqual(order.draws.closed?.sample, { mock: { Order: { $shared: "order" } }, params: { code: "D2" } })
    assert.equal(sharedOf(root)("order") !== undefined, true)
    assert.throws(() => sharedOf(root)("none"), /no shared data/u)
    fs.rmSync(root, { recursive: true, force: true })
})

test("where a thing and each shape of it stand", () => {
    const review = { by: "m", at: null, seen: ["a", "b"], findings: [{ shape: "a", says: "x", fix: null, law: null, verdict: "open" as const, why: null }], ask: null }
    assert.equal(shapeStatus(null, ["a"]), "none")
    assert.equal(shapeStatus({ ...review, findings: null }, ["a"]), "waiting")
    assert.equal(shapeStatus({ ...review, ask: "?" }, ["a"]), "owner")
    assert.equal(shapeStatus(review, ["a", "b"]), "open")
    assert.equal(shapeStatus({ ...review, findings: [] }, ["a", "c"]), "stale")
    assert.equal(shapeStatus({ ...review, findings: [] }, ["a", "b"]), "reviewed")
    assert.deepEqual(["a", "b", "c"].map((shape) => shapeStateOf(review, shape)), ["open", "reviewed", "none"])
})
