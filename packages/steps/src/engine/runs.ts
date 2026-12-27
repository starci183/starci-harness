import { STEPS_ERROR_CODES, StepsError } from "../errors.ts"
import type { EventFault, EventText, RunOutcome } from "../events.ts"
import type { MachineProcess, RunRecord } from "../journal.ts"
import { planFaults } from "../plan.ts"
import type { MachineProcesses, RunJournal, RunLock, StepClock, StepIds, StepTimer } from "../ports.ts"
import { REFUSED_EXIT, canonicalJson, exitCodeOf, fits, isOver, leftOpen, mustEndItself, offWay, redoFrom, stepRecordOf, stepsUnderWay, wayBackOf } from "../record.ts"
import type { AnyRunPlan, RunPlan } from "../steps.ts"
import { takeStep } from "./attempts.ts"
import type { HolderWord } from "./children.ts"
import { allBehind, currentRun, holdingRun, newestRun } from "./hold.ts"
import type { OpenRun } from "./open-run.ts"
import { openRun } from "./open-run.ts"
import { holdsBytes, type KnownSecrets } from "./secrets.ts"
import type { RunView, RunVoice, VoiceParts } from "./voice.ts"
import { dated, showerOf, voiceOf } from "./voice.ts"
import { waited } from "./wait.ts"
import type { Wording } from "./words.ts"

/** What a new run is started with. */
export interface StartRunRequest<Input extends object> extends RunView {
    /** The flags of the verb. They are written into the journal, so a secret never stands among them. */
    readonly input: Input
    /** Lets the run go on without this terminal; the program answers with the id of the run at once. What the run would ask a person must then stand in the environment. */
    readonly detach: boolean
    /** All plans of the program: a killed run of another one that gives way to this one is cleaned up by its own `cleanup`. */
    readonly plans: readonly AnyRunPlan[]
}

/** What a run that goes on is told. */
export interface ResumeRunRequest extends RunView {
    /** The run; null for the last one. */
    readonly run: string | null
    /** Takes this step and those after it again though they ended; null goes on where the run stands. The steps before it are looked at first, as always. */
    readonly from: string | null
    /** A person has looked at the machine, so the one step only a person can judge may run again. */
    readonly checked: boolean
    /** Lets the run go on without this terminal. */
    readonly detach: boolean
}

/** What a person says of a machine that was put right by hand. */
export interface ReleaseRequest extends RunView {
    /** The run that holds the machine, as the refusal names it: typed, so nobody frees a machine unseen. */
    readonly run: string
}

/**
 * Runs plans step by step, one run at a time on a machine, and keeps where each stands. Both calls answer the exit code of the program: 0 done, 1 failed, 2 put
 * back, 3 a person must look, 4 not put back, 5 refused before a step, 130 stopped. A refusal is printed in words; only a fault of the program itself is thrown.
 */
export interface StepRuns {
    /** Starts the plan, or goes on with its last run when that one did not end and was asked for the same. */
    start<Input extends object, Values extends object>(plan: RunPlan<Input, Values>, request: StartRunRequest<Input>): Promise<number>
    /** Goes on with a run that did not end. `plans` are all plans there are; the run's own is found by its verb. */
    resume(plans: readonly AnyRunPlan[], request: ResumeRunRequest): Promise<number>
    /**
     * Takes the word of a person that the machine was put right by hand, so the run that `holds` it is over and every verb may run again. Refused for a run that can
     * still go back or waits for a person at a step: that one is ended by `resume`.
     */
    release(plans: readonly AnyRunPlan[], request: ReleaseRequest): Promise<number>
}

/** What the engine works with. */
export interface RunParts extends VoiceParts {
    readonly journal: RunJournal
    readonly lock: RunLock
    readonly processes: MachineProcesses
    readonly clock: StepClock
    readonly timer: StepTimer
    readonly ids: StepIds
    readonly secrets: KnownSecrets
    readonly wording: Wording
    readonly holder: HolderWord
    /** The version of the program. */
    readonly version: string
    /** How many ended runs are kept. */
    readonly keepRuns: number
    /** How long a run waits for a program that a killed one left behind. */
    readonly childWaitMs: number
}

/** A run this program has the machine for. */
interface TakenRun {
    readonly plan: AnyRunPlan
    readonly record: RunRecord
    readonly view: RunView
    readonly checked: boolean
    readonly detach: boolean
}

/** How a pass over the steps ended, and the step it stands at. */
interface PassEnd {
    readonly outcome: RunOutcome
    readonly step: string | null
}

const CHILD_LOOK_MS = 1_000

/** The refusals that come before a step: an answer to the person, not a fault of the program. */
const REFUSALS: ReadonlySet<string> = new Set([
    STEPS_ERROR_CODES.RunBusy,
    STEPS_ERROR_CODES.ChildBusy,
    STEPS_ERROR_CODES.RunOpen,
    STEPS_ERROR_CODES.RunNone,
    STEPS_ERROR_CODES.RunUnknown,
    STEPS_ERROR_CODES.RunOver,
    STEPS_ERROR_CODES.PlanChanged,
    STEPS_ERROR_CODES.StepUnknown,
    STEPS_ERROR_CODES.JournalUnreadable,
    STEPS_ERROR_CODES.JournalUnwritable,
    STEPS_ERROR_CODES.SystemUnsupported,
])

/** The fault of a refusal; null for any other error, which travels on. */
export const refusalOf = (words: Wording, error: unknown): EventFault | null => {
    const fault = words.fault(error, null)
    if (!REFUSALS.has(fault.code)) return null
    const goesOn = fault.code === STEPS_ERROR_CODES.RunOpen || fault.code === STEPS_ERROR_CODES.ChildBusy || fault.code === STEPS_ERROR_CODES.JournalUnwritable
    return goesOn ? words.fault(error, "resume") : fault
}

const takeInOrder = async (parts: RunParts, plan: AnyRunPlan, open: OpenRun, voice: RunVoice): Promise<PassEnd | null> => {
    const steps = stepsUnderWay(plan, open.record())
    for (const step of steps) {
        const record = open.record()
        if (offWay(plan, record) !== null && !leftOpen(stepRecordOf(record, step.id))) {
            // of a way that is to be left only a step that was cut runs again: it may still have to give back what it took
            if (steps.some(({ id }) => leftOpen(stepRecordOf(record, id)))) continue
            return { outcome: "failed", step: step.id }
        }
        const end = open.signal.aborted ? "stopped" : await takeStep({ step, run: open, voice, words: parts.wording, clock: parts.clock, timer: parts.timer })
        if (end !== "done") return { outcome: end, step: step.id }
    }
    return null
}

/** Takes the steps in order, and those of a way back once one has failed for good. */
const pass = async (parts: RunParts, plan: AnyRunPlan, open: OpenRun, voice: RunVoice): Promise<PassEnd> => {
    for (;;) {
        const stood = await takeInOrder(parts, plan, open, voice)
        const { way } = open.record()
        if (stood !== null && stood.outcome !== "failed") return stood
        if (way !== null) {
            const off = offWay(plan, open.record())
            if (off === null) return stood === null ? { outcome: "rolled-back", step: way.failed } : { outcome: "rollback-failed", step: stood.step }
            await open.change({ way: off.way, steps: off.steps })
            return { outcome: "failed", step: way.failed }
        }
        if (stood === null) return { outcome: "ok", step: null }
        const back = wayBackOf(plan, open.record())
        if (back === null || stood.step === null) return stood
        await open.change({ way: { after: back.after, failed: stood.step } })
        voice.tell({ type: "back", failed: stood.step })
    }
}

/** A cleanup that fails must not hide how the run ended; the next run cleans up again before it does anything. */
const cleaned = async (parts: RunParts, plan: AnyRunPlan, open: OpenRun, voice: RunVoice): Promise<void> => {
    try {
        await plan.cleanup?.(open.context(1))
    } catch (error) {
        voice.tell({ type: "line", level: "warn", text: parts.wording.fault(error, null).wrong })
    }
}

/** Removes the private folder of a run. One that stays may hold a secret, so a person is told; it hides neither an error nor how the run ended. */
const folderRemoved = async ({ journal, wording }: RunParts, id: string, tell: (warning: EventText) => void): Promise<void> => {
    try {
        await journal.removeFolder(id)
    } catch (error) {
        tell(wording.fault(error, null).wrong)
    }
}

/** Ends the runs whose change another one has taken the place of. Nothing asks them any more, so a word that cannot be written does not hide how the run ended. */
const behindEnded = async ({ journal, wording }: RunParts, record: RunRecord, tell: (warning: EventText) => void): Promise<void> => {
    if (!record.covered) return
    try {
        for (const run of await allBehind(journal, record)) if (!run.over) await journal.write({ ...run, over: true, held: false })
    } catch (error) {
        tell(wording.fault(error, null).wrong)
    }
}

/** Walks the steps to the end of the run and writes down how it ended. */
const walk = async (parts: RunParts, taken: TakenRun): Promise<number> => {
    const { plan, record, view, checked } = taken
    const { journal, processes, holder, secrets, clock, wording } = parts
    const voice = voiceOf(parts, record.id, view)
    const stop = new AbortController()
    const unlisten = processes.onStop(() => {
        stop.abort()
    })
    holder.hold(record.id)
    try {
        const folder = await journal.freshFolder(record.id)
        const open = openRun({ plan, record, folder, signal: stop.signal, checked, voice, journal, secrets, words: wording })
        const resumed = record.steps.length > 0
        await open.change({ endedAt: null, outcome: null })
        voice.tell({ type: "run", state: resumed ? "resumed" : "started", verb: plan.verb, steps: wording.steps(plan) })
        if (resumed) await cleaned(parts, plan, open, voice)
        const end = await pass(parts, plan, open, voice)
        await cleaned(parts, plan, open, voice)
        const last = open.record()
        // only a run that made such a change itself, and ended well, has done away with what stood behind it
        await open.change({ endedAt: clock.now().toISOString(), outcome: end.outcome, over: isOver(end.outcome), behind: end.outcome === "ok" && last.covered ? null : last.behind })
        if (end.outcome === "ok")
            await behindEnded(parts, last, (text) => {
                voice.tell({ type: "line", level: "warn", text })
            })
        const exit = exitCodeOf(end.outcome)
        voice.tell({ type: "run", state: "ended", verb: plan.verb, outcome: end.outcome, exit, step: end.step, values: { ...open.record().values } })
        return exit
    } finally {
        unlisten()
        await folderRemoved(parts, record.id, (text) => {
            voice.tell({ type: "line", level: "warn", text })
        })
        await voice.settled()
    }
}

/** Waits until the programs of a killed run have ended; one that does not end in time refuses the run. */
const untilGone = async (parts: RunParts, children: readonly MachineProcess[], view: RunView): Promise<void> => {
    const running = (): MachineProcess | undefined => children.find((child) => parts.processes.alive(child))
    const first = running()
    if (first === undefined) return
    const text = parts.wording.of("steps.waitingChild", { pid: first.pid })
    showerOf(parts, view)(dated(parts.clock, null, { type: "line", level: "say", text }))
    for (let left = parts.childWaitMs; ; left -= CHILD_LOOK_MS) {
        const child = running()
        if (child === undefined) return
        if (left <= 0) throw new StepsError({ code: STEPS_ERROR_CODES.ChildBusy, params: { pid: child.pid } })
        await waited(parts.timer, CHILD_LOOK_MS)
    }
}

/** The moment as the front of an id: `20260102-030405000`. */
const stampOf = (moment: Date): string => moment.toISOString().slice(0, 23).replaceAll(/[-:.]/gu, "").replace("T", "-")

const STAMP = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(\d{3})/u

/** The front of an id one moment after this one. */
const stampAfter = (id: string): string | null => {
    const moment = Date.parse(id.replace(STAMP, "$1-$2-$3T$4:$5:$6.$7Z").slice(0, 24))
    return Number.isNaN(moment) ? null : stampOf(new Date(moment + 1))
}

/** A new run, with an id above every other: the newest run is the one a machine is held by, and a clock can be set back. */
const newRecord = async (parts: RunParts, verb: string, input: object, behind: string | null): Promise<RunRecord> => {
    const now = parts.clock.now()
    const [newest] = await parts.journal.ids()
    const own = stampOf(now)
    const stamp = newest === undefined || own > newest.slice(0, own.length) ? own : (stampAfter(newest) ?? own)
    const id = `${stamp}-${parts.ids.next().slice(0, 4)}`
    return { v: 1, id, verb, version: parts.version, input, values: {}, startedAt: now.toISOString(), endedAt: null, outcome: null, over: false, held: false, behind, covered: false, way: null, steps: [] }
}

/** The run in the hands of this version of the program; refuses one whose steps it does not have. */
const fitting = ({ version }: RunParts, plan: AnyRunPlan | undefined, record: RunRecord): { readonly plan: AnyRunPlan; readonly record: RunRecord } => {
    if (plan === undefined || !fits(plan, record)) throw new StepsError({ code: STEPS_ERROR_CODES.PlanChanged, params: { run: record.id, version: record.version, current: version } })
    return { plan, record: { ...record, version } }
}

const planFor = (plans: readonly AnyRunPlan[], { verb }: RunRecord): AnyRunPlan | undefined => plans.find((plan) => plan.verb === verb)

/** The cleanup of a run that was killed and so never came to it; done when its plan is known. */
const cleanedLate = async (parts: RunParts, record: RunRecord, plans: readonly AnyRunPlan[], view: RunView): Promise<void> => {
    const { journal, secrets, wording } = parts
    const plan = planFor(plans, record)
    if (record.outcome !== null || plan?.cleanup === undefined) return
    const voice = voiceOf(parts, record.id, view)
    const folder = await journal.freshFolder(record.id)
    const open = openRun({ plan, record, folder, signal: new AbortController().signal, checked: false, voice, journal, secrets, words: wording })
    await cleaned(parts, plan, open, voice)
    await voice.settled()
}

/** Ends an open run that gives way to another one. What stands behind it stays, unless its own change has taken that place. */
const giveWay = async (parts: RunParts, record: RunRecord, plans: readonly AnyRunPlan[], view: RunView): Promise<void> => {
    await cleanedLate(parts, record, plans, view)
    await parts.journal.write({ ...record, over: true, held: false, behind: record.covered ? null : record.behind })
    await behindEnded(parts, record, (text) => {
        showerOf(parts, view)(dated(parts.clock, null, { type: "line", level: "warn", text }))
    })
}

const refusedBy = ({ id, verb }: RunRecord): StepsError => new StepsError({ code: STEPS_ERROR_CODES.RunOpen, params: { run: id, verb } })

/**
 * The run to go on with for a verb that is started: the open one that was asked for the same, else a new one. A run that its plan alone holds the machine for lets
 * its own verb try something else, which does the same work whole, for what it hangs on may never work. It is not ended for that: the new run names it as the one
 * behind it from its first word on, so whatever becomes of the new one, the machine stays held.
 */
const runFor = async <Input extends object>(parts: RunParts, plan: AnyRunPlan, request: StartRunRequest<Input>): Promise<RunRecord> => {
    const { verb } = plan
    const plans = [plan, ...request.plans]
    const asked = (run: RunRecord): boolean => run.verb === verb && canonicalJson(run.input) === canonicalJson(request.input)
    const current = await currentRun(parts.journal)
    if (current === null) return newRecord(parts, verb, request.input, null)
    if (asked(current)) return fitting(parts, plan, current).record
    const holding = await holdingRun(parts.journal, current)
    if (holding !== null && (holding.verb !== verb || !fits(plan, holding) || mustEndItself(plan, holding))) throw refusedBy(holding)
    if (holding?.id === current.id) await cleanedLate(parts, current, plans, request)
    else await giveWay(parts, current, plans, request)
    if (holding !== null && asked(holding)) return fitting(parts, plan, holding).record
    return newRecord(parts, verb, request.input, holding?.id ?? null)
}

/** Refuses a run that cannot be gone on with: there is none, it is unknown, or it is over, also when another one's change has taken the place of its own. */
const notOpen = async ({ journal }: RunParts, run: string | null): Promise<StepsError> => {
    const found = run === null ? await newestRun(journal) : await journal.read(run)
    if (found !== null) return new StepsError({ code: STEPS_ERROR_CODES.RunOver, params: { run: found.id } })
    return new StepsError(run === null ? { code: STEPS_ERROR_CODES.RunNone } : { code: STEPS_ERROR_CODES.RunUnknown, params: { run } })
}

const resumedRun = async (parts: RunParts, plans: readonly AnyRunPlan[], request: ResumeRunRequest): Promise<TakenRun> => {
    const current = await currentRun(parts.journal)
    const holding = current === null ? null : await holdingRun(parts.journal, current)
    const open = request.run === null ? current : ([current, holding].find((run) => run?.id === request.run) ?? null)
    if (current === null || open === null) throw await notOpen(parts, request.run)
    const { plan, record: own } = fitting(parts, planFor(plans, open), open)
    const record = request.from === null ? own : redoFrom(plan, own, request.from)
    if (record === null) {
        const steps = stepsUnderWay(plan, own).map((step) => step.id)
        throw new StepsError({ code: STEPS_ERROR_CODES.StepUnknown, params: { step: request.from ?? "", steps: steps.join(", ") } })
    }
    if (open.id !== current.id) await giveWay(parts, current, plans, request)
    return { plan, record, view: request, checked: request.checked, detach: request.detach }
}

/** Ends the run a person names and all behind it, the oldest first, so a cut in between leaves the machine held. */
const released = async (parts: RunParts, plans: readonly AnyRunPlan[], request: ReleaseRequest): Promise<number> => {
    const { journal, wording, clock } = parts
    const current = await currentRun(journal)
    const holding = current === null ? null : await holdingRun(journal, current)
    if (current === null || holding === null) throw await notOpen(parts, request.run)
    if (holding.id !== request.run || mustEndItself(fitting(parts, planFor(plans, holding), holding).plan, holding)) throw refusedBy(holding)
    for (const run of [current, ...(await allBehind(journal, current))].reverse()) if (!run.over) await giveWay(parts, run, plans, request)
    showerOf(parts, request)(dated(clock, null, { type: "line", level: "say", text: wording.of("steps.released", { run: holding.id }) }))
    return 0
}

/** Removes the runs that are more than are kept, but none that stands behind this one, and the private folder of every other run but this one: a kill leaves it behind with what a step put there. */
const swept = async (parts: RunParts, { id }: RunRecord, view: RunView): Promise<void> => {
    const { journal, keepRuns, clock, wording } = parts
    const show = showerOf(parts, view)
    const warn = (text: EventText): void => {
        show(dated(clock, null, { type: "line", level: "warn", text }))
    }
    const ids = await journal.ids()
    for (const other of ids) if (other !== id) await folderRemoved(parts, other, warn)
    const newest = await newestRun(journal)
    const needed = new Set(newest === null ? [] : [newest, ...(await allBehind(journal, newest))].map((run) => run.id))
    for (const old of ids.slice(keepRuns).filter((one) => one !== id && !needed.has(one))) {
        try {
            await journal.remove(old)
        } catch (error) {
            warn(wording.fault(error, null).wrong)
        }
    }
}

/** The engine over its parts. */
export const stepRuns = (parts: RunParts): StepRuns => {
    const { journal, lock, processes, holder, secrets, wording } = parts

    /** Does the work while this program alone holds the machine, once the programs of a killed run have ended. */
    const holding = async (view: RunView, work: (letGo: () => Promise<void>) => Promise<number>): Promise<number> => {
        try {
            const release = await lock.take()
            const last = lock.holder()
            if (release === null) throw new StepsError({ code: STEPS_ERROR_CODES.RunBusy, params: { pid: last?.self.pid ?? 0 } })
            const free = { done: false }
            const letGo = async (): Promise<void> => {
                if (free.done) return
                free.done = true
                holder.letGo()
                await release()
            }
            try {
                // the word of the killed holder stays until its programs are gone: a kill of this program in the wait must not lose them
                await untilGone(parts, last?.children ?? [], view)
                holder.hold(null)
                return await work(letGo)
            } finally {
                await letGo()
            }
        } catch (error) {
            const fault = refusalOf(wording, error)
            if (fault === null) throw error
            showerOf(parts, view)(dated(parts.clock, null, { type: "refused", fault }))
            return REFUSED_EXIT
        }
    }

    /** Takes the run, here or in a program of its own. */
    const run = (view: RunView, choose: () => Promise<TakenRun>): Promise<number> =>
        holding(view, async (letGo) => {
            const taken = await choose()
            await journal.write(taken.record)
            await swept(parts, taken.record, view)
            if (!taken.detach) return walk(parts, taken)
            const voice = voiceOf(parts, taken.record.id, view)
            voice.tell({ type: "line", level: "say", text: wording.of("steps.detached", { run: taken.record.id }) })
            await voice.settled()
            // the program that goes on takes the machine itself, so it must be free before that one is started
            await letGo()
            await processes.startDetached(["resume", "--run", taken.record.id, ...(taken.checked ? ["--checked"] : [])])
            return 0
        })

    return {
        start: (plan, request) => {
            const faults = planFaults(plan)
            if (faults.length > 0) return Promise.reject(new StepsError({ code: STEPS_ERROR_CODES.PlanInvalid, params: { reason: faults.join("; ") } }))
            if (holdsBytes(request.input)) return Promise.reject(new StepsError({ code: STEPS_ERROR_CODES.ValueBytes, params: { key: "input" } }))
            if (secrets.holds(request.input)) return Promise.reject(new StepsError({ code: STEPS_ERROR_CODES.ValueSecret, params: { key: "input" } }))
            return run(request, async () => ({
                plan,
                record: await runFor(parts, plan, request),
                view: request,
                checked: false,
                detach: request.detach,
            }))
        },
        resume: (plans, request) => run(request, () => resumedRun(parts, plans, request)),
        release: (plans, request) => holding(request, () => released(parts, plans, request)),
    }
}
