import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Machine } from "../../test/doubles.ts"
import { Shop, ShopError, planOf } from "../../test/plans.ts"
import { createSteps } from "../create.ts"
import { STEPS_ERROR_CODES } from "../errors.ts"

const input = { name: "corner" }
const json = { events: true }
const lines = { events: false }

const world = () => {
    const machine = new Machine()
    return { machine, steps: createSteps(machine.settings(), machine.parts), shop: new Shop() }
}

describe("plan", () => {
    it("says of each step whether it is done, and runs none", async () => {
        const { machine, steps, shop } = world()
        shop.done.add("door")
        const needing = { ...shop.machine("light"), isDone: ({ need }: { need: (key: "count") => number }) => Promise.resolve(need("count") > 1) }
        const plan = planOf([shop.machine("door"), shop.machine("till"), needing, shop.every("look"), { ...shop.every("sign"), applies: () => false }], {
            waysBack: [{ after: "door", steps: [shop.journal("shut", null, "person")] }],
        })

        assert.equal(await steps.reports.plan(plan, input, json), 0)

        assert.deepEqual(shop.since(), ["ask door", "ask till"])
        assert.equal(machine.journal.records.size, 0)
        const [event] = machine.screen.events()
        assert.deepEqual(event?.type === "plan" && event.steps.map(({ id, state, way, cut }) => [id, state, way, cut]), [
            ["door", "done", "forward", "confirm"],
            ["till", "todo", "forward", "confirm"],
            ["light", "unknown", "forward", "confirm"],
            ["look", "todo", "forward", "repeatable"],
            ["sign", "skipped", "forward", "repeatable"],
            ["shut", "unknown", "back", "person"],
        ])
    })

    it("reads as lines for a person", async () => {
        const { machine, steps, shop } = world()

        await steps.reports.plan(planOf([shop.machine("till")]), input, lines)

        assert.deepEqual(machine.screen.lines, ["[to do] till: TILL", "        about till", "        Cut in the middle: the machine is asked first, and it runs again only if it is not done."])
    })
})

describe("list", () => {
    it("says so when there is no run", async () => {
        const { machine, steps } = world()

        assert.equal(await steps.reports.list(lines), 0)
        assert.deepEqual(machine.screen.lines, ["        There is no run yet."])
    })

    it("tells how each run and each of its steps ended, and what was cut", async () => {
        const { machine, steps, shop } = world()
        await steps.runs.start(planOf([shop.every("look")]), { ...json, detach: false, plans: [], input })
        machine.later()
        await steps.runs.start(planOf([shop.every("look")]), { ...json, detach: false, plans: [], input: { name: "market" } })
        const cut = machine.journal.last()
        machine.journal.records.set(cut.id, { ...cut, over: false, outcome: null, steps: cut.steps.map((step) => ({ ...step, state: "running" as const, tries: 2 })) })
        machine.screen.lines.length = 0

        assert.equal(await steps.reports.list(lines), 0)

        assert.deepEqual(machine.screen.lines, [
            `${cut.id}  open  Stopped in the middle. To go on: shop resume`,
            "        look: cut in the middle (2 tries)",
            "20260102-030405000-0001  open  Done.",
            "        look: done",
        ])
    })

    it("knows a run that is at work", async () => {
        const { machine, steps, shop } = world()
        const seen: string[] = []
        await steps.runs.start(
            planOf([
                shop.every("look", async () => {
                    machine.screen.lines.length = 0
                    await steps.reports.list(lines)
                    seen.push(...machine.screen.lines)
                }),
            ]),
            { ...json, detach: false, plans: [], input },
        )

        assert.deepEqual(seen, ["20260102-030405000-0001  open  Running.", "        look: running"])
    })
})

describe("logs", () => {
    it("prints what a run printed, without a value that is shown once", async () => {
        const { machine, steps, shop } = world()
        const plan = planOf([shop.machine("door"), shop.every("print", ({ reveal }) => reveal("password"))], { revealed: () => Promise.resolve("s3same") })
        await steps.runs.start(plan, { ...lines, detach: false, plans: [], input })
        const live = [...machine.screen.lines]
        machine.screen.lines.length = 0

        assert.equal(await steps.reports.logs([plan], null, false, lines), 0)

        assert.deepEqual(live, [
            "verb open (run 20260102-030405000-0001)",
            "[1/2] DOOR",
            "        done",
            "[2/2] PRINT",
            "        the password: s3same",
            "        done",
            "Done.",
        ])
        assert.deepEqual(
            machine.screen.lines,
            live.filter((line) => !line.includes("s3same")),
        )
    })

    it("follows a run to its end, reads the value from the machine, and answers its exit code", async () => {
        const { machine, steps, shop } = world()
        const plan = planOf(
            [
                shop.every("print", ({ reveal }) => reveal("password")),
                shop.every("sell", () => {
                    throw new ShopError()
                }),
            ],
            { revealed: () => Promise.resolve("s3same") },
        )
        await steps.runs.start(plan, { ...lines, detach: false, plans: [], input })
        const { id } = machine.journal.last()
        const all = machine.journal.logs.get(id) ?? []
        // the run is at work and has written its first two events; the rest comes while it is followed
        machine.journal.logs.set(id, all.slice(0, 2))
        machine.lock.word = { self: { pid: 1, mark: null }, run: id, children: [] }
        machine.inWait = () => {
            machine.journal.logs.set(id, all)
            machine.processes.running.delete(1)
        }
        machine.screen.lines.length = 0

        assert.equal(await steps.reports.logs([plan], id, true, lines), 1)

        assert.deepEqual(machine.screen.lines, [
            `verb open (run ${id})`,
            "[1/2] PRINT",
            "        the password: s3same",
            "        done",
            "[2/2] SELL",
            "        FAILED",
            "        What is wrong: The shop corner is closed.",
            "        What to do:    Open the shop.",
            "        Command:       open corner",
            "Stopped at the step that failed. The steps before it stay done.",
        ])
    })

    it("says of a run that was cut that it was, instead of waiting for ever", async () => {
        const { machine, steps, shop } = world()
        const plan = planOf([shop.every("look")])
        await steps.runs.start(plan, { ...lines, detach: false, plans: [], input })
        const { id } = machine.journal.last()
        machine.journal.logs.set(id, (machine.journal.logs.get(id) ?? []).slice(0, 2))
        machine.processes.running.delete(1)
        machine.waits.length = 0

        assert.equal(await steps.reports.logs([plan], null, true, lines), 5)

        assert.equal(machine.waits.length, 20)
        assert.equal(machine.screen.lines.at(-1), "        Note: This run was cut in the middle. To go on: shop resume")
    })

    it("refuses a run there is not", async () => {
        const { machine, steps } = world()

        assert.equal(await steps.reports.logs([], "../../etc", false, json), 5)
        const [event] = machine.screen.events()
        assert.deepEqual(event?.type === "refused" && [event.fault.code, event.fault.command], [STEPS_ERROR_CODES.RunUnknown, "shop runs"])
    })
})

describe("command", () => {
    it("answers what its work answers", async () => {
        const { steps, shop } = world()

        assert.equal(await steps.reports.command(json, () => steps.runs.start(planOf([shop.every("look")]), { ...json, detach: false, plans: [], input })), 0)
    })

    it("tells a coded error in words, and lets a fault of the program through", async () => {
        const { machine, steps } = world()

        assert.equal(await steps.reports.command(lines, () => Promise.reject(new ShopError())), 5)
        assert.deepEqual(machine.screen.lines, ["The shop corner is closed.", "        What to do:    Open the shop.", "        Command:       open corner"])
        await assert.rejects(
            steps.reports.command(lines, () => Promise.reject(new TypeError("no such shelf"))),
            TypeError,
        )
    })
})

describe("the lines of a run that has trouble", () => {
    it("say what is tried again and that the machine is put back", async () => {
        const { machine, steps, shop } = world()
        const plan = planOf(
            [
                shop.machine("door"),
                shop.every("look", ({ warn }) => {
                    warn("note.hello", { name: "you" })
                    throw Object.assign(new ShopError(), { failureClass: "transient" })
                }),
            ],
            { waysBack: [{ after: "door", steps: [shop.journal("shut")] }] },
        )

        assert.equal(await steps.runs.start(plan, { ...lines, detach: false, plans: [], input }), 2)

        assert.deepEqual(machine.screen.lines.slice(3), [
            "[2/2] LOOK",
            "        Note: Hello you",
            "        The shop corner is closed. Try 2 of 4 in 3 s.",
            "        Note: Hello you",
            "        The shop corner is closed. Try 3 of 4 in 15 s.",
            "        Note: Hello you",
            "        The shop corner is closed. Try 4 of 4 in 45 s.",
            "        Note: Hello you",
            "        FAILED",
            "        What is wrong: The shop corner is closed.",
            "        What to do:    Open the shop.",
            "        Command:       open corner",
            "Putting the machine back as it was:",
            "[1/1] SHUT",
            "        done",
            "It could not be done, and the machine is as it was before.",
        ])
    })
})
