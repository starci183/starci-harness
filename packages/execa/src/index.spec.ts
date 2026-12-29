import assert from "node:assert/strict"
import { once } from "node:events"
import { test } from "node:test"
import { run, runSync } from "./index.ts"

const node = process.execPath
const echo = ["-e", "process.stdout.write(JSON.stringify(process.argv.slice(1)))", "--"]
const args = ["two words", "\"quoted\"", "C:\\Program Files\\folder\\", "", "a&b", "$HOME", "x;y", "ă"]

test("literal arguments survive both modes and the shell stays off", async () => {
    const expected = JSON.stringify(args)
    assert.equal((await run(node, [...echo, ...args])).stdout, expected)
    assert.equal(runSync(node, [...echo, ...args]).stdout, expected)
    assert.throws(() => run(node, [], { shell: true } as never), /shell/u)
    assert.throws(() => runSync(node, [], { shell: true } as never), /shell/u)
})

test("a supplied environment replaces the parent and default runs inherit", async () => {
    const probe = ["-p", "process.env.STARCI_EXECA_PROBE ?? 'absent'"]
    process.env.STARCI_EXECA_PROBE = "inherited"
    try {
        assert.equal((await run(node, probe)).stdout, "inherited")
        assert.equal(runSync(node, probe, { env: {} }).stdout, "absent")
        assert.equal((await run(node, probe, { env: { STARCI_EXECA_PROBE: "isolated" } })).stdout, "isolated")
    } finally {
        delete process.env.STARCI_EXECA_PROBE
    }
})

test("a supplied environment leaves no inherited Windows search path or profile values in either mode", async () => {
    const probe = ["-e", `const names = "HOMEDRIVE HOMEPATH LOGONSERVER PATH SYSTEMDRIVE TEMP USERDOMAIN USERNAME USERPROFILE WINDIR".split(" ")
        const keys = Object.keys(process.env)
        const inherited = names.some(name => keys.some(key => key.toUpperCase() === name && !!process.env[key]))
        process.stdout.write(String(!inherited && process.env.ITEM === "ok"))`]
    for (const env of [{ ITEM: "ok" }, { ITEM: "ok", Path: "" }, { ITEM: "ok", PATH: undefined }]) {
        assert.equal((await run(node, probe, { env })).stdout, "true")
        assert.equal(runSync(node, probe, { env }).stdout, "true")
    }
})

test("explicit mixed-case environment entries survive without changing the caller's object", async () => {
    const env = Object.freeze({ Path: "explicit", UserName: "demo" })
    const probe = ["-p", "process.env.Path === 'explicit' && process.env.UserName === 'demo'"]
    assert.equal((await run(node, probe, { env })).stdout, "true")
    assert.equal(runSync(node, probe, { env }).stdout, "true")
})

test("a missing command, non-zero exit, timeout and cancellation remain distinct", async () => {
    assert.equal((await run("starci-execa-no-such-command", [])).failed, true)
    const bad = runSync(node, ["-e", "process.stderr.write('oops'); process.exitCode = 7"])
    assert.equal(bad.exitCode, 7)
    assert.equal(bad.stderr, "oops")
    const hang = ["-e", "setInterval(()=>{}, 500)"]
    assert.equal((await run(node, hang, { timeout: 150 })).timedOut, true)
    const control = new AbortController()
    const task = run(node, hang, { cancelSignal: control.signal })
    control.abort()
    assert.equal((await task).isCanceled, true)
})

test("binary pipes, streaming with no buffer and a fourth descriptor", async () => {
    const bytes = new Uint8Array([0, 254, 255, 10])
    const result = await run(node, ["-e", "process.stdin.pipe(process.stdout)"], { encoding: "buffer", input: bytes, stripFinalNewline: false })
    assert.deepEqual(Array.from(result.stdout), Array.from(bytes))
    const child = run(node, ["-e", "process.stdin.pipe(process.stdout)"], { buffer: false })
    const read = once(child.stdout, "data")
    child.stdin.end("line")
    assert.equal(String((await read)[0]), "line")
    assert.equal((await child).exitCode, 0)
    const extra = await run(node, ["-e", "require('fs').writeSync(3,'extra')"], { stdio: ["ignore", "ignore", "ignore", "pipe"] })
    assert.equal(extra.stdio[3], "extra")
})

test("a detached command can be released by its caller", async () => {
    const child = run(node, ["-e", "process.exitCode=0"], { detached: true, stdio: "ignore" })
    child.nodeChildProcess.unref()
    child.nodeChildProcess.ref()
    assert.equal((await child).exitCode, 0)
})
