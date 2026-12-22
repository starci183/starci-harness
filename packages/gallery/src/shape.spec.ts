// The gallery by shape: what a record reads as, which pictures it asks for, and that a skeleton is shot with nothing answered.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { loadGallery } from "./load.ts"
import { readShapes, shapeShot } from "./shape.ts"
import { discoverShapes, overlayState, shapeJobs, withMargin } from "./shooter/shapes.ts"

const RECORD = `schema: 1
kind: block
title: Đơn hàng
source: fe/apps/web/src/components/blocks/Order
screen: checkout/order
shapes:
  - id: waiting
    title: Chờ chuyển khoản
    parts: [mã QR, nút Huỷ đơn]
    loading: true
  - id: closed
    title: Đã đóng
    parts: [câu báo, nút Chọn gói lại]
    covers: [hết hạn, đã huỷ]
    widths: [390]
    state:
      patch: { Order: [[data.order.status, expired]] }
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
    write("gallery/shapes/overlays/Broken/shape.yaml", "title: x\n")
    write("gallery/pages/checkout/order/screen.yaml", "schema: 1\nroute: /checkout/orders/[code]\n")
    write("gallery/screens/checkout/order.state.json", JSON.stringify({ params: { code: "DH1" }, waitFor: "h1", mock: { Order: { data: { order: { status: "paid" } } } } }))
    return root
}

test("a record keeps its shapes, their parts and the cases that share them", () => {
    const doc = readShapes("blocks", "Order", { kind: "block", shapes: [{ id: "a", parts: ["x", ""], widths: [390] }, { id: "a", parts: ["y"] }, { title: "no id" }] })
    assert.equal(doc?.kind, "block")
    assert.equal(doc.component, "Order")
    assert.deepEqual(doc.shapes.map((shape) => [shape.id, shape.parts, shape.widths, shape.loading]), [["a", ["x"], ["390"], false]])
    assert.equal(readShapes("sheets", "Order", { shapes: [{ id: "a" }] }), null)
    assert.equal(readShapes("blocks", "Order", { shapes: [] }), null)
})

test("the gallery lists the things with the pictures it asks for, and no other file", () => {
    const { shapes } = loadGallery({ root: path.join(repo(), "gallery"), pages: "pages", canvas: "../.starcistacks/canvas" })
    assert.deepEqual(shapes.map((thing) => [thing.id, thing.shots]), [["blocks/Order", ["waiting.1440.png"]]])
})

test("a shape is shot on its screen with its own state laid over it; a skeleton is shot only when asked, with every read held", () => {
    const root = repo()
    const found = discoverShapes(root)
    assert.deepEqual(found.problems, ["shapes/overlays/Broken/shape.yaml: not a record of shapes"])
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

test("a shape's mock replaces the screen's by operation, and the rest stays", () => {
    const merged = overlayState({ path: "/a", mock: { A: 1, B: 1 } }, { mock: { B: 2 } })
    assert.deepEqual(merged, { path: "/a", mock: { A: 1, B: 2 } })
})

test("the margin never leaves the page", () => {
    assert.deepEqual(withMargin({ x: 10, y: 100, width: 380, height: 50 }, 390, 844), { x: 0, y: 76, width: 390, height: 98 })
})
