// The addresses a proxy leaves alone, by the matcher as it is written.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { leavesAlone, matchersOf } from "./proxy.ts"

test("the matcher is read past its type, its comments and its escapes", () => {
    assert.deepEqual(matchersOf('type Config = { matcher: string[] }\nexport const config: Config = {\n    matcher: [\n        // "not this"\n        "/((?!sw[.]js$|.*[.](?:svg|png)$).*)",\n        \'/a/:path*\',\n    ],\n}'), ["/((?!sw[.]js$|.*[.](?:svg|png)$).*)", "/a/:path*"])
    assert.deepEqual(matchersOf(String.raw`export const config = { matcher: "/((?!api|.*\\..*).*)" }`), [String.raw`/((?!api|.*\..*).*)`])
    assert.deepEqual(matchersOf("export const config = { matcher: [{ source: '/x' }] }"), [])
})

test("only an address that names a file passes by, and none when no matcher can be read", () => {
    const app = fs.mkdtempSync(path.join(os.tmpdir(), "starci-proxy-"))
    try {
        assert.equal(leavesAlone(app, "/a.svg"), false)
        fs.mkdirSync(path.join(app, "src"))
        fs.writeFileSync(path.join(app, "src", "proxy.ts"), 'export const config = { matcher: ["/((?!_next/static|.*[.](?:svg|png)$).*)", "/files/:name(\\\\w+[.]svg)"] }')
        assert.deepEqual(["/a.svg", "/deep/a.png", "/a.order", "/_next/static", "/files/a.svg"].map((one) => leavesAlone(app, one)), [true, true, false, false, false])
    } finally {
        fs.rmSync(app, { recursive: true, force: true })
    }
})
