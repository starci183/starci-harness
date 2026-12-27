import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Shop, planOf } from "../test/plans.ts"
import { LOCAL_LADDER, NETWORK_LADDER, ONE_TRY, triesOf, waitAfter } from "./ladder.ts"
import { missingPlanWords, planFaults } from "./plan.ts"
import type { JournalStep, MachineStep, RunPlan, StepContext } from "./steps.ts"

interface UpgradeInput {
    readonly version: string
}

interface KeptRevision {
    readonly revision: number
}

interface UpgradeValues extends KeptRevision {
    readonly dump: string
}

/** A step several verbs share: it asks for less than the plan it stands in offers. */
class RecordStep implements JournalStep<object, KeptRevision> {
    readonly id = "record"
    readonly proof = "journal"
    readonly onCut = "repeatable"
    readonly ladder = LOCAL_LADDER

    run(context: StepContext<object, KeptRevision>): Promise<void> {
        return context.keep({ revision: 3 })
    }
}

class ApplyStep implements MachineStep<UpgradeInput, UpgradeValues> {
    readonly id = "apply"
    readonly proof = "machine"
    readonly onCut = "confirm"
    readonly ladder = NETWORK_LADDER

    isDone(context: StepContext<UpgradeInput, UpgradeValues>): Promise<boolean> {
        return Promise.resolve(context.input.version === "1.0.0" && context.need("revision") > 3)
    }

    run(): Promise<void> {
        return Promise.resolve()
    }
}

describe("planFaults", () => {
    const shop = new Shop()

    it("finds nothing in a plan that can run, also one with a step it shares with other verbs", () => {
        const upgrade: RunPlan<UpgradeInput, UpgradeValues> = {
            verb: "upgrade",
            steps: [new RecordStep(), new ApplyStep()],
            waysBack: [{ after: "apply", steps: [{ id: "restore", proof: "journal", onCut: "person", ladder: ONE_TRY, run: () => Promise.resolve() }] }],
        }

        assert.deepEqual(planFaults(upgrade), [])
    })

    it("names a step that stands twice, also across a way back, and one whose id is no id", () => {
        assert.deepEqual(planFaults(planOf([shop.every("look"), shop.every("Look up")], { waysBack: [{ after: "look", steps: [shop.every("look")] }] })), [
            "open: the id Look up is not lower-case words with dashes",
            "open: the id look stands twice",
        ])
    })

    it("refuses to try a step again by itself that waits for a person", () => {
        assert.deepEqual(planFaults(planOf([{ ...shop.journal("pour", null, "person"), ladder: LOCAL_LADDER }])), ["open: pour waits for a person and must have one try"])
    })

    it("refuses a way back that starts nowhere or does nothing, and a plan without steps", () => {
        assert.deepEqual(planFaults(planOf([], { waysBack: [{ after: "door", steps: [] }] })), [
            "open: has no step",
            "open: a way back starts after door, which is no step of the plan",
            "open: the way back after door has no step",
        ])
    })

    it("refuses a way back that can be left at a step it does not have, or that never says no", () => {
        assert.deepEqual(planFaults(planOf([shop.every("look")], { waysBack: [{ after: "look", leavableUntil: "look", steps: [shop.every("shut")] }] })), [
            "open: the way back after look can be left until look, which is no step of it",
            "open: the way back after look can be left but never says that it does not apply",
        ])
    })
})

describe("missingPlanWords", () => {
    it("lists every text the bundles do not hold, in either language", () => {
        const texts = { "verb.open.title": "x", "step.look.title": "x" }

        assert.deepEqual(missingPlanWords(planOf([new Shop().every("look")]), [{ vi: texts, en: { ...texts, "step.look.about": "x" } }]), ["vi:step.look.about"])
    })
})

describe("the ladders", () => {
    it("wait after every try but the last", () => {
        assert.equal(triesOf(LOCAL_LADDER), 4)
        assert.deepEqual(
            [1, 2, 3, 4].map((attempt) => waitAfter(LOCAL_LADDER, attempt)),
            [3_000, 15_000, 45_000, null],
        )
        assert.equal(triesOf(ONE_TRY), 1)
        assert.equal(waitAfter(ONE_TRY, 1), null)
    })
})
