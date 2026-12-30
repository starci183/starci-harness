import { spawn } from "node:child_process"
import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { copiesIn, heldApp } from "../../shared/testing/held-app.js"
import { removeAside, swapStaged } from "./pull-stage.js"
import { installWithCopyAside } from "./safe-install.js"

void test("an in-place sync that meets a held file leaves nothing of the old install in the package", async (t) => {
    const { app } = await heldApp(t, (program, args) => spawn(program, args, { stdio: "ignore" }))
    await installWithCopyAside(app, () => {
        mkdirSync(join(app, "node_modules"))
        return Promise.resolve()
    }, () => undefined)
    assert.deepEqual(copiesIn(app), [])
})

void test("a staged swap that meets a held file leaves nothing of the old install in the package", async (t) => {
    const { base, app } = await heldApp(t, (program, args) => spawn(program, args, { stdio: "ignore" }))
    const staging = join(base, ".app.starci-next")
    mkdirSync(join(staging, "node_modules"), { recursive: true })
    const swapped = await swapStaged(staging, app, ["node_modules"], [])
    await removeAside(app, swapped.aside)
    assert.deepEqual(copiesIn(app), [])
})
