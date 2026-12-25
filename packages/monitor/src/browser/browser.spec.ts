import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { pageFile, processFile } from "../errors/files.ts"
import { pageOf } from "./pages.ts"
import { parseVitals, vitalsBody } from "./vitals.contract.ts"

const PAGES = ["/", "/workflows/[id]", "/workflows/new", "/docs/[...path]", "/(shop)/cart", "/help/[[...topic]]"]

describe("pageOf", () => {
    it("answers the template and never the path", () => {
        const cases = { "/": "/", "/workflows/7": "/workflows/[id]", "/workflows/new": "/workflows/new", "/docs/a/b": "/docs/[...path]", "/docs": "other", "/cart/": "/(shop)/cart", "/help": "/help/[[...topic]]", "/help/a/b": "/help/[[...topic]]", "/u/lan@example.com": "other", "/workflows/7/x": "other" }
        for (const [path, page] of Object.entries(cases)) assert.equal(pageOf(path, PAGES), page, path)
    })
})

describe("the body of the vitals", () => {
    it("comes back as it was sent", () => {
        const vitals = [{ name: "lcp", web: "web", page: "/", value: 1.2 }, { name: "cls", web: "web", page: "/workflows/new", value: 0.05 }] as const
        assert.deepEqual(parseVitals(vitalsBody("web", vitals), { web: PAGES }), vitals)
    })

    it("holds whatever a stranger sends within the lists and the bounds", () => {
        const read = (body: unknown): unknown => parseVitals(JSON.stringify(body), { web: PAGES })
        assert.deepEqual(read({ web: "x", vitals: [["lcp", "/", 1]] }), [{ name: "lcp", web: "other", page: "other", value: 1 }])
        assert.deepEqual(read({ web: "web", vitals: [["inp", "/u/lan@example.com", 1e9]] }), [{ name: "inp", web: "web", page: "other", value: 60 }])
        assert.deepEqual(read({ web: "__proto__", vitals: [["cls", "/", 1]] }), [{ name: "cls", web: "other", page: "other", value: 1 }])
        for (const body of [null, 1, [], {}, { vitals: 1 }, { web: "web", vitals: [1, null, [], ["ttfb", "/", 1], ["lcp", "/", -1], ["lcp", "/", "1"], ["lcp", "/", null]] }]) assert.deepEqual(read(body), [])
        assert.equal((read({ web: "web", vitals: Array.from({ length: 500 }, () => ["lcp", "/", 1]) }) as unknown[]).length, 6)
        for (const text of ["", "{", "\u0000"]) assert.deepEqual(parseVitals(text, { web: PAGES }), [])
    })
})

describe("the names of files", () => {
    it("say nothing of the machine", () => {
        const file = processFile("C:\\Users\\Lan\\app")
        assert.deepEqual(file("C:\\Users\\Lan\\app\\be\\dist\\main.js"), { filename: "app:///be/dist/main.js", inApp: true })
        assert.deepEqual(file("/home/lan/x/node_modules/pg/lib/client.js"), { filename: "node_modules/pg/lib/client.js", inApp: false })
        assert.deepEqual(file("node:internal/x"), { filename: "node:internal/x", inApp: false })
        assert.deepEqual(file("/home/lan/other.js"), { filename: "app:///other.js", inApp: true })
    })

    it("say nothing of the visitor", () => {
        assert.deepEqual(pageFile("https://a.example/_next/static/chunks/1.js?dpl=2"), { filename: "app:///_next/static/chunks/1.js", inApp: true })
        assert.deepEqual(pageFile("https://a.example/u/lan@example.com?token=1"), { filename: "app:///page", inApp: true })
        assert.deepEqual(pageFile("chrome-extension://abc/x.js"), { filename: "chrome-extension://extension", inApp: false })
        assert.deepEqual(pageFile("https://cdn.example/lib.min.js"), { filename: "https://cdn.example/lib.min.js", inApp: false })
    })
})
