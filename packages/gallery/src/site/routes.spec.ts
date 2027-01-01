// Which files answer an address.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { pagesRoot, routeOf } from "./routes.ts"

test("route groups are crossed, a parameter takes a segment, the locale layout is left out", () => {
    const app = fs.mkdtempSync(path.join(os.tmpdir(), "starci-routes-"))
    for (const file of ["layout.tsx", "page.tsx", "(pages)/page.tsx", "(pages)/shop/layout.tsx", "(pages)/shop/(list)/orders/page.tsx", "(pages)/shop/(list)/orders/[code]/page.tsx", "(pages)/shop/(list)/orders/new/page.tsx"]) {
        const full = path.join(app, "src", "app", "[locale]", file)
        fs.mkdirSync(path.dirname(full), { recursive: true })
        fs.writeFileSync(full, "")
    }
    const root = pagesRoot(app)
    const route = routeOf(root, "/shop/orders/D1?tab=a")
    assert.deepEqual([route?.page, route?.layouts, route?.params, route?.segments, route?.search], ["(pages)/shop/(list)/orders/[code]/page.tsx", ["(pages)/shop/layout.tsx"], { code: "D1" }, ["shop", "orders", "D1"], "?tab=a"])
    assert.equal(routeOf(root, "/shop/orders/new")?.page, "(pages)/shop/(list)/orders/new/page.tsx", "a written segment wins over a parameter")
    assert.equal(routeOf(root, "/")?.page, "page.tsx")
    assert.equal(routeOf(root, "/nowhere"), null)
    fs.rmSync(app, { recursive: true, force: true })
})

test("an address no page is written for goes to the catch-all, and its not-found stands in the layouts above it alone", () => {
    const app = fs.mkdtempSync(path.join(os.tmpdir(), "starci-routes-"))
    for (const file of ["not-found.tsx", "[...rest]/page.tsx", "(pages)/w/[id]/layout.tsx", "(pages)/w/[id]/not-found.tsx", "(pages)/w/[id]/runs/layout.tsx", "(pages)/w/[id]/runs/[run]/page.tsx", "(pages)/w/[id]/[...rest]/page.tsx", "(pages)/docs/[[...path]]/page.tsx"]) {
        const full = path.join(app, "src", "app", "[locale]", file)
        fs.mkdirSync(path.dirname(full), { recursive: true })
        fs.writeFileSync(full, "")
    }
    const root = pagesRoot(app)
    const inner = { page: "(pages)/w/[id]/not-found.tsx", layouts: ["(pages)/w/[id]/layout.tsx"] }
    const gone = routeOf(root, "/w/1/no/such")
    assert.deepEqual([gone?.page, gone?.params, gone?.segments, gone?.missing], ["(pages)/w/[id]/[...rest]/page.tsx", { id: "1", rest: ["no", "such"] }, ["w", "1", "no", "such"], inner])
    const run = routeOf(root, "/w/1/runs/7")
    assert.deepEqual([run?.page, run?.layouts.length, run?.missing], ["(pages)/w/[id]/runs/[run]/page.tsx", 2, inner], "a parameter wins over a catch-all, and the layout under the not-found goes with the page")
    const outer = routeOf(root, "/no-such-page")
    assert.deepEqual([outer?.page, outer?.missing], ["[...rest]/page.tsx", { page: "not-found.tsx", layouts: [] }])
    assert.deepEqual([routeOf(root, "/docs")?.params, routeOf(root, "/docs/a/b")?.params], [{}, { path: ["a", "b"] }])
    fs.rmSync(app, { recursive: true, force: true })
})
