import assert from "node:assert/strict"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import { RealShop, until } from "./processes.ts"

const linux = process.platform === "linux"

const treeOf = (folder: string): readonly string[] =>
    readdirSync(folder, { recursive: true })
        .map((name) => join(folder, name.toString()))
        .filter((path) => statSync(path).isFile())

describe("two programs at once", () => {
    it("ten that start together: one runs, nine are refused, and never two are at work", async () => {
        const shop = new RealShop()

        const ends = await Promise.all(Array.from({ length: 10 }, () => shop.run(["alone"], { ALONE_MS: "4000" })))

        assert.deepEqual(ends.map(({ code }) => code).sort(), [0, 5, 5, 5, 5, 5, 5, 5, 5, 5], JSON.stringify(ends))
        assert.deepEqual(shop.effects(), ["alone"])
        assert.match(ends.find(({ code }) => code === 5)?.out ?? "", /Another run is at work on this machine \(process \d+\)/u)
    })

    it("ten that start together after the holder was killed: one takes over", async () => {
        for (let round = 0; round < 5; round += 1) {
            const shop = new RealShop()
            const { child, end } = shop.begin(["alone"], { ALONE_MS: "60000" })
            await until(() => existsSync(join(shop.folder, "alone")), "the first program")
            child.kill("SIGKILL")
            await end
            rmSync(join(shop.folder, "alone"))

            const ends = await Promise.all(Array.from({ length: 10 }, () => shop.run(["alone"], { ALONE_MS: "4000" })))

            assert.deepEqual(ends.map(({ code }) => code).sort(), [0, 5, 5, 5, 5, 5, 5, 5, 5, 5], JSON.stringify(ends))
        }
    })
})

describe("a program that outlives the run that started it", () => {
    it("is waited for before the run goes on", async () => {
        const shop = new RealShop()
        const { child, end } = shop.begin(["parent"])
        await until(() => shop.effects().includes("child begins"), "the child")
        child.kill("SIGKILL")
        await end

        const next = await shop.run(["resume"])

        assert.equal(next.code, 0, next.out + next.err)
        assert.deepEqual(shop.effects(), ["child begins", "child ends", "second look"])
        assert.match(next.out, /Waiting for a program of the run before \(process \d+\) to stop/u)
    })
})

describe("a secret", () => {
    it("is nowhere in what a run leaves behind, also when it is killed with it in hand", async () => {
        const shop = new RealShop()
        const secret = "correct horse battery"

        const cut = await shop.run(["secret"], { SHOP_PASSPHRASE: secret, DIE: "yes" })
        assert.equal(cut.killed, true)
        assert.ok(cut.out.includes("the program said [secret]"))
        // the private folder of the killed run still holds it, behind rights of its owner; the run that goes on empties it first
        const end = await shop.run(["resume"], { SHOP_PASSPHRASE: secret })

        assert.equal(end.code, 0, end.out + end.err)
        assert.ok(end.out.includes(`: ${secret}`), "it is shown once")
        for (const path of treeOf(shop.folder)) assert.ok(!readFileSync(path, "utf8").includes(secret), path)
    })
})

describe("a run that goes on by itself", () => {
    it("is followed to its end, and its exit code is the one of the reader", async () => {
        const shop = new RealShop()

        const start = await shop.run(["slow", "--detach"])
        assert.equal(start.code, 0, start.err)
        const id = /Run (\S+) goes on by itself/u.exec(start.out)?.[1] ?? ""
        const follow = await shop.run(["logs", "--run", id, "--follow"])

        assert.equal(follow.code, 0, follow.out + follow.err)
        assert.deepEqual(shop.effects(), ["slow", "slow ends", "after"])
        assert.match(follow.out, /\[2\/2\] AFTER\n {8}done\nDone\.\n$/u)
    })
})

describe("a signal", { skip: !linux }, () => {
    it("SIGTERM in a wait ends the run at once, and it goes on later", async () => {
        const shop = new RealShop()
        const { child, end } = shop.begin(["wait"])
        const said = { out: "" }
        child.stdout?.on("data", (chunk: Buffer) => (said.out += chunk.toString()))
        await until(() => said.out.includes("Try 2 of 2 in 60 s"), "the wait")
        const began = Date.now()
        child.kill("SIGTERM")

        assert.equal((await end).code, 130)
        assert.ok(Date.now() - began < 5_000)
        writeFileSync(join(shop.folder, "open"), "")
        assert.equal((await shop.run(["resume"])).code, 0)
        assert.deepEqual(shop.effects(), ["closed"])
    })

    it("SIGTERM in a step lets the step end and takes no further one", async () => {
        const shop = new RealShop()
        const { child, end } = shop.begin(["slow"])
        await until(() => existsSync(join(shop.folder, "slow-began")), "the step")
        child.kill("SIGTERM")

        assert.equal((await end).code, 130)
        assert.deepEqual(shop.effects(), ["slow", "slow ends"])
        assert.equal((await shop.run(["resume"])).code, 0)
        assert.deepEqual(shop.effects(), ["slow", "slow ends", "after"])
    })

    it("SIGTERM twice ends it at once, as a cut", async () => {
        const shop = new RealShop()
        const { child, end } = shop.begin(["slow"])
        await until(() => existsSync(join(shop.folder, "slow-began")), "the step")
        child.kill("SIGTERM")
        await new Promise((resolve) => setTimeout(resolve, 100))
        child.kill("SIGTERM")

        assert.equal((await end).code, 130)
        assert.deepEqual(shop.effects(), ["slow"])
        assert.equal((await shop.run(["resume"])).code, 0)
        assert.deepEqual(shop.effects(), ["slow", "slow", "slow ends", "after"])
    })

    it("SIGHUP, a terminal that is gone, stops nothing", async () => {
        const shop = new RealShop()
        const { child, end } = shop.begin(["slow"])
        await until(() => existsSync(join(shop.folder, "slow-began")), "the step")
        child.stdout?.destroy()
        child.kill("SIGHUP")

        assert.equal((await end).code, 0)
        assert.deepEqual(shop.effects(), ["slow", "slow ends", "after"])
    })
})

// a disk of a few hundred kilobytes, given by whoever runs the proofs: `docker run --tmpfs /small:size=512k -e STEPS_SMALL_DISK=/small`
const small = process.env.STEPS_SMALL_DISK

describe("a full disk", { skip: small === undefined }, () => {
    it("stops the run before its next step with the reason, and it goes on once there is room", async () => {
        const folder = join(small ?? "", "shop")
        mkdirSync(folder, { recursive: true })
        const shop = new RealShop(folder)
        const { child, end } = shop.begin(["slow"])
        await until(() => existsSync(join(folder, "slow-began")), "the step")
        const filler = join(small ?? "", "filler")
        let size = 1_048_576
        while (size >= 1) {
            try {
                writeFileSync(filler, Buffer.alloc(size), { flag: "a" })
            } catch {
                size = Math.floor(size / 2)
            }
        }
        const full = await end

        assert.equal(child.exitCode, 5, full.out + full.err)
        assert.match(full.out, /cannot be written to .*run\.json \(ENOSPC\)/u)
        assert.ok(!full.out.includes("AFTER"), "no step ran that the journal could not take")
        rmSync(filler)
        const next = await shop.run(["resume"])
        assert.equal(next.code, 0, next.out + next.err)
        assert.equal(shop.effects().at(-1), "after")
    })
})
