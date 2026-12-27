import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Machine } from "../../test/doubles.ts"
import { Shop, ShopError, planOf } from "../../test/plans.ts"
import type { ShopInput, ShopValues } from "../../test/plans.ts"
import { createSteps } from "../create.ts"
import type { RunRecord } from "../journal.ts"
import type { RunPlan, StepContext } from "../steps.ts"

type Plan = RunPlan<ShopInput, ShopValues>
type Context = StepContext<ShopInput, ShopValues>

const onward = { events: true, run: null, from: null, checked: false, detach: false }
const holds = (_input: ShopInput, { count = 0 }: Partial<ShopValues>): boolean => count > 0

/** Fails for this name alone. */
const failingFor =
    (...names: readonly string[]) =>
    ({ input }: Context): void => {
        if (names.includes(input.name)) throw new ShopError()
    }

const pours = (context: Context): Promise<void> => context.keep({ count: 1 })

/** A machine whose verb `open` changes it with `pour`; "corner" fails after that, "other" before it. */
const world = (more: { readonly plan?: (shop: Shop) => Plan; readonly keepRuns?: number } = {}) => {
    const machine = new Machine()
    const steps = createSteps(machine.settings(more.keepRuns === undefined ? {} : { keepRuns: more.keepRuns }), machine.parts)
    const shop = new Shop()
    const plan = more.plan?.(shop) ?? planOf([shop.journal("look", failingFor("other")), shop.journal("pour", pours), shop.journal("sell", failingFor("corner"))], { holds })
    const sweep = planOf([shop.every("sweep")], { verb: "sweep" })
    const plans = [plan, sweep]
    const { journal } = machine
    const go = (which: Plan, name: string): Promise<number> => steps.runs.start(which, { events: true, detach: false, plans, input: { name } })
    const resume = (more_: Partial<typeof onward> | { readonly run: string } = {}): Promise<number> => steps.runs.resume(plans, { ...onward, ...more_ })
    const release = (run: string): Promise<number> => steps.runs.release(plans, { events: true, run })
    const runOf = (id: string): RunRecord | undefined => journal.records.get(id)
    /** Another verb is refused, names this run, and does nothing. */
    const heldBy = async (run: string): Promise<void> => {
        shop.since()
        assert.equal(await go(sweep, "x"), 5)
        assert.deepEqual(shop.since(), [])
        const last = machine.screen.events().at(-1)
        assert.equal(last?.type, "refused")
        assert.match(last.fault.wrong.en, new RegExp(run, "u"))
        assert.equal(last.fault.code, "STEPS_RUN_OPEN")
        assert.ok(last.fault.command?.endsWith(` resume --run ${run}`), "the command leads to this run, not to a later one that failed early")
    }
    return { machine, shop, plan, sweep, go, resume, release, journal, runOf, heldBy }
}

/** With a pause that is taken back while nothing was poured. */
const pausing = (shop: Shop): Plan =>
    planOf([shop.journal("pause"), shop.journal("stop", failingFor("other")), shop.journal("pour", pours), shop.journal("sell", failingFor("corner"))], {
        holds,
        waysBack: [{ after: "pause", applies: (_input, { count = 0 }) => count === 0, steps: [shop.journal("unpause")] }],
    })

describe("a machine that a run left half changed", () => {
    it("refuses another verb", async () => {
        const { go, plan, journal, heldBy } = world()
        assert.equal(await go(plan, "corner"), 1)
        await heldBy(journal.last().id)
    })

    it("still refuses it after its own verb was tried with another input and failed before its first change", async () => {
        const { go, plan, journal, heldBy } = world()
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "other"), 1)
        await heldBy(first)
        assert.equal(await go(plan, "third"), 0)
    })

    it("still refuses it when the program dies between the end of the old run and the first word of the new", async () => {
        const { go, plan, journal, heldBy } = world()
        assert.equal(await go(plan, "corner"), 1)
        const old = journal.last().id
        journal.refuse = (record) => (record.id === old ? null : new Error("killed here"))
        await assert.rejects(go(plan, "other"), /killed here/u)
        journal.refuse = () => null
        await heldBy(old)
    })

    it("still refuses it when the second try got further, failed before its own change and was put back; going on lands on the first", async () => {
        const { go, plan, sweep, shop, resume, journal, runOf, heldBy } = world({ plan: pausing })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "other"), 2)
        assert.equal(journal.last().over, true)
        await heldBy(first)

        assert.equal(await resume(), 1)
        assert.deepEqual(shop.since(), ["run sell"])
        assert.equal(runOf(first)?.over, false)
        await heldBy(first)

        assert.equal(await go(plan, "third"), 0)
        assert.equal(runOf(first)?.over, true)
        assert.equal(await go(sweep, "x"), 0)
    })

    it("is not let go by a run that ended well and never made such a change itself", async () => {
        const { go, plan, sweep, journal, heldBy } = world({
            plan: (shop) =>
                planOf([{ ...shop.journal("pour", pours), applies: ({ name }) => name !== "look only" }, shop.journal("sell", failingFor("corner"))], { holds }),
        })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "look only"), 0)
        await heldBy(first)
        assert.equal(await go(plan, "third"), 0)
        assert.equal(await go(sweep, "x"), 0)
    })

    it("goes on with the first run when its own input is asked for again", async () => {
        const { go, plan, shop, journal, runOf } = world()
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "other"), 1)
        const second = journal.last().id
        shop.since()

        assert.equal(await go(plan, "corner"), 1)
        assert.deepEqual(shop.since(), ["run sell"])
        assert.equal(journal.records.size, 2)
        assert.equal(runOf(second)?.over, true)
        assert.equal(runOf(first)?.over, false)
    })

    it("tells every step which run it is in, also when an older one goes on", async () => {
        const seen: string[] = []
        const { go, plan, resume, journal } = world({
            plan: (shop) =>
                planOf([shop.every("note", ({ run }) => void seen.push(run)), shop.journal("look", failingFor("other")), shop.journal("pour", pours), shop.journal("sell", failingFor("corner"))], { holds }),
        })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "other"), 1)
        const second = journal.last().id
        assert.equal(await resume({ run: first }), 1)
        assert.deepEqual(seen, [first, second, first])
    })

    it("goes on with the first run by its id, and the one that failed before its change gives way", async () => {
        const { go, plan, shop, resume, journal, runOf } = world()
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "other"), 1)
        const second = journal.last().id
        shop.since()

        assert.equal(await resume({ run: first }), 1)
        assert.deepEqual(shop.since(), ["run sell"])
        assert.equal(runOf(second)?.over, true)
    })

    it("never goes on with a run whose change another one has replaced", async () => {
        const { go, plan, sweep, resume, journal, runOf, heldBy } = world({
            plan: (shop) => planOf([shop.journal("pour", pours), shop.journal("sell", failingFor("corner", "second"))], { holds }),
        })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "second"), 1)
        const second = journal.last().id
        await heldBy(second)
        assert.equal(await resume({ run: first }), 5)
        assert.equal(journal.last().id, second)

        // killed after its last word and before the word that ends the others
        journal.refuse = (record) => (record.id === first || record.id === second ? new Error("killed here") : null)
        assert.equal(await go(plan, "third"), 0, "how the run ended is not hidden by a word that could not be written")
        journal.refuse = () => null
        assert.equal(runOf(first)?.over, false)
        assert.equal(await resume({ run: first }), 5)
        assert.equal(await resume({ run: second }), 5)
        assert.equal(await go(sweep, "x"), 0)
    })

    it("is as it was found when a run that made its own change was put back", async () => {
        const { go, plan, journal, runOf, heldBy } = world({
            plan: (shop) =>
                planOf([shop.journal("pour", pours), shop.journal("sell", failingFor("corner", "second"))], {
                    holds,
                    waysBack: [{ after: "sell", applies: ({ name }) => name === "second", steps: [shop.journal("unpour")] }],
                }),
        })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "second"), 2)
        assert.equal(runOf(first)?.over, false)
        await heldBy(first)
    })

    it("is still held when a later run takes back that it made such a change, for it may never have happened", async () => {
        const { go, plan, sweep, shop, resume, journal, heldBy } = world({
            plan: (one) =>
                planOf(
                    [
                        one.journal("pour", async (context) => {
                            await pours(context)
                            if (context.input.name !== "second") return
                            await context.keep({ count: 0 })
                            throw new ShopError()
                        }),
                        one.journal("sell", failingFor("corner")),
                    ],
                    { holds },
                ),
        })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "second"), 1)
        const second = journal.last().id
        // what the machine holds is not known, so neither run is believed to be past it: the later one is gone on with, never the first
        await heldBy(second)
        assert.equal(await resume({ run: first }), 5)
        shop.since()
        assert.equal(await resume(), 1)
        assert.deepEqual(shop.since(), ["run pour"])
        assert.equal(await go(plan, "whole"), 0)
        assert.equal(await go(sweep, "x"), 0)
    })

    it("is held until a later run has ended well, though its own change is past the point its plan holds the machine for", async () => {
        const { go, plan, sweep, journal, heldBy } = world({
            plan: (shop) =>
                planOf([shop.journal("pour", pours), shop.journal("sell", failingFor("corner")), shop.journal("close", (context) => context.keep({ count: 0 })), shop.journal("tell", failingFor("second"))], { holds }),
        })
        assert.equal(await go(plan, "corner"), 1)
        assert.equal(await go(plan, "second"), 1)
        await heldBy(journal.last().id)
        assert.equal(await go(plan, "whole"), 0)
        assert.equal(await go(sweep, "x"), 0)
    })

    it("keeps the run that holds it though more runs have ended than are kept", async () => {
        const { go, plan, journal, runOf, heldBy } = world({ plan: pausing, keepRuns: 2 })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        for (const name of ["other", "other", "other", "other"]) assert.equal(await go(plan, name), 2)
        assert.notEqual(runOf(first), undefined)
        await heldBy(first)
    })

    it("keeps every run that would count again if a later one were put back", async () => {
        const { go, plan, journal, runOf } = world({
            keepRuns: 1,
            plan: (shop) => planOf([shop.journal("pour", pours), shop.journal("sell", failingFor("corner", "second", "third"))], { holds }),
        })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "second"), 1)
        const second = journal.last().id
        assert.equal(await go(plan, "third"), 1)
        assert.deepEqual([runOf(first)?.over, runOf(second)?.over], [false, false])

        assert.equal(await go(plan, "whole"), 0)
        assert.deepEqual([runOf(first)?.over, runOf(second)?.over], [true, true])
    })

    it("cleans up after a killed run before another input takes its place, and does not end it", async () => {
        const cleanups: string[] = []
        const { go, plan, journal, runOf } = world({
            plan: (shop) =>
                planOf([shop.journal("pour", pours), shop.journal("sell", failingFor("corner"))], {
                    holds,
                    cleanup: ({ input }) => {
                        cleanups.push(input.name)
                        return Promise.resolve()
                    },
                }),
        })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last()
        journal.records.set(first.id, { ...first, endedAt: null, outcome: null })
        cleanups.length = 0
        journal.refuse = (record) => (record.id === first.id ? null : new Error("killed here"))
        await assert.rejects(go(plan, "second"), /killed here/u)
        assert.deepEqual(cleanups, ["corner"])
        assert.equal(runOf(first.id)?.over, false)
    })
})

describe("the word of a person", () => {
    it("lets a machine go that was put right by hand, with every run that stood behind", async () => {
        const { go, plan, sweep, release, journal, runOf } = world()
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "other"), 1)
        const second = journal.last().id

        assert.equal(await release(first), 0)
        assert.deepEqual([runOf(first)?.over, runOf(first)?.held, runOf(second)?.over], [true, false, true])
        assert.equal(await go(sweep, "x"), 0)
    })

    it("counts for the run it names alone", async () => {
        const { go, plan, release, journal, heldBy } = world()
        assert.equal(await release("20260102-030405000-aaaa"), 5)
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await go(plan, "other"), 1)
        assert.equal(await release(journal.last().id), 5)
        await heldBy(first)
    })

    it("does not free a machine whose run can still put it back", async () => {
        const { go, plan, release, journal, heldBy } = world({
            plan: (shop) => planOf([shop.journal("pour", pours, "person"), shop.journal("sell", failingFor("corner"), "person")], { holds }),
        })
        assert.equal(await go(plan, "corner"), 1)
        const first = journal.last().id
        assert.equal(await release(first), 5)
        await heldBy(first)
    })
})
