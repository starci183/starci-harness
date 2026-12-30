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
