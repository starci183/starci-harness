// The public files of several apps in one site.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { projectOf } from "./project.ts"
import { copyPublic, publicFiles } from "./public.ts"

test("each app has its own public files: what differs or is not at the root lies in the app's folder", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "starci-public-"))
    const files = {
        "package.json": "{}",
        "fe/apps/admin/src/app/page.tsx": "",
        "fe/apps/admin/public/brand/logo.svg": "admin",
        "fe/apps/admin/public/brand/same.svg": "same",
        "fe/apps/site/src/app/page.tsx": "",
        "fe/apps/site/public/brand/logo.svg": "site",
        "fe/apps/site/public/brand/same.svg": "same",
        "fe/apps/site/public/brand/os.svg": "os",
        "fe/apps/site/public/brand/.hidden": "x",
        "fe/apps/site/public/data/list.json": "[]",
        "fe/apps/site/public/sw.js": "x",
        "fe/apps/bare/src/app/page.tsx": "",
    }
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), text)
    }
    const found = publicFiles(projectOf(path.join(root, "fe", "gallery")))
    assert.deepEqual(found.names, ["brand"])
    assert.deepEqual(found.moved.get("admin"), ["/brand/os.svg"], "a file the app does not have is missing in it, as in the app")
    assert.deepEqual(found.moved.get("site"), ["/brand/logo.svg", "/data/list.json"])
    assert.deepEqual(found.moved.get("bare"), ["/brand/logo.svg", "/brand/os.svg", "/brand/same.svg"])
    const out = path.join(root, "out")
    copyPublic(found, out)
    const written = (fs.readdirSync(out, { recursive: true }) as string[]).map((file) => file.replaceAll("\\", "/")).filter((file) => fs.statSync(path.join(out, file)).isFile()).sort()
    assert.deepEqual(written.map((file) => [file, fs.readFileSync(path.join(out, file), "utf8")]), [
        ["brand/logo.svg", "admin"],
        ["brand/os.svg", "os"],
        ["brand/same.svg", "same"],
        ["public/site/brand/logo.svg", "site"],
        ["public/site/data/list.json", "[]"],
    ])
    fs.rmSync(root, { recursive: true, force: true })
})
