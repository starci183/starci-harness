import { DomainError } from "@starci/common"
import { LOCAL_LADDER, ONE_TRY } from "../src/ladder.ts"
import type { CutRule, EveryRunStep, JournalStep, MachineStep, RetryLadder, RunPlan, Step, StepContext } from "../src/steps.ts"

/** What the verbs of the specs are asked for. */
export interface ShopInput {
    readonly name: string
}

/** What their steps keep. */
export interface ShopValues {
    readonly count: number
    readonly note: string
}

/** A coded error of the app. */
export class ShopError extends DomainError<"SHOP_CLOSED"> {
    constructor(name = "corner") {
        super({ code: "SHOP_CLOSED", params: { name } })
    }
}

type Work = (context: StepContext<ShopInput, ShopValues>) => Promise<void> | void

/** The machine the steps of a spec change: what is done stands in `done`, and every call is told in `calls`. */
export class Shop {
    readonly done = new Set<string>()
    readonly calls: string[] = []

    /** A step the shop itself proves. Its work marks it done unless `work` says otherwise. */
    machine(id: string, work: Work | null = null, onCut: CutRule = "confirm", ladder: RetryLadder = onCut === "person" ? ONE_TRY : LOCAL_LADDER): MachineStep<ShopInput, ShopValues> {
        return {
            id,
            proof: "machine",
            onCut,
            ladder,
            isDone: () => {
                this.calls.push(`ask ${id}`)
                return Promise.resolve(this.done.has(id))
            },
            run: async (context) => {
                this.calls.push(`run ${id}`)
                await work?.(context)
                this.done.add(id)
            },
        }
    }

    /** A step only the journal proves. */
    journal(id: string, work: Work | null = null, onCut: "repeatable" | "person" = "repeatable"): JournalStep<ShopInput, ShopValues> {
        return { id, proof: "journal", onCut, ladder: onCut === "person" ? ONE_TRY : LOCAL_LADDER, run: this.work(id, work) }
    }

    /** A step that runs every time. */
    every(id: string, work: Work | null = null): EveryRunStep<ShopInput, ShopValues> {
        return { id, proof: "none", onCut: "repeatable", ladder: LOCAL_LADDER, run: this.work(id, work) }
    }

    /** The calls since the last look. */
    since(): readonly string[] {
        return this.calls.splice(0)
    }

    private work(id: string, work: Work | null): (context: StepContext<ShopInput, ShopValues>) => Promise<void> {
        return async (context) => {
            this.calls.push(`run ${id}`)
            await work?.(context)
        }
    }
}

/** A plan of the verb `open`. */
export const planOf = (steps: readonly Step<ShopInput, ShopValues>[], more: Partial<RunPlan<ShopInput, ShopValues>> = {}): RunPlan<ShopInput, ShopValues> => ({ verb: "open", steps, ...more })
