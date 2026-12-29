import assert from "node:assert/strict"
import { test } from "node:test"
import { basename, dirname } from "node:path"
import { resolveExecutable, run, runSync } from "./index.ts"
import { commandPaths } from "./command-paths.ts"

test("Windows uses PATH and PATHEXT case-insensitively, quoted entries and an explicit directory", () => {
    const env = { Path: ';"C:\\Program Files\\bin";D:\\bin', PathExt: ".EXE;.CMD" }
    const find = (name: string) => [...commandPaths("win32", name, "C:\\app", env)]
    assert.deepEqual(find("dsh"), ["C:\\Program Files\\bin\\dsh.EXE", "C:\\Program Files\\bin\\dsh.CMD", "D:\\bin\\dsh.EXE", "D:\\bin\\dsh.CMD"])
    assert.deepEqual(find(".\\dsh.exe"), ["C:\\app\\dsh.exe"])
    assert.deepEqual(find("bad.txt"), [])
    assert.deepEqual([...commandPaths("win32", "./dsh", "C:\\app", {})].slice(0, 2), ["C:\\app\\dsh.COM", "C:\\app\\dsh.EXE"])
})

test("Linux and macOS require exact names and respect the child PATH", () => {
    for (const platform of ["linux", "darwin"] as const) {
        assert.deepEqual([...commandPaths(platform, "dsh", "/app", { PATH: ":/bin:tools", PATHEXT: ".CMD" })], ["/bin/dsh", "/app/tools/dsh"])
        assert.deepEqual([...commandPaths(platform, "./dsh", "/app", {})], ["/app/dsh"])
        assert.deepEqual([...commandPaths(platform, "node", "/app", { Path: "/bin" })], [])
    }
})

test("a missing executable and a command exiting one are different in both modes", async () => {
    const env = { PATH: dirname(process.execPath) }
    const file = resolveExecutable(basename(process.execPath), { env })
    assert.ok(file)
    assert.equal(resolveExecutable("starci-no-such-binary", { env }), undefined)
    assert.equal(resolveExecutable(basename(process.execPath), { env: {} }), undefined)
    assert.equal(resolveExecutable(process.execPath), process.execPath)
    assert.equal(resolveExecutable(process.cwd()), undefined)
    assert.equal(resolveExecutable(""), undefined)
    assert.equal((await run(file, ["-e", "process.exitCode = 1"])).exitCode, 1)
    assert.equal(runSync(file, ["-e", "process.exitCode = 1"]).exitCode, 1)
})
