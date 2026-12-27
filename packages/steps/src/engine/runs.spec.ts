import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Machine } from "../../test/doubles.ts"
import { Shop, ShopError, planOf } from "../../test/plans.ts"
import type { ShopInput, ShopValues } from "../../test/plans.ts"
import { createSteps } from "../create.ts"
import { STEPS_ERROR_CODES, StepsError, asTransient } from "../errors.ts"
import type { RunRecord } from "../journal.ts"
import type { RunPlan, Step, StepContext } from "../steps.ts"

const input: ShopInput = { name: "corner" }
const quiet = { events: true, detach: false, plans: [] }
const onward = { ...quiet, run: null, from: null, checked: false }

const world = (settings = {}) => {
    const machine = new Machine()
    const steps = createSteps(machine.settings(settings), machine.parts)
    const start = (plan: RunPlan<ShopInput, ShopValues>, asked: ShopInput = input): Promise<number> => steps.runs.start(plan, { ...quiet, input: asked })
    return { machine, steps, start, shop: new Shop(), journal: machine.journal }
}

/** Fails this many times, then works. */
const failing = (times: number, make: () => Error) => {
    const left = { times }
    return (): void => {
        if (left.times-- > 0) throw make()
    }
}

const always = (make: () => Error) => failing(Number.POSITIVE_INFINITY, make)

/** The journal as a kill in the middle of a step leaves it: the step is `running` and the run has no end. */
const cutAt = (journal: { records: Map<string, RunRecord>; last(): RunRecord }, id: string): void => {
    const record = journal.last()
    const at = record.steps.findIndex((step) => step.id === id)
    const steps = record.steps.slice(0, at + 1).map((step) => (step.id === id ? { ...step, state: "running" as const, begun: true, endedAt: null, fault: null } : step))
    journal.records.set(record.id, { ...record, steps, endedAt: null, outcome: null, over: false })
}

/** What the last command was refused for. */
const refusedFor = (machine: Machine): string => {
    const last = machine.screen.events().at(-1)
    return last?.type === "refused" ? `${last.fault.code}: ${last.fault.wrong.en}` : "not refused"
}

describe("a run", () => {
    it("takes the steps in order and is over", async () => {
        const { start, shop, journal, machine } = world()

        assert.equal(await start(planOf([shop.every("look"), shop.machine("door"), shop.journal("sign")])), 0)

        assert.deepEqual(shop.since(), ["run look", "ask door", "run door", "ask door", "run sign"])
        assert.deepEqual(journal.said(), ["look running", "look done", "door running", "door done", "sign running", "sign done"])
        const record = journal.last()
        assert.equal(record.id, "20260102-030405000-0001")
        assert.equal(record.over, true)
        assert.equal(record.outcome, "ok")
        assert.deepEqual(
            record.steps.map(({ id, state, tries, begun }) => [id, state, tries, begun]),
            [
                ["look", "done", 1, true],
                ["door", "done", 1, true],
                ["sign", "done", 1, true],
            ],
        )
        assert.deepEqual(machine.journal.folders, [`fresh ${record.id}`, `gone ${record.id}`])
        assert.equal(machine.lock.taken, false)
        const last = machine.screen.events().at(-1)
        assert.deepEqual({ ...last, at: "" }, { v: 1, at: "", run: record.id, type: "run", state: "ended", verb: "open", outcome: "ok", exit: 0, step: null, values: {} })
    })

    it("lists every step first, with both languages and the ways back", async () => {
        const { start, shop, machine } = world()

        await start(planOf([shop.machine("door")], { waysBack: [{ after: "door", steps: [shop.journal("close-again", null, "person")] }] }))

        const [first] = machine.screen.events()
        assert.equal(first?.type === "run" && first.state, "started")
        assert.deepEqual(first?.type === "run" && first.state !== "ended" && first.steps, [
            { id: "door", title: { vi: "DOOR", en: "DOOR" }, cut: "confirm", way: "forward" },
            { id: "close-again", title: { vi: "CLOSE-AGAIN", en: "CLOSE-AGAIN" }, cut: "person", way: "back" },
        ])
    })

    it("does not do again what the machine says is done", async () => {
        const { start, shop, journal } = world()
        shop.done.add("door")

        assert.equal(await start(planOf([shop.machine("door")])), 0)

        assert.deepEqual(shop.since(), ["ask door"])
        assert.deepEqual(journal.said(), ["door running", "door already"])
        assert.equal(journal.last().steps[0]?.begun, false)
    })

    it("leaves a step out that does not apply", async () => {
        const { start, shop, journal } = world()

        assert.equal(await start(planOf([{ ...shop.every("sign"), applies: ({ name }) => name !== "corner" }, shop.every("look")])), 0)

        assert.deepEqual(shop.since(), ["run look"])
        assert.deepEqual(journal.said(), ["sign skipped", "look running", "look done"])
    })

    it("refuses a plan that is none before anything happens", async () => {
        const { start, shop, machine } = world()

        await assert.rejects(start(planOf([shop.every("look"), shop.every("look")])), { code: STEPS_ERROR_CODES.PlanInvalid })
        assert.equal(machine.lock.taken, false)
        assert.equal(machine.journal.records.size, 0)
    })
})

describe("the ladder of a step", () => {
    it("tries a failure that is for a moment again, and says when", async () => {
        const { start, shop, machine, journal } = world()
        const plan = planOf([shop.machine("door", failing(2, () => asTransient(new ShopError())))])

        assert.equal(await start(plan), 0)

        assert.deepEqual(machine.waits, [3_000, 15_000])
        assert.deepEqual(shop.since(), ["ask door", "run door", "ask door", "run door", "ask door", "run door", "ask door"])
        assert.deepEqual(journal.said(), ["door running", "door retrying", "door running", "door retrying", "door running", "door done"])
        assert.equal(journal.last().steps[0]?.tries, 3)
        const again = machine.screen.events().find((event) => event.type === "step" && event.state === "retrying")
        assert.deepEqual(again, {
            v: 1,
            at: "2026-01-02T03:04:05.000Z",
            run: "20260102-030405000-0001",
            type: "step",
            step: "door",
            state: "retrying",
            try: 1,
            of: 4,
            cut: "confirm",
            fault: {
                code: "SHOP_CLOSED",
                wrong: { vi: "The shop corner is closed.", en: "The shop corner is closed." },
                todo: { vi: "Open the shop.", en: "Open the shop." },
                command: "open corner",
            },
            nextAt: "2026-01-02T03:04:08.000Z",
        })
    })

    it("asks the machine before a second try, and does not do twice what took after all", async () => {
        const { start, shop } = world()
        const door = shop.machine("door", () => {
            shop.done.add("door")
            throw asTransient(new ShopError())
        })

        assert.equal(await start(planOf([door])), 0)

        assert.deepEqual(shop.since(), ["ask door", "run door", "ask door"])
    })

    it("ends at the step when it is used up, and the same verb goes on from there", async () => {
        const { start, shop, journal, machine } = world()
        const closed = failing(4, () => asTransient(new ShopError()))
        const plan = planOf([shop.machine("door"), shop.journal("sign"), shop.journal("light", closed), shop.journal("sell")])

        assert.equal(await start(plan), 1)
        assert.deepEqual(machine.waits, [3_000, 15_000, 45_000])
        assert.equal(journal.last().outcome, "failed")
        assert.equal(journal.last().over, false)
        assert.equal(journal.last().steps.at(-1)?.fault, "SHOP_CLOSED")
        shop.since()

        assert.equal(await start(plan), 0)
        assert.deepEqual(shop.since(), ["ask door", "run light", "run sell"])
        assert.equal(journal.records.size, 1)
    })

    it("does not try a failure again that is not for a moment", async () => {
        const { start, shop, machine } = world()

        assert.equal(await start(planOf([shop.machine("door", always(() => new ShopError()))])), 1)

        assert.deepEqual(machine.waits, [])
    })

    it("does not take a step for done that ran while the machine says it is not", async () => {
        const { start, shop, journal, machine } = world()
        const door = { ...shop.machine("door"), isDone: () => Promise.resolve(false) }

        assert.equal(await start(planOf([door])), 1)

        assert.equal(journal.last().steps[0]?.fault, STEPS_ERROR_CODES.StepNotTaken)
        assert.equal(machine.waits.length, 3)
    })

    it("runs nothing when the machine cannot be asked", async () => {
        const { start, shop, journal } = world()
        const door = { ...shop.machine("door"), isDone: () => Promise.reject(new ShopError()) }

        assert.equal(await start(planOf([door], { waysBack: [{ after: "door", steps: [shop.journal("close-again")] }] })), 1)

        assert.deepEqual(shop.since(), [])
        assert.equal(journal.last().steps[0]?.begun, false)
    })

    it("says of an error without a code that it is the program's own, and keeps where it came from in the log", async () => {
        const { start, shop, machine } = world()

        assert.equal(await start(planOf([shop.every("look", always(() => new Error("no such shelf")))])), 1)

        const said = machine.screen.events()
        const fault = said.find((event) => event.type === "step" && event.state === "failed")
        assert.deepEqual(fault?.type === "step" && [fault.fault?.code, fault.fault?.wrong.en, fault.fault?.command], [
            STEPS_ERROR_CODES.Unexpected,
            "The program has a fault of its own: no such shelf",
            "shop resume",
        ])
        assert.ok(said.some((event) => event.type === "line" && event.text.en.includes("runs.spec")))
    })
})

describe("a way back", () => {
    it("is taken when a step after its start fails for good", async () => {
        const { start, shop, journal, machine } = world()
        const plan = planOf([shop.journal("count"), shop.machine("door"), shop.every("look", always(() => new ShopError()))], {
            waysBack: [{ after: "door", steps: [shop.machine("shut", () => void shop.done.delete("door")), shop.every("look-again")] }],
        })

        assert.equal(await start(plan), 2)

        assert.deepEqual(shop.since(), ["run count", "ask door", "run door", "ask door", "run look", "ask shut", "run shut", "ask shut", "run look-again"])
        assert.equal(journal.last().outcome, "rolled-back")
        assert.equal(journal.last().over, true)
        assert.ok(machine.screen.events().some((event) => event.type === "back" && event.failed === "look"))

        machine.later()
        shop.done.clear()
        assert.equal(await start(plan), 2)
        assert.equal(journal.records.size, 2, "a run that was put back is over, so the same verb is a new one")
    })

    it("is not taken before its start, nor when it does not apply", async () => {
        const { start, shop } = world()
        const back = [shop.journal("shut")]
        const closed = always(() => new ShopError())

        assert.equal(await start(planOf([shop.every("look", closed), shop.machine("door")], { waysBack: [{ after: "door", steps: back }] })), 1)
        assert.equal(await start(planOf([shop.machine("door"), shop.every("look", closed)], { verb: "first", waysBack: [{ after: "door", applies: () => false, steps: back }] })), 1)
        assert.ok(!shop.since().includes("run shut"))
    })

    it("is the last one that has begun", async () => {
        const { start, shop } = world()
        const plan = planOf([shop.machine("door"), shop.machine("till"), shop.every("look", always(() => new ShopError()))], {
            waysBack: [
                { after: "till", steps: [shop.journal("shut-both")] },
                { after: "door", steps: [shop.journal("shut-door")] },
            ],
        })

        assert.equal(await start(plan), 2)
        assert.equal(shop.since().at(-1), "run shut-both")
    })

    it("that fails holds the machine until resume has ended it", async () => {
        const { start, steps, shop, journal, machine } = world()
        const plan = planOf([shop.machine("door"), shop.every("look", always(() => new ShopError()))], {
            waysBack: [{ after: "door", steps: [shop.journal("shut", failing(1, () => new ShopError())), shop.journal("lock-up")] }],
        })
        const other = planOf([shop.every("sweep")], { verb: "sweep" })

        assert.equal(await start(plan), 4)
        assert.equal(journal.last().outcome, "rollback-failed")
        shop.since()
        assert.equal(await start(other), 5)
        assert.equal(machine.screen.events().at(-1)?.type, "refused")
        assert.deepEqual(shop.since(), [])

        assert.equal(await steps.runs.resume([other, plan], onward), 2)
        assert.deepEqual(shop.since(), ["run shut", "run lock-up"])
        machine.later()
        assert.equal(await start(other), 0)
    })
})

describe("a way back that finds out it must not be taken", () => {
    const applies = (_input: object, { note }: { note?: string }): boolean => note === undefined
    /** Somebody has come into the shop since: the way asks, keeps that and gives up. */
    const plans = (shop: Shop, visited: () => boolean, broken: () => void, error: () => Error = () => new ShopError()) => {
        const ask = shop.every("ask-visitors", async ({ keep }) => {
            if (!visited()) return
            await keep({ note: "somebody came" })
            throw error()
        })
        return planOf([shop.machine("door"), shop.journal("look", broken)], {
            waysBack: [{ after: "door", applies, leavableUntil: "ask-visitors", steps: [shop.every("count-visitors"), ask, shop.journal("shut"), shop.journal("dark")] }],
        })
    }
    const other = (shop: Shop) => planOf([shop.every("sweep")], { verb: "sweep" })
    const assertLeft = (record: RunRecord): void => {
        assert.deepEqual([record.outcome, record.way, record.held, record.over], ["failed", null, false, false])
        assert.deepEqual(record.steps.map(({ id }) => id), ["door", "look"], "what the way did is forgotten")
    }

    it("leaves the run at the step that had failed, and the machine to everybody", async () => {
        const { start, steps, shop, journal, machine } = world()
        const plan = plans(shop, () => true, failing(1, () => new ShopError()))

        assert.equal(await start(plan), 1)
        assertLeft(journal.last())
        const last = machine.screen.events().at(-1)
        assert.equal(last?.type === "run" && last.state === "ended" && last.step, "look")
        assert.ok(!shop.since().includes("run shut"))

        assert.equal(await steps.runs.resume([plan], onward), 0)
        assert.deepEqual(shop.since(), ["ask door", "run look"])
        machine.later()
        assert.equal(await start(other(shop)), 0)
    })

    it("lets another verb in at once", async () => {
        const { start, shop, machine } = world()

        assert.equal(await start(plans(shop, () => true, always(() => new ShopError()))), 1)
        machine.later()
        assert.equal(await start(other(shop)), 0)
    })

    it("runs the step that said no once more after a cut, and no other step of the way, whatever the step finds then", async () => {
        const { start, steps, shop, journal } = world()
        const seen = { visited: false }
        const plan = plans(shop, () => seen.visited, failing(1, () => new ShopError()))
        assert.equal(await start(plan), 2)
        cutAt(journal, "ask-visitors")
        const cut = journal.last()
        journal.records.set(cut.id, { ...cut, values: { ...cut.values, note: "somebody came" } })
        shop.since()

        assert.equal(await steps.runs.resume([plan], onward), 1)
        assert.deepEqual(shop.since(), ["run ask-visitors"])
        assertLeft(journal.last())
    })

    it("begins no other step of the way when the second try of the same step passes", async () => {
        const { start, shop, journal } = world()
        const first = failing(1, () => new ShopError())
        const visited = (): boolean => {
            try {
                first()
                return false
            } catch {
                return true
            }
        }

        assert.equal(await start(plans(shop, visited, always(() => new ShopError()), () => asTransient(new ShopError()))), 1)
        assert.ok(!shop.since().includes("run shut"))
        assertLeft(journal.last())
    })

    it("leaves a way whose last step says no without failing", async () => {
        const { start, shop, journal } = world()
        const plan = planOf([shop.machine("door"), shop.journal("look", always(() => new ShopError()))], {
            waysBack: [{ after: "door", applies, leavableUntil: "ask", steps: [shop.every("ask", ({ keep }) => keep({ note: "no" }))] }],
        })

        assert.equal(await start(plan), 1)
        assertLeft(journal.last())
    })

    it("keeps the machine once a later step has begun, also after steps are taken again", async () => {
        const { start, steps, shop, journal } = world()
        const seen = { visited: false }
        const plan = planOf([shop.machine("door"), shop.journal("look", always(() => new ShopError()))], {
            waysBack: [
                {
                    after: "door",
                    applies,
                    leavableUntil: "ask",
                    steps: [
                        shop.every("ask", async ({ keep }) => {
                            if (seen.visited) await keep({ note: "too late" })
                        }),
                        shop.journal("shut"),
                        shop.every("dark", always(() => new ShopError())),
                    ],
                },
            ],
        })
        assert.equal(await start(plan), 4)
        seen.visited = true

        assert.equal(await steps.runs.resume([plan], { ...onward, from: "ask" }), 4)
        assert.deepEqual([journal.last().outcome, journal.last().held], ["rollback-failed", true])
    })

    it("never leaves a way that does not say until when it can be left", async () => {
        const { start, shop, journal } = world()
        const plan = planOf([shop.machine("door"), shop.journal("look", always(() => new ShopError()))], {
            waysBack: [{ after: "door", applies, steps: [shop.journal("undo", ({ keep }) => keep({ note: "undone" })), shop.every("ready", always(() => new ShopError()))] }],
        })

        assert.equal(await start(plan), 4)
        assert.deepEqual([journal.last().outcome, journal.last().held], ["rollback-failed", true])
    })

    it("keeps the run on the way when a step only a person may repeat has begun there", async () => {
        const { start, shop, journal } = world()
        const plan = planOf([shop.machine("door"), shop.every("look", always(() => new ShopError()))], {
            waysBack: [{ after: "door", applies, leavableUntil: "shut", steps: [shop.journal("pour", ({ keep }) => keep({ note: "poured" }), "person"), shop.every("shut", always(() => new ShopError()))] }],
        })

        assert.equal(await start(plan), 4)
        assert.deepEqual([journal.last().outcome, journal.last().held], ["rollback-failed", true])
    })
})

describe("a run that was cut in the middle of a step", () => {
    it("runs a repeatable step again", async () => {
        const { start, steps, shop, journal } = world()
        const plan = planOf([shop.journal("count"), shop.journal("sign"), shop.journal("sell")])
        await start(plan)
        cutAt(journal, "sign")
        shop.since()

        assert.equal(await steps.runs.resume([plan], onward), 0)
        assert.deepEqual(shop.since(), ["run sign", "run sell"])
    })

    it("asks the machine first where it can be asked", async () => {
        const { start, steps, shop, journal } = world()
        const plan = planOf([shop.machine("door"), shop.journal("sell")])
        await start(plan)
        cutAt(journal, "door")
        shop.since()

        assert.equal(await steps.runs.resume([plan], onward), 0)
        assert.deepEqual(shop.since(), ["ask door", "run sell"])

        cutAt(journal, "door")
        shop.done.clear()
        assert.equal(await steps.runs.resume([plan], onward), 0)
        assert.deepEqual(shop.since(), ["ask door", "run door", "ask door", "run sell"])
    })

    it("waits for a person where only one can judge, and lets nobody else in", async () => {
        const { start, steps, shop, journal, machine } = world()
        const plan = planOf([shop.journal("pour", null, "person"), shop.journal("sell")])
        await start(plan)
        cutAt(journal, "pour")
        journal.records.set(journal.last().id, { ...journal.last(), held: true })
        shop.since()

        assert.equal(await steps.runs.resume([plan], onward), 3)
        assert.deepEqual(shop.since(), [])
        assert.equal(journal.last().steps[0]?.state, "running", "the refusal did not touch the word of the cut")
        const refused = machine.screen.events().find((event) => event.type === "step" && event.state === "failed")
        assert.equal(refused?.type === "step" && refused.fault?.command, "shop resume --checked")
        assert.equal(await start(planOf([shop.every("sweep")], { verb: "sweep" })), 5)

        assert.equal(await steps.runs.resume([plan], { ...onward, checked: true }), 0)
        assert.deepEqual(shop.since(), ["run pour", "run sell"])
    })

    it("lets nobody else in while its plan says the machine is half changed, though it has no way back any more", async () => {
        const { start, steps, shop, journal, machine } = world()
        const poured = shop.journal("pour", (context) => context.keep({ count: 1 }))
        const holds = (_input: ShopInput, { count = 0 }: Partial<ShopValues>): boolean => count > 0
        const back = { after: "pour", applies: (_input: ShopInput, { count = 0 }: Partial<ShopValues>): boolean => count === 0, steps: [shop.journal("empty")] }
        const plan = planOf([poured, shop.journal("sell", failing(1, () => new ShopError()))], { holds, waysBack: [back] })
        const sweep = planOf([shop.every("sweep")], { verb: "sweep" })

        assert.equal(await start(plan), 1)
        assert.equal(journal.last().held, true)
        shop.since()

        assert.equal(await steps.runs.start(sweep, { ...quiet, plans: [plan], input }), 5)
        assert.match(refusedFor(machine), /^STEPS_RUN_OPEN/u)
        assert.deepEqual(shop.since(), [])
        assert.equal(journal.last().over, false, "the refused verb did not end it")

        assert.equal(await steps.runs.resume([plan], onward), 0)
        assert.deepEqual(shop.since(), ["run sell"])
        assert.equal(journal.last().held, false)
        assert.equal(await start(sweep), 0)
    })

    it("gives way to its own verb for something else when only its plan holds the machine: what it hangs on may never work", async () => {
        const { start, shop, journal, machine } = world()
        const holds = (_input: ShopInput, { count = 0 }: Partial<ShopValues>): boolean => count > 0
        const half = (...rest: readonly Step<ShopInput, ShopValues>[]): RunPlan<ShopInput, ShopValues> =>
            planOf([shop.journal("pour", (context) => context.keep({ count: 1 })), ...rest], { holds })
        const damaged = (context: StepContext<ShopInput, ShopValues>): void => {
            if (context.input.name === "corner") throw new ShopError()
        }
        const plan = half(shop.journal("sell", damaged))

        assert.equal(await start(plan), 1)
        const first = journal.last().id
        assert.equal(await start(plan, { name: "other" }), 0)
        assert.equal(journal.records.get(first)?.over, true)
        assert.notEqual(journal.last().id, first)

        const waiting = half(shop.journal("sign", always(() => new ShopError()), "person"))
        assert.equal(await start(waiting), 1)
        assert.equal(await start(waiting, { name: "other" }), 5, "a step only a person can judge still keeps it")
        assert.match(refusedFor(machine), /^STEPS_RUN_OPEN/u)
    })

    it("takes one look of a person for one step", async () => {
        const { steps, shop, journal, start } = world()
        const plan = planOf([shop.journal("pour", null, "person"), shop.journal("mix", null, "person")])
        await start(plan)
        const record = journal.last()
        journal.records.set(record.id, { ...record, over: false, outcome: null, steps: record.steps.map((step) => ({ ...step, state: "running" as const })) })
        shop.since()

        assert.equal(await steps.runs.resume([plan], { ...onward, checked: true }), 3)
        assert.deepEqual(shop.since(), ["run pour"])
    })

    it("goes on forward though a way back applies", async () => {
        const { start, steps, shop, journal } = world()
        const plan = planOf([shop.machine("door"), shop.journal("sell")], { waysBack: [{ after: "door", steps: [shop.journal("shut")] }] })
        await start(plan)
        cutAt(journal, "door")
        shop.since()

        assert.equal(await steps.runs.resume([plan], onward), 0)
        assert.deepEqual(shop.since(), ["ask door", "run sell"])
    })
})

describe("resume", () => {
    it("has nothing to go on with when there is no run, or it is over", async () => {
        const { start, steps, shop, machine } = world()
        const plan = planOf([shop.every("look")])
        const codes = (): (string | false)[] => machine.screen.events().map((event) => event.type === "refused" && event.fault.code)

        assert.equal(await steps.runs.resume([plan], onward), 5)
        assert.deepEqual(codes(), [STEPS_ERROR_CODES.RunNone])
        await start(plan)
        assert.equal(await steps.runs.resume([plan], onward), 5)
        assert.equal(codes().at(-1), STEPS_ERROR_CODES.RunOver)
    })

    it("takes a step again from which it is told to go on, with those after it", async () => {
        const { start, steps, shop } = world()
        const plan = planOf([shop.journal("count"), shop.journal("sign"), shop.journal("light"), shop.journal("sell", failing(2, () => new ShopError()))])
        assert.equal(await start(plan), 1)
        shop.since()

        assert.equal(await steps.runs.resume([plan], { ...onward, from: "sign" }), 1)
        assert.deepEqual(shop.since(), ["run sign", "run light", "run sell"])
    })

    it("does not take a step again by itself that only a person can judge", async () => {
        const { start, steps, shop } = world()
        const plan = planOf([shop.journal("pour", null, "person"), shop.journal("sell", failing(1, () => new ShopError()))])
        assert.equal(await start(plan), 1)
        shop.since()

        assert.equal(await steps.runs.resume([plan], { ...onward, from: "pour" }), 3)
        assert.deepEqual(shop.since(), [])
    })

    it("refuses a step the run does not have, and names those it has", async () => {
        const { start, steps, shop, machine } = world()
        const plan = planOf([shop.journal("count"), shop.journal("sell", always(() => new ShopError()))])
        await start(plan)

        assert.equal(await steps.runs.resume([plan], { ...onward, from: "sing" }), 5)
        const last = machine.screen.events().at(-1)
        assert.equal(last?.type === "refused" && last.fault.wrong.en, "This run has no step sing. Its steps: count, sell")
    })
})

describe("one run at a time", () => {
    it("refuses while another program holds the machine, and says which", async () => {
        const { start, shop, machine } = world()
        machine.lock.taken = true
        machine.lock.word = { self: { pid: 77, mark: null }, run: "x", children: [] }

        assert.equal(await start(planOf([shop.every("look")])), 5)

        const last = machine.screen.events().at(-1)
        assert.deepEqual(last?.type === "refused" && [last.fault.wrong.en, last.fault.command], ["Another run is at work on this machine (process 77).", "shop logs --follow"])
        assert.deepEqual(shop.since(), [])
        assert.equal(machine.lock.taken, true)
    })

    it("waits for a program a killed run left behind", async () => {
        const { start, shop, machine } = world()
        machine.lock.word = { self: { pid: 7, mark: null }, run: "x", children: [{ pid: 42, mark: null }] }
        machine.processes.running.add(42)
        machine.inWait = () => {
            if (machine.waits.length === 3) machine.processes.running.delete(42)
        }

        assert.equal(await start(planOf([shop.every("look")])), 0)
        assert.deepEqual(machine.waits, [1_000, 1_000, 1_000])
    })

    it("does not start beside one that does not end, and keeps its name for the next try", async () => {
        const { start, shop, machine } = world({ childWaitMs: 2_000 })
        machine.lock.word = { self: { pid: 7, mark: null }, run: "x", children: [{ pid: 42, mark: null }] }
        machine.processes.running.add(42)

        assert.equal(await start(planOf([shop.every("look")])), 5)

        assert.deepEqual(shop.since(), [])
        assert.deepEqual(machine.lock.word.children, [{ pid: 42, mark: null }])
        assert.equal(machine.lock.taken, false)
    })

    it("names the programs a step starts while they run", async () => {
        const { start, steps, shop, machine } = world()
        const seen: unknown[] = []
        const look = shop.every("look", () => {
            const ended = steps.children.started(50)
            seen.push(machine.lock.word?.children)
            ended()
            seen.push(machine.lock.word?.children)
        })

        await start(planOf([look]))

        assert.deepEqual(seen, [[{ pid: 50, mark: null }], []])
    })

    it("does not end a step because the word about its programs cannot be written", async () => {
        const { start, steps, shop, machine } = world()
        const describe = machine.lock.describe.bind(machine.lock)
        const look = shop.every("look", () => {
            machine.lock.describe = () => {
                throw new Error("ENOSPC")
            }
            steps.children.started(50)()
        })

        assert.equal(await start(planOf([look])), 0)
        assert.equal(machine.lock.taken, false)
        machine.lock.describe = describe
    })

    it("lets a new run take the place of one that changed nothing for good", async () => {
        const { start, shop, journal, machine } = world()
        const closed = planOf([shop.every("look", always(() => new ShopError()))])
        assert.equal(await start(closed), 1)
        machine.later()

        assert.equal(await start(closed, { name: "market" }), 1)

        assert.deepEqual(
            [...journal.records.values()].map((record) => [record.input, record.over]),
            [
                [{ name: "corner" }, true],
                [{ name: "market" }, false],
            ],
        )
    })

    it("keeps as many runs as it is told", async () => {
        const { start, shop, journal, machine } = world({ keepRuns: 2 })
        const plan = planOf([shop.every("look")])
        for (const name of ["a", "b", "c"]) {
            await start(plan, { name })
            machine.later()
        }

        assert.deepEqual(
            [...journal.records.values()].map((record) => record.input),
            [{ name: "b" }, { name: "c" }],
        )
    })
})

describe("what a step gets", () => {
    it("keeps values for the steps after it, in the journal before it goes on", async () => {
        const { start, shop, journal } = world()
        const seen: unknown[] = []
        const plan = planOf([
            shop.journal("count", async ({ keep }) => {
                await keep({ count: 3 })
                seen.push(journal.last().values)
            }),
            shop.every("look", ({ need, values, folder, attempt, input: asked }) => {
                seen.push(need("count"), values, folder, attempt, asked)
            }),
        ])

        assert.equal(await start(plan), 0)
        assert.deepEqual(seen, [{ count: 3 }, 3, { count: 3 }, `/work/${journal.last().id}`, 1, input])
    })

    it("fails a step that needs a value nobody kept", async () => {
        const { start, shop, journal } = world()

        assert.equal(
            await start(
                planOf([
                    shop.every("look", ({ need }) => {
                        need("count")
                    }),
                ]),
            ),
            1,
        )
        assert.equal(journal.last().steps[0]?.fault, STEPS_ERROR_CODES.ValueMissing)
    })

    it("writes no secret down: not in a value, not in the input, not in a line", async () => {
        const { start, steps, shop, journal, machine } = world()
        steps.secrets.learn("hunter2-hunter2")
        const spill = planOf([shop.journal("count", ({ keep }) => keep({ note: "it is hunter2-hunter2" }))])
        const print = planOf(
            [
                shop.every("look", ({ output, say }) => {
                    output("password=hunter2-hunter2 ok")
                    say("note.hello", { name: "hunter2-hunter2" })
                    throw new ShopError("hunter2-hunter2")
                }),
            ],
            { verb: "print" },
        )

        assert.equal(await start(spill), 1)
        assert.equal(journal.last().steps[0]?.fault, STEPS_ERROR_CODES.ValueSecret)
        await assert.rejects(start(planOf([shop.every("look")]), { name: "hunter2-hunter2" }), { code: STEPS_ERROR_CODES.ValueSecret })
        machine.later()
        assert.equal(await start(planOf([shop.journal("count", ({ keep }) => keep({ note: Buffer.from("hunter2") as unknown as string }))], { verb: "bytes" })), 1)
        assert.equal(journal.last().steps[0]?.fault, STEPS_ERROR_CODES.ValueBytes)
        machine.later()
        assert.equal(await start(print), 1)

        const everything = JSON.stringify([[...journal.records.values()], [...journal.logs.values()], machine.screen.lines])
        assert.ok(!everything.includes("hunter2"))
        assert.ok(everything.includes("password=[secret] ok"))
        assert.ok(everything.includes("Hello [secret]"))
    })

    it("shows a value once and leaves it out of the log", async () => {
        const { start, shop, journal, machine } = world()
        const plan = planOf([shop.every("print", ({ reveal }) => reveal("password"))], { revealed: () => Promise.resolve("s3same") })

        assert.equal(await start(plan), 0)

        assert.ok(machine.screen.events().some((event) => event.type === "reveal" && event.value === "s3same"))
        assert.ok(!JSON.stringify([...journal.logs.values()]).includes("s3same"))
    })
})

describe("the end of a run", () => {
    it("cleans up at every end and first when it goes on", async () => {
        const { start, shop } = world()
        const plan = planOf([shop.journal("sell", failing(1, () => new ShopError()))], {
            cleanup: () => {
                shop.calls.push("clean")
                return Promise.resolve()
            },
        })

        assert.equal(await start(plan), 1)
        assert.deepEqual(shop.since(), ["run sell", "clean"])
        assert.equal(await start(plan), 0)
        assert.deepEqual(shop.since(), ["clean", "run sell", "clean"])
    })

    it("is not hidden by a cleanup that fails", async () => {
        const { start, shop, machine } = world()

        assert.equal(await start(planOf([shop.every("look")], { cleanup: () => Promise.reject(new ShopError()) })), 0)
        assert.ok(machine.screen.events().some((event) => event.type === "line" && event.level === "warn"))
    })

    it("comes at once when it is stopped in a wait, and the run goes on later", async () => {
        const { start, shop, machine, journal } = world()
        const plan = planOf([shop.machine("door", failing(1, () => asTransient(new ShopError()))), shop.journal("sell")], { waysBack: [{ after: "door", steps: [shop.journal("shut")] }] })
        machine.inWait = () => {
            machine.processes.stop()
        }

        assert.equal(await start(plan), 130)
        assert.equal(journal.last().outcome, "stopped")
        assert.equal(journal.last().steps[0]?.state, "running")
        assert.ok(!shop.since().includes("run shut"))

        assert.equal(await start(plan), 0)
        assert.deepEqual(shop.since(), ["ask door", "run door", "ask door", "run sell"])
    })

    it("takes no further step once it is stopped in one", async () => {
        const { start, shop, machine, journal } = world()
        const plan = planOf([
            shop.journal("sign", () => {
                machine.processes.stop()
            }),
            shop.journal("sell"),
        ])

        assert.equal(await start(plan), 130)
        assert.deepEqual(shop.since(), ["run sign"])
        assert.equal(journal.last().steps[0]?.state, "done")
    })

    it("comes before the next step when the journal cannot be written, and is no failure of the step", async () => {
        const { start, shop, journal, machine } = world()
        const full = new StepsError({ code: STEPS_ERROR_CODES.JournalUnwritable, params: { path: "/x", reason: "ENOSPC" } })
        const plan = planOf([shop.journal("sign"), shop.journal("sell")], { waysBack: [{ after: "sign", steps: [shop.journal("shut")] }] })
        journal.refuse = (record) => (record.steps[0]?.state === "done" ? full : null)

        assert.equal(await start(plan), 5)

        assert.deepEqual(shop.since(), ["run sign"])
        assert.equal(journal.last().steps[0]?.state, "running", "the last word that could be written stands")
        assert.equal(machine.lock.taken, false)
        const last = machine.screen.events().at(-1)
        assert.equal(last?.type === "refused" && last.fault.code, STEPS_ERROR_CODES.JournalUnwritable)

        journal.refuse = () => null
        assert.equal(await start(plan), 0)
        assert.deepEqual(shop.since(), ["run sign", "run sell"])
    })
})

describe("a run that goes on by itself", () => {
    it("is written down and handed to a program of its own once the machine is free", async () => {
        const { steps, shop, journal, machine } = world()
        const plan = planOf([shop.every("look")])
        const free: boolean[] = []
        const startDetached = machine.processes.startDetached.bind(machine.processes)
        machine.processes.startDetached = (args) => {
            free.push(!machine.lock.taken)
            return startDetached(args)
        }

        assert.equal(await steps.runs.start(plan, { events: false, detach: true, plans: [], input }), 0)

        const { id } = journal.last()
        assert.deepEqual(shop.since(), [])
        assert.deepEqual(free, [true])
        assert.deepEqual(machine.processes.detached, [["resume", "--run", id]])
        assert.deepEqual(machine.screen.lines, [`        Run ${id} goes on by itself; this window may be closed. To follow it: shop logs ${id} --follow`])
        assert.equal(await steps.runs.resume([plan], { ...onward, run: id }), 0)
        assert.deepEqual(shop.since(), ["run look"])
    })

    it("is told that a person has looked", async () => {
        const { steps, shop, journal, machine } = world()
        const plan = planOf([shop.journal("pour", failing(1, () => new ShopError()), "person")])
        await steps.runs.start(plan, { ...quiet, input })

        await steps.runs.resume([plan], { ...onward, checked: true, detach: true })

        assert.deepEqual(machine.processes.detached, [["resume", "--run", journal.last().id, "--checked"]])
    })
})

describe("a run begun by another version of the program", () => {
    const older = { version: "1.0.0" }
    const newer = { version: "1.1.0" }

    /** Another version of the program on the same machine. */
    const updated = (machine: Machine) => createSteps(machine.settings(newer), machine.parts)

    it("is not taken for put back when the step its way back hangs on has another name now", async () => {
        const { machine, start, shop, journal } = world(older)
        const no = always(() => new ShopError())
        await start(planOf([shop.machine("shut"), shop.machine("door", no)], { waysBack: [{ after: "shut", steps: [shop.machine("open-again")] }] }))
        shop.done.delete("open-again")
        cutAt(journal, "open-again")
        shop.since()
        const plan = planOf([shop.machine("shut-all"), shop.machine("door")], { waysBack: [{ after: "shut-all", steps: [shop.machine("open-again")] }] })

        assert.equal(await updated(machine).runs.resume([plan], onward), 5)

        assert.match(refusedFor(machine), /^STEPS_PLAN_CHANGED: .*version 1\.0\.0.*1\.1\.0/u)
        assert.equal(journal.last().over, false)
        assert.equal(await updated(machine).runs.start(plan, { ...quiet, input }), 5)
        assert.match(refusedFor(machine), /^STEPS_PLAN_CHANGED/u)
        assert.deepEqual(shop.since(), [])
        assert.equal(journal.records.size, 1)
    })

    it("keeps its way back when it was cut on the way forward", async () => {
        const { machine, start, shop, journal } = world(older)
        await start(planOf([shop.machine("shut"), shop.machine("door")], { waysBack: [{ after: "shut", steps: [shop.machine("open-again")] }] }))
        cutAt(journal, "door")
        journal.records.set(journal.last().id, { ...journal.last(), held: true })
        shop.since()

        const plan = planOf([shop.machine("shut-all"), shop.machine("door")], { waysBack: [{ after: "shut-all", steps: [shop.machine("open-again")] }] })
        assert.equal(await updated(machine).runs.resume([plan], onward), 5)

        assert.match(refusedFor(machine), /^STEPS_PLAN_CHANGED/u)
        assert.deepEqual(shop.since(), [])
    })

    it("does not do again under another name what only a person may repeat", async () => {
        const { machine, start, shop, journal } = world(older)
        await start(planOf([shop.journal("pour", null, "person"), shop.machine("till", always(() => new ShopError()))]))
        assert.equal(journal.last().held, false)
        shop.since()

        assert.equal(await updated(machine).runs.start(planOf([shop.journal("pour-out", null, "person"), shop.machine("till")]), { ...quiet, input }), 5)

        assert.match(refusedFor(machine), /^STEPS_PLAN_CHANGED/u)
        assert.deepEqual(shop.since(), [])
    })

    it("goes on when its steps are still there, or those that are not may be done again", async () => {
        const { machine, start, shop, journal } = world(older)
        await start(planOf([shop.every("look"), shop.machine("door"), shop.machine("till", always(() => new ShopError()))]))
        assert.equal(journal.last().version, "1.0.0")
        shop.since()

        assert.equal(await updated(machine).runs.resume([planOf([shop.every("look-well"), shop.machine("door"), shop.machine("till")])], onward), 0)

        assert.deepEqual(shop.since(), ["run look-well", "ask door", "ask till", "run till", "ask till"])
        assert.equal(journal.last().version, "1.1.0")
        assert.equal(journal.records.size, 1)
    })

    it("stays open when this one does not know its verb", async () => {
        const { machine, start, shop, journal } = world(older)
        await start(planOf([shop.machine("door", always(() => new ShopError()))]))

        assert.equal(await updated(machine).runs.resume([planOf([shop.machine("door")], { verb: "other" })], onward), 5)

        assert.match(refusedFor(machine), /^STEPS_PLAN_CHANGED/u)
        assert.equal(journal.last().over, false)
    })
})

describe("the newest run", () => {
    it("is the one begun last, though the clock was set back before it", async () => {
        const { machine, start, steps, shop, journal } = world()
        await start(planOf([shop.machine("door")]))
        const first = journal.last().id
        machine.later(-3_600_000)
        const plan = planOf([shop.journal("pour", null, "person"), shop.machine("till", always(() => new ShopError()))])
        await start(plan)
        cutAt(journal, "pour")
        shop.since()

        assert.equal(await steps.runs.resume([plan], onward), 3)
        assert.equal(await start(plan), 3)

        assert.deepEqual(shop.since(), [])
        const [last] = await journal.ids()
        assert.ok(last !== undefined && last > first)
        assert.equal(last.slice(0, 18), "20260102-030405001")
        assert.equal(journal.last().startedAt, "2026-01-02T02:04:05.000Z")
    })

    it("is not one a cut left without a journal", async () => {
        const { machine, start, steps, shop, journal } = world()
        const plan = planOf([shop.machine("door", failing(1, () => new ShopError()))])
        await start(plan)
        const ids = await journal.ids()
        machine.journal.ids = () => Promise.resolve(["20260103-030405000-none", ...ids])

        assert.equal(await steps.runs.resume([plan], onward), 0)
        assert.equal(await steps.reports.logs([plan], null, false, quiet), 0)
    })
})

describe("the private folder of a killed run", () => {
    const killed = async (verb: string) => {
        const all = world()
        const cleaned: string[] = []
        const cleanup = (context: { readonly folder: string; readonly input: ShopInput }): Promise<void> => {
            cleaned.push(`${context.folder} ${context.input.name}`)
            return Promise.resolve()
        }
        const plan = planOf([all.shop.machine("door")], { verb, cleanup })
        await all.start(plan)
        cutAt(all.journal, "door")
        cleaned.length = 0
        all.journal.folders.length = 0
        all.machine.later()
        return { ...all, plan, cleaned, old: all.journal.last().id }
    }

    it("is emptied when another run takes its place, after the cleanup of its own plan", async () => {
        const { steps, start, shop, journal, cleaned, plan, old } = await killed("open")
        const other = planOf([shop.machine("till")], { verb: "other" })

        assert.equal(await steps.runs.start(other, { ...quiet, input, plans: [plan, other] }), 0)

        assert.deepEqual(cleaned, [`/work/${old} corner`])
        assert.deepEqual(journal.folders.slice(0, 2), [`fresh ${old}`, `gone ${old}`])
        assert.equal(journal.records.get(old)?.over, true)
        await start(other)
        assert.equal(cleaned.length, 1)
    })

    it("is emptied with the plan that is started when the verb is the same", async () => {
        const { start, plan, cleaned, old } = await killed("open")

        assert.equal(await start(plan, { name: "market" }), 0)

        assert.equal(cleaned[0], `/work/${old} corner`)
    })

    it("goes even when nobody knows its plan, or the kill came after its last word", async () => {
        const { steps, shop, journal, old } = await killed("open")
        const record = journal.last()

        assert.equal(await steps.runs.start(planOf([shop.machine("till")], { verb: "other" }), { ...quiet, input }), 0)
        assert.ok(journal.folders.includes(`gone ${old}`))

        journal.records.set(old, { ...record, over: true, outcome: "ok" })
        journal.folders.length = 0
        await steps.runs.start(planOf([shop.machine("till")], { verb: "other" }), { ...quiet, input })
        assert.ok(journal.folders.includes(`gone ${old}`))
    })

    it("that cannot be removed is named, and hides neither the end nor the code", async () => {
        const { start, shop, journal, machine } = world()
        journal.removeFolder = () => Promise.reject(new StepsError({ code: STEPS_ERROR_CODES.FolderStays, params: { path: "/work/x", reason: "EBUSY" } }))

        assert.equal(await start(planOf([shop.machine("door")])), 0)

        const said = machine.screen.events().flatMap((event) => (event.type === "line" && event.level === "warn" ? [event.text.en] : []))
        assert.equal(said.length, 1)
        assert.match(said[0] ?? "", /\/work\/x \(EBUSY\)/u)
    })
})
