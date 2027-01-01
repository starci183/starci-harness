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
    const inner = { page: "(pages)/w/[id]/not-found.tsx", layouts: ["(pages)/w/[id]/layout.tsx"], errors: [], isBare: false }
    const gone = routeOf(root, "/w/1/no/such")
    assert.deepEqual([gone?.page, gone?.params, gone?.segments, gone?.missing], ["(pages)/w/[id]/[...rest]/page.tsx", { id: "1", rest: ["no", "such"] }, ["w", "1", "no", "such"], inner])
    const run = routeOf(root, "/w/1/runs/7")
    assert.deepEqual([run?.page, run?.layouts.length, run?.missing], ["(pages)/w/[id]/runs/[run]/page.tsx", 2, inner], "a parameter wins over a catch-all, and the layout under the not-found goes with the page")
    const outer = routeOf(root, "/no-such-page")
    assert.deepEqual([outer?.page, outer?.missing], ["[...rest]/page.tsx", { page: "not-found.tsx", layouts: [], errors: [], isBare: false }])
    assert.deepEqual([routeOf(root, "/docs")?.params, routeOf(root, "/docs/a/b")?.params], [{}, { path: ["a", "b"] }])
    fs.rmSync(app, { recursive: true, force: true })
})

const app = (files: readonly string[]): { readonly root: string; readonly remove: () => void } => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "starci-routes-"))
    for (const file of files) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true })
        fs.writeFileSync(path.join(folder, file), file.endsWith("proxy.ts") ? 'export const config = { matcher: ["/((?!.*[.](?:svg|png)$).*)"] }' : "")
    }
    return { root: pagesRoot(folder), remove: () => { fs.rmSync(folder, { recursive: true, force: true }) } }
}

test("the error files over a page come the nearest first, and those above the locale apart", () => {
    const { root, remove } = app(["src/app/global-error.tsx", "src/app/[locale]/error.tsx", "src/app/[locale]/(pages)/w/[id]/error.tsx", "src/app/[locale]/(pages)/w/[id]/page.tsx", "src/app/[locale]/(pages)/w/not-found.tsx", "src/app/[locale]/(pages)/docs/error.tsx"])
    const route = routeOf(root, "/w/1")
    assert.deepEqual([route?.errors, route?.outer], [["(pages)/w/[id]/error.tsx", "error.tsx"], ["../global-error.tsx"]])
    assert.deepEqual(route?.missing?.errors, ["error.tsx"], "the not-found stands above the page's own error file")
    remove()
    const plain = app(["src/app/global-error.tsx", "src/app/error.tsx", "src/app/page.tsx"])
    assert.deepEqual([routeOf(plain.root, "/")?.errors, routeOf(plain.root, "/")?.outer], [["error.tsx"], ["global-error.tsx"]])
    plain.remove()
})

test("an address no route answers is the root not-found; a file the proxy leaves alone never reaches the catch-all of the locale", () => {
    const files = ["src/proxy.ts", "src/app/not-found.tsx", "src/app/[locale]/not-found.tsx", "src/app/[locale]/page.tsx"]
    const bare = { page: "../not-found.tsx", layouts: [], errors: [], isBare: true }
    const open = app(files)
    assert.deepEqual([routeOf(open.root, "/no/such")?.page, routeOf(open.root, "/no/such")?.missing], [null, bare], "Next draws the root's, not the locale's")
    open.remove()
    const caught = app([...files, "src/app/[locale]/[...rest]/page.tsx"])
    assert.deepEqual([routeOf(caught.root, "/no-such.svg")?.page, routeOf(caught.root, "/no-such.svg")?.missing, routeOf(caught.root, "/no-such.svg")?.pathname], [null, bare, "/no-such.svg"])
    assert.deepEqual([routeOf(caught.root, "/no-such.order")?.page, routeOf(caught.root, "/no-such.order")?.missing?.page], ["[...rest]/page.tsx", "not-found.tsx"])
    caught.remove()
    const plain = app(["src/app/not-found.tsx", "src/app/page.tsx", "src/app/error.tsx"])
    assert.deepEqual(routeOf(plain.root, "/no-such")?.missing, { page: "not-found.tsx", layouts: [], errors: ["error.tsx"], isBare: false })
    plain.remove()
})
