import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, it } from "node:test"
import { SystemProcesses } from "./processes.ts"
import { SocketLock } from "./socket-lock.ts"

const folderOf = (): string => mkdtempSync(join(tmpdir(), "steps-"))
const nameOf = (): string => `steps-spec-${process.pid.toString()}-${Math.random().toString(36).slice(2)}`

describe("SocketLock", () => {
    it("is held by one at a time and free again afterwards", async () => {
        const name = nameOf()
        const [one, two] = [new SocketLock(folderOf(), name), new SocketLock(folderOf(), name)]
        const release = await one.take()
        assert.ok(release)
        assert.equal(await two.take(), null)

        await release()

        const again = await two.take()
        assert.ok(again)
        await again()
    })

    it("keeps the word about its last holder", () => {
        const folder = folderOf()
        const lock = new SocketLock(folder, nameOf())
        assert.equal(lock.holder(), null)
        const word = { self: { pid: 1, mark: "a:1" }, run: "x", children: [{ pid: 2, mark: null }] }

        lock.describe(word)

        assert.deepEqual(new SocketLock(folder, "other").holder(), word)
        writeFileSync(join(folder, "holder.json"), "{")
        assert.equal(lock.holder(), null)
    })
})

describe("SystemProcesses", () => {
    const processes = new SystemProcesses([process.execPath])

    it("knows this program, one that has ended, and another with the same pid", async () => {
        assert.equal(processes.self().pid, process.pid)
        assert.equal(processes.alive(processes.self()), true)
        const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" })
        const named = processes.mark(child.pid ?? 0)
        assert.equal(processes.alive(named), true)
        if (process.platform === "linux") assert.equal(processes.alive({ ...named, mark: "another boot:1" }), false)

        const ended = new Promise((resolve) => child.once("exit", resolve))
        child.kill("SIGKILL")
        await ended

        assert.equal(processes.alive(named), false)
    })

    it("takes a program that was gone before it could be named for gone, whoever has its pid now", { skip: process.platform !== "linux" }, () => {
        assert.equal(processes.alive({ pid: process.pid, mark: null }), false)
    })

    it("starts this program again with what it is told", async () => {
        const path = join(folderOf(), "said")
        const again = new SystemProcesses([process.execPath, "-e", `require("node:fs").writeFileSync(${JSON.stringify(path)}, process.argv.slice(1).join(" "))`])

        await again.startDetached(["resume", "now"])

        const deadline = Date.now() + 10_000
        const read = (): string => {
            try {
                return readFileSync(path, "utf8")
            } catch {
                return ""
            }
        }
        while (read() === "" && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
        assert.equal(read(), "resume now")
    })

    it("says so when it cannot be started", async () => {
        await assert.rejects(new SystemProcesses([join(folderOf(), "no-such-program")]).startDetached([]))
    })

    it("calls back once and takes its listeners away", () => {
        const before = process.listenerCount("SIGTERM")
        const calls: string[] = []
        const unlisten = processes.onStop(() => calls.push("stop"))
        assert.equal(process.listenerCount("SIGHUP") > 0, true)

        process.emit("SIGTERM")
        unlisten()

        assert.deepEqual(calls, ["stop"])
        assert.equal(process.listenerCount("SIGTERM"), before)
    })
})
