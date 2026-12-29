// The gallery by shape: what a record reads as, which pictures it asks for, and that a skeleton is shot with nothing answered.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { loadGallery } from "./load.ts"
import { readShapes, shapeShot, shapeStatus } from "./shape.ts"
import { discoverShapes, overlayAlone, shapeJobs, withMargin } from "./shooter/shapes.ts"

const RECORD = `schema: 2
kind: block
title: Đơn hàng
area: checkout
source: fe/apps/web/src/components/blocks/Order
at: /checkout/orders/[code]
data: checkout/order
parts:
  qr: { title: mã QR }
  cancel: { title: nút Huỷ đơn }
  notice: { title: câu báo }
shapes:
  waiting: { title: Chờ chuyển khoản, has: [qr, cancel], loading: true }
  closed: { title: Đã đóng, has: [notice], covers: [hết hạn, đã huỷ], widths: [390], data: checkout/order-expired }
`

function repo(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "starci-shapes-"))
    const write = (file: string, text: string): void => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), text)
    }
    write("gallery/shapes/blocks/Order/shape.yaml", RECORD)
    write("gallery/shapes/blocks/Order/waiting.1440.png", "png")
    write("gallery/shapes/blocks/Order/old.1440.png", "png")
    write("gallery/shapes/overlays/Broken/shape.yaml", "schema: 2\ntitle: x\n")
    write("gallery/shapes/overlays/Other/shape.yaml", RECORD.replace("schema: 2", "schema: 1"))
    write("gallery/data/checkout/order.json", JSON.stringify({ params: { code: "DH1" }, waitFor: "h1", mock: { Order: { data: { order: { status: "paid" } } } } }))
    write("gallery/data/checkout/order-expired.json", JSON.stringify({ params: { code: "DH2" }, patch: { Order: [["data.order.status", "expired"]] } }))
    return root
}

test("a record keeps its shapes, their parts and the cases that share them", () => {
    const doc = readShapes("blocks", "Order", { schema: 2, kind: "block", parts: { x: { title: "ô" } }, shapes: { a: { has: ["x", ""], widths: [390] }, b: "no map" } })
    assert.equal(doc?.kind, "block")
    assert.equal(doc.component, "Order")
    assert.deepEqual(doc.shapes.map((shape) => [shape.id, shape.parts, shape.widths, shape.loading]), [["a", ["ô"], ["390"], false]])
    assert.equal(readShapes("sheets", "Order", { schema: 2, shapes: { a: {} } }), null)
    assert.equal(readShapes("blocks", "Order", { schema: 2, shapes: {} }), null)
    assert.equal(readShapes("blocks", "Order", { schema: 1, shapes: { a: {} } }), null)
})

test("the gallery lists the things with the pictures it asks for, and no other file", () => {
    const { shapes } = loadGallery({ root: path.join(repo(), "gallery"), pages: "pages", canvas: "../.starcistacks/canvas" })
    assert.deepEqual(shapes.map((thing) => [thing.id, thing.shots]), [["blocks/Order", ["waiting.1440.png"]]])
})

test("a shape is shot at its address with its sample; a skeleton is shot only when asked, with every read held", () => {
    const root = repo()
    const found = discoverShapes(root)
    assert.deepEqual(found.problems, ["shapes/overlays/Broken/shape.yaml: not a record of shapes", "shapes/overlays/Other/shape.yaml: needs schema: 2"])
    const jobs = shapeJobs(root, found.docs, [])
    assert.deepEqual(jobs.map((job) => [job.screen.id, job.state, job.widths.join()]), [["blocks/Order/waiting", "loaded", "1440,390"], ["blocks/Order/closed", "loaded", "390"]])
    assert.equal(jobs[0]?.screen.route, "/checkout/orders/[code]")
    const [skeleton, ...others] = shapeJobs(root, found.docs, [], true)
    assert.deepEqual([skeleton?.screen.id, skeleton?.state, skeleton?.entry, others.length], ["blocks/Order/waiting.loading", "loading", { params: { code: "DH1" } }, 0])
    assert.deepEqual(jobs[1]?.entry.patch, { Order: [["data.order.status", "expired"]] })
    assert.equal(path.basename(skeleton?.fileOf("390") ?? ""), shapeShot("waiting", "390", true))
    assert.deepEqual(shapeJobs(root, found.docs, ["blocks/Order/closed"]).length, 1)
    assert.deepEqual(shapeJobs(root, found.docs, ["blocks"]).length, 2)
})

test("the margin never leaves the page", () => {
    assert.deepEqual(withMargin({ x: 10, y: 100, width: 380, height: 50 }, 390, 844), { x: 0, y: 76, width: 390, height: 98 })
})

test("an overlay is its own box, and what it covers is not drawn", () => {
    assert.deepEqual(withMargin({ x: 928.4, y: 0, width: 511.6, height: 900 }, 1440, 900, 0), { x: 928, y: 0, width: 512, height: 900 })
    const style = overlayAlone("[role=dialog],[role=menu]")
    assert.match(style, /body \* \{ visibility: hidden/u)
    assert.match(style, /:is\(\[role=dialog\],\[role=menu\]\) \* \{ visibility: visible/u)
})

test("a record is read by its parts and shot with its samples, and its review is kept", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "starci-shapes-"))
    const write = (file: string, text: string): void => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), text)
    }
    write("gallery/shapes/blocks/Order/shape.yaml", `schema: 2
kind: block
title: Đơn hàng
area: checkout
source: fe/apps/web/src/components/blocks/Order
at: /orders/[code]
data: checkout/order
parts: { qr: { title: mã QR }, closed: { title: câu báo } }
shapes:
  waiting: { title: Chờ, has: [qr], loading: true }
  closed: { title: Đóng, has: [closed], at: /orders/DH2, data: null }
considered: [{ option: Thẻ, chosen: false, why: khó so }]
review: { builder: m1, reviewer: m2, rounds: [{ n: 1, at: x, shots: {}, findings: [{ shape: waiting, law: contexts/ui/structure/fold/part-place.yaml, says: mất nút, verdict: kept, why: đủ }] }] }
`)
    write("gallery/data/checkout/order.json", JSON.stringify({ params: { code: "DH1" }, mock: { $fixture: "order" } }))
    write("gallery/data/fixtures/order.json", JSON.stringify({ Order: 1 }))
    const { docs } = discoverShapes(root)
    const doc = docs[0]
    assert.ok(doc)
    assert.deepEqual(doc.shapes.map((shape) => [shape.id, shape.parts]), [["waiting", ["mã QR"]], ["closed", ["câu báo"]]])
    assert.deepEqual([doc.review?.rounds, doc.review?.isWaiting, doc.review?.findings[0]?.why, doc.considered[0]?.option], [1, false, "đủ", "Thẻ"])
    const jobs = shapeJobs(root, docs, [])
    assert.deepEqual(jobs.map((job) => [job.screen.route, job.entry.path, job.entry.params, job.entry.mock]), [["/orders/[code]", undefined, { code: "DH1" }, { Order: 1 }], ["/orders/DH2", "/orders/DH2", undefined, undefined]])
})

test("a review reads as hfs `reviewState` reads it: only the reviewer's pass on these pictures is reviewed", () => {
    const THINK = { saw: "a", job: "b", beauty: "c", better: "d" }
    const open = { shape: "main", says: "x", verdict: "open" }
    const status = (last: Record<string, unknown>, more: Record<string, unknown> = {}, before = 0): string => {
        const rounds = [...Array.from({ length: before }, () => ({ think: THINK, findings: [open], verdict: "fix" })), { shots: { "main.390": "s" }, ...last }]
        const doc = readShapes("blocks", "Order", { schema: 2, kind: "block", title: "t", source: "x", at: "/", parts: { qr: { title: "q" } }, shapes: { main: { title: "m", has: ["qr"], widths: [390] } }, review: { builder: "a", reviewer: "b", rounds, ...more } })
        assert.ok(doc)
        return shapeStatus(doc.review, { "main.390": "s" }, ["main.390"])
    }
    assert.equal(status({ think: { ...THINK, beauty: null }, findings: [], verdict: "pass" }), "waiting", "a line is missing")
    assert.equal(status({ think: THINK, findings: [], verdict: null }), "waiting", "the last word is missing")
    assert.equal(status({ think: THINK, findings: null, verdict: null }), "waiting")
    assert.equal(status({ think: THINK, findings: [open], verdict: "pass" }), "open")
    assert.equal(status({ think: THINK, findings: [{ ...open, verdict: "fixed" }], verdict: "fix" }), "waiting", "answered, and nobody looked again")
    assert.equal(status({ think: THINK, findings: [], verdict: "owner" }), "owner")
    assert.equal(status({ think: THINK, findings: [open], verdict: "fix" }, {}, 3), "owner", "open after round four")
    assert.equal(status({ think: THINK, findings: [], verdict: "pass" }, { earlier: ["2026-12-01 round 1, main: x (open)"] }, 1), "reviewed", "closed rounds hold nothing up")
    assert.equal(status({ think: THINK, findings: [], verdict: "pass", shots: {} }), "stale", "a picture no round judged")
    assert.equal(status({ findings: [] }), "stale", "a review from before the reviewer wrote what it saw")
})
