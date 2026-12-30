import { spawn } from "node:child_process"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { copiesIn, heldApp } from "../../shared/testing/held-app.js"
import { setAside } from "./detach.js"
import { sweepTrash, TRASH_FOLDER, trashPlace } from "../../shared/packages/install-trash.js"

void test("an npm install that meets a held file leaves nothing of the old install in the package", async (t) => {
    const { app } = await heldApp(t, (program, args) => spawn(program, args, { stdio: "ignore" }))
    const old = setAside(app, ["node_modules"])
    mkdirSync(join(app, "node_modules"))
    try {
        old.discard()
    } catch {
        // a held copy may be reported; what matters is where it stands
    }
    assert.deepEqual(copiesIn(app), [])
    assert.ok(existsSync(join(app, "node_modules")), "the new install stays")
    assert.equal((await sweepTrash(app, () => true)).removed.length, 0, "nothing of a running process is touched")
})

void test("the sweep deletes only the trash entries of processes that are gone, never a running install's or a stranger's", async (t) => {
    const base = mkdtempSync(join(tmpdir(), "starci-sweep-"))
    t.after(() => {
        rmSync(base, { recursive: true, force: true })
    })
    const app = join(base, "app")
    mkdirSync(join(app, "tools", "x", "node_modules"), { recursive: true })
    writeFileSync(join(app, "package.json"), "{}")
    writeFileSync(join(app, "tools", "x", "package.json"), "{}")
    const mine = trashPlace(join(app, "tools", "x"), join(app, "tools", "x", "node_modules")) ?? ""
    assert.equal(dirname(mine), join(base, TRASH_FOLDER), "outside every package folder that holds the checkout")
    const gone = join(base, TRASH_FOLDER, "starci-999999-1-1")
    for (const entry of [mine, gone, join(base, TRASH_FOLDER, "somebody-else")]) mkdirSync(entry, { recursive: true })
    const swept = await sweepTrash(app, (pid) => pid === process.pid)
    assert.deepEqual(swept, { removed: [gone], held: [] })
    assert.ok(existsSync(mine), "the copy a running install may still move back stays")
    assert.ok(existsSync(join(base, TRASH_FOLDER, "somebody-else")))
})

void test("the sweep takes an old copy left inside a package out of it, and deletes it once its process is gone", async (t) => {
    const base = mkdtempSync(join(tmpdir(), "starci-left-"))
    t.after(() => {
        rmSync(base, { recursive: true, force: true })
    })
    const app = join(base, "app")
    mkdirSync(join(app, "node_modules.starci-trash-1"), { recursive: true })
    writeFileSync(join(app, "package.json"), "{}")
    await sweepTrash(app, () => true)
    assert.deepEqual(copiesIn(app), [])
    assert.equal(readdirSync(join(base, TRASH_FOLDER)).length, 1)
    await sweepTrash(app, () => false)
    assert.deepEqual(readdirSync(join(base, TRASH_FOLDER)), [])
})
