import assert from "node:assert/strict"
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import { FileJournal } from "../src/machine/file-journal.ts"
import { RealShop, until } from "./processes.ts"

const times = (list: readonly string[], line: string): number => list.filter((held) => held === line).length

/** How many points a verb passes when nobody kills it. */
const pointsOf = async (args: readonly string[]): Promise<number> => {
    const { err } = await new RealShop().run(args, { SAY_POINTS: "yes" })
    return Number(/points (\d+)/u.exec(err)?.[1] ?? "0")
}

describe("a program killed with kill -9 at every point it passes", () => {
    it("goes on where it stood, and does nothing twice that the machine can be asked about", async () => {
        const points = await pointsOf(["open"])
        assert.ok(points > 25, `only ${points.toString()} points`)
        for (let at = 1; at <= points; at += 1) {
            const shop = new RealShop()
            const cut = await shop.run(["open"], { KILL_AT: at.toString() })
            assert.equal(cut.killed, true, `point ${at.toString()}: ${JSON.stringify(cut)}`)

            // the same verb again and `resume` are the same thing between the first word of the journal and its last
            const end = await shop.run([at % 2 === 0 && at > 2 && at < points ? "resume" : "open"])

            const effects = shop.effects()
            assert.equal(end.code, 0, `point ${at.toString()}: ${end.out}${end.err}`)
            assert.equal(times(effects, "door"), 1, `point ${at.toString()}: ${effects.join(" ")}`)
            assert.equal(times(effects, "till"), 1, `point ${at.toString()}: ${effects.join(" ")}`)
            assert.ok(times(effects, "count") >= 1 && times(effects, "count") <= 2)
            assert.ok(times(effects, "sign") >= 1 && times(effects, "sign") <= 2)
            assert.deepEqual([...new Set(effects)], ["count", "door", "till", "sign"], "in their order")
        }
    })

    it("never does a step twice by itself that only a person can judge", async () => {
        const points = await pointsOf(["pour"])
        const waited = { times: 0 }
        for (let at = 1; at <= points; at += 1) {
            const shop = new RealShop()
            await shop.run(["pour"], { KILL_AT: at.toString() })
            // once its last word is written the run is over, and the verb given again is a new one: `resume` says so
            const end = await shop.run([at === points ? "resume" : "pour"])
            if (at === points) assert.match(end.out, /is over; there is nothing to go on with/u)
            else if (end.code === 3) {
                waited.times += 1
                assert.ok(times(shop.effects(), "pour") <= 1, `point ${at.toString()}`)
                assert.match(end.out, /shop resume --checked/u)
                assert.equal((await shop.run(["resume", "--checked"])).code, 0)
            } else {
                assert.equal(end.code, 0, `point ${at.toString()}: ${end.out}${end.err}`)
                assert.equal(times(shop.effects(), "pour"), 1, `point ${at.toString()}`)
            }
        }
        assert.ok(waited.times >= 3, `a person was asked ${waited.times.toString()} times`)
    })

    it("in the way back goes on with the way back, never forward again", async () => {
        const points = await pointsOf(["undo"])
        for (let at = 1; at <= points; at += 1) {
            const shop = new RealShop()
            await shop.run(["undo"], { KILL_AT: at.toString() })
            const end = await shop.run(["undo"])
            const effects = shop.effects()
            // when the last word was written before the kill, the run was over and the verb is a new one that finds everything done
            const over = end.code === 1
            assert.ok(end.code === 2 || (over && at >= points - 1), `point ${at.toString()}: ${end.out}${end.err}`)
            assert.deepEqual(effects, ["door", "shut", "lock"], `point ${at.toString()}`)
        }
    })

    it("in the way back is never called put back by a later version that has another name for its step", async () => {
        const points = await pointsOf(["undo"])
        const refused = { times: 0 }
        for (let at = 1; at <= points; at += 1) {
            const shop = new RealShop()
            await shop.run(["undo"], { KILL_AT: at.toString() })
            const before = shop.effects()
            const later = await shop.run(["resume"], { SHOP_VERSION: "2.0.0" })
            if (!later.out.includes("version 1.0.0")) continue
            refused.times += 1
            assert.equal(later.code, 5, `point ${at.toString()}: ${later.out}${later.err}`)
            assert.deepEqual(shop.effects(), before, `point ${at.toString()}`)
            assert.equal((await shop.run(["resume"])).code, 2, `point ${at.toString()}`)
            assert.deepEqual(shop.effects(), ["door", "shut", "lock"], `point ${at.toString()}`)
        }
        assert.ok(refused.times >= 10, `refused ${refused.times.toString()} times of ${points.toString()}`)
    })

    it("after the clock was set back is still the newest run", async () => {
        const points = await pointsOf(["pour"])
        for (let at = 1; at <= points; at += 1) {
            const shop = new RealShop()
            assert.equal((await shop.run(["alone"], { ALONE_MS: "0" })).code, 0)
            const back = { SHOP_SHIFT_MS: "-3600000" }
            await shop.run(["pour"], { ...back, KILL_AT: at.toString() })
            const poured = times(shop.effects(), "pour")
            const end = await shop.run([at === points ? "resume" : "pour"], back)
            assert.ok(times(shop.effects(), "pour") <= 1, `point ${at.toString()}: ${end.out}`)
            if (poured === 1 && at < points) assert.ok(end.code === 0 || end.code === 3, `point ${at.toString()}: ${end.out}`)
        }
    })

    it("leaves nothing in its private folder once another run has begun", async () => {
        const shop = new RealShop()
        await shop.run(["secret"], { DIE: "yes", SHOP_PASSPHRASE: "correct horse" })
        const plain = (): readonly string[] => readdirSync(shop.folder, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith("plain"))
        assert.equal(plain().length, 1)

        assert.equal((await shop.run(["alone"], { ALONE_MS: "0" })).code, 0)

        assert.deepEqual(plain(), [])
    })

    it("in the middle of a write leaves a journal that reads whole", async () => {
        const seen = new Set<string>()
        for (let round = 0; round < 25; round += 1) {
            const shop = new RealShop()
            const { child, end } = shop.begin([], {}, "writer.process.ts")
            await until(() => existsSync(join(shop.folder, "20260102-030405000-ab12", "run.json")), "the first write")
            await new Promise((resolve) => setTimeout(resolve, 20 + round * 7))
            child.kill("SIGKILL")
            await end
            const record = await new FileJournal(shop.folder).read("20260102-030405000-ab12")
            assert.ok(record)
            assert.equal("text" in record.values, record.verb === "b")
            seen.add(record.verb)
        }
        assert.deepEqual([...seen].sort(), ["a", "b"])
    })
})
