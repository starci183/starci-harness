import assert from "node:assert/strict"
import { once } from "node:events"
import { mkdtemp, open, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { startProcess } from "./index.ts"

test("a high file descriptor is inherited on fd 3 and remains owned by the parent", async () => {
    const dir = await mkdtemp(join(tmpdir(), "process-fd-"))
    const file = join(dir, "output")
    const handles = []
    try {
        const output = await open(file, "w")
        handles.push(output)
        while ((handles.at(-1)?.fd ?? 0) < 10) handles.push(await open(file, "a"))
        const high = handles.at(-1)
        assert.ok(high && high.fd >= 10)
        const child = startProcess(process.execPath, ["-e", "require('node:fs').writeSync(3, 'child')"], {
            stdio: ["ignore", "ignore", "ignore", high.fd],
        })
        assert.equal(typeof child.pid, "number")
        assert.deepEqual(await once(child, "close"), [0, null])
        await high.write("parent")
        assert.equal(await readFile(file, "utf8"), "childparent")
    } finally {
        for (const handle of handles) await handle.close()
        await rm(dir, { recursive: true, force: true })
    }
})

test("the native handle exposes stdout, exit status and only the requested child environment", async () => {
    const child = startProcess(process.execPath, ["-e", "process.stdout.write(process.env.ITEM + String(!!process.env.PATH)); process.exitCode = 7"], {
        stdio: ["ignore", "pipe", "ignore"],
        env: { ITEM: "ok" },
    })
    let text = ""
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => { text += chunk })
    assert.deepEqual(await once(child, "close"), [7, null])
    assert.equal(text, "okfalse")
})

test("invalid descriptors and a shell fail before spawn", () => {
    for (const fd of [-1, 2.5, NaN, 2 ** 31]) {
        assert.throws(() => startProcess(process.execPath, [], { stdio: ["ignore", fd, "ignore"] }), RangeError)
    }
    assert.throws(() => startProcess(process.execPath, [], { shell: true } as never), /shell/u)
})
