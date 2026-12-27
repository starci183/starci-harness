/**
 * A real program over the package, for the proofs: its machine is a folder. `effects` gets a line for each thing a step did; a file `done-<step>` is what the
 * machine answers. `KILL_AT=<n>` kills the program (SIGKILL) at the n-th point it passes: before and after each write of the journal, and before, in the middle of
 * and after everything a step does. `SHOP_VERSION=2.0.0` is a later version whose `undo` has another name for its first step; `SHOP_SHIFT_MS` moves its clock. Usage: `shop.process.ts <verb or resume or logs> [--detach] [--checked] [--follow] [--run <id>]`.
 */
import { spawn } from "node:child_process"
import { appendFileSync, closeSync, existsSync, openSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createSteps } from "../src/create.ts"
import { asTransient } from "../src/errors.ts"
import { ONE_TRY } from "../src/ladder.ts"
import { FileJournal } from "../src/machine/file-journal.ts"
import type { RunRecord } from "../src/journal.ts"
import type { AnyRunPlan, JournalStep, MachineStep, Step, StepContext } from "../src/steps.ts"
import { words } from "./doubles.ts"
import { ShopError } from "./plans.ts"

const env = process.env
const folder = env.SHOP_FOLDER ?? ""
const killAt = Number(env.KILL_AT ?? "0")
const passed = { points: 0 }

const point = (): void => {
    passed.points += 1
    if (passed.points === killAt) process.kill(process.pid, "SIGKILL")
}

const effect = (line: string): void => {
    appendFileSync(join(folder, "effects"), `${line}\n`)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The file journal, with a point before and after each write, and one that leaves half a file behind the way a cut in the middle does. */
class PointedJournal extends FileJournal {
    override async write(record: RunRecord): Promise<void> {
        point()
        await super.write(record)
        point()
    }
}

interface Kept {
    readonly count: number
}

const isDone = (id: string): boolean => existsSync(join(folder, `done-${id}`))

/** Does its thing once by any count: the machine remembers it in the same moment. */
const machineStep = (id: string): MachineStep<object, Kept> => ({
    id,
    proof: "machine",
    onCut: "confirm",
    ladder: ONE_TRY,
    isDone: () => {
        point()
        return Promise.resolve(isDone(id))
    },
    run: () => {
        point()
        effect(id)
        writeFileSync(join(folder, `done-${id}`), "")
        point()
        return Promise.resolve()
    },
})

const journalStep = (id: string, onCut: "repeatable" | "person", work: (context: StepContext<object, Kept>) => Promise<void> = () => Promise.resolve()): JournalStep<object, Kept> => ({
    id,
    proof: "journal",
    onCut,
    ladder: onCut === "person" ? ONE_TRY : { waitsMs: [60_000] },
    run: async (context) => {
        point()
        effect(id)
        await work(context)
        point()
    },
})

/** Two programs that both believe they hold the machine would meet at this file. */
const alone: Step<object, Kept> = {
    id: "alone",
    proof: "none",
    onCut: "repeatable",
    ladder: ONE_TRY,
    run: async () => {
        const path = join(folder, "alone")
        closeSync(openSync(path, "wx"))
        effect("alone")
        await sleep(Number(env.ALONE_MS ?? "200"))
        rmSync(path)
    },
}

/** Starts a program that lives on for a while when this one is killed. */
const parent: Step<object, Kept> = {
    id: "parent",
    proof: "none",
    onCut: "repeatable",
    ladder: ONE_TRY,
    run: async () => {
        if (existsSync(join(folder, "child-ran"))) {
            effect("second look")
            return
        }
        const script = `const { appendFileSync, writeFileSync } = require("node:fs"); const file = ${JSON.stringify(join(folder, "effects"))}; writeFileSync(${JSON.stringify(join(folder, "child-ran"))}, ""); appendFileSync(file, "child begins\\n"); setTimeout(() => appendFileSync(file, "child ends\\n"), 2500)`
        const child = spawn(process.execPath, ["-e", script], { detached: true, stdio: "ignore" })
        const ended = new Promise((resolve) => child.once("exit", resolve))
        const over = steps.children.started(child.pid ?? 0)
        await ended
        over()
    },
}

const closed: Step<object, Kept> = {
    ...journalStep("closed", "repeatable"),
    run: () => {
        if (!existsSync(join(folder, "open"))) return Promise.reject(asTransient(new ShopError()))
        effect("closed")
        return Promise.resolve()
    },
}

const slow = journalStep("slow", "repeatable", async () => {
    writeFileSync(join(folder, "slow-began"), "")
    await sleep(1_500)
    effect("slow ends")
})

const broken: Step<object, Kept> = {
    id: "broken",
    proof: "none",
    onCut: "repeatable",
    ladder: ONE_TRY,
    run: () => {
        point()
        return Promise.reject(new ShopError())
    },
}

const shut = env.SHOP_VERSION === "2.0.0" ? "gate" : "door"

const plans: readonly AnyRunPlan[] = [
    { verb: "open", steps: [journalStep("count", "repeatable", ({ keep }) => keep({ count: 7 })), machineStep("door"), machineStep("till"), journalStep("sign", "repeatable")] },
    { verb: "pour", steps: [machineStep("door"), journalStep("pour", "person"), machineStep("till")] },
    { verb: "undo", steps: [machineStep(shut), broken], waysBack: [{ after: shut, steps: [machineStep("shut"), machineStep("lock")] }] },
    { verb: "alone", steps: [alone] },
    { verb: "parent", steps: [parent] },
    { verb: "wait", steps: [closed] },
    { verb: "slow", steps: [slow, journalStep("after", "repeatable")] },
    {
        verb: "secret",
        steps: [
            journalStep("whisper", "repeatable", async ({ output, reveal, folder: work }) => {
                const secret = await steps.asker.ask("passphrase", { env: "SHOP_PASSPHRASE", confirm: false, least: 8 })
                writeFileSync(join(work, "plain"), secret)
                output(`the program said ${secret}`)
                await reveal("passphrase")
                if (env.DIE === "yes") process.kill(process.pid, "SIGKILL")
            }),
        ],
        revealed: () => Promise.resolve(env.SHOP_PASSPHRASE ?? null),
    },
]

const steps = createSteps(
    {
        folder: join(folder, "state"),
        program: "shop",
        version: env.SHOP_VERSION ?? "1.0.0",
        lockName: env.SHOP_LOCK ?? "steps-proof",
        locale: "en",
        restart: [process.execPath, ...process.execArgv, process.argv[1] ?? ""],
        words,
        environment: (name) => env[name],
    },
    { journal: new PointedJournal(join(folder, "state", "runs")), clock: { now: () => new Date(Date.now() + Number(env.SHOP_SHIFT_MS ?? "0")) } },
)

const args = process.argv.slice(2)
const has = (flag: string): boolean => args.includes(flag)
const valueOf = (flag: string): string | null => (has(flag) ? (args[args.indexOf(flag) + 1] ?? null) : null)
const verb = args[0] ?? ""
const view = { events: has("--events"), detach: has("--detach") }

const main = (): Promise<number> => {
    if (verb === "resume") return steps.runs.resume(plans, { ...view, run: valueOf("--run"), from: null, checked: has("--checked") })
    if (verb === "logs") return steps.reports.logs(plans, valueOf("--run"), has("--follow"), view)
    const plan = plans.find((candidate) => candidate.verb === verb)
    if (plan === undefined) throw new Error(`no verb ${verb}`)
    return steps.runs.start(plan, { ...view, plans, input: {} })
}

process.exitCode = await main()
if (env.SAY_POINTS === "yes") process.stderr.write(`points ${passed.points.toString()}\n`)
