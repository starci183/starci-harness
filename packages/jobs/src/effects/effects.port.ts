import type { EntityManager } from "typeorm"
import type { OutsideAnswer } from "./outside-answer.ts"

/** How an act whose outcome was lost (an intent with no result) is settled. */
export interface JobEffectDeclaration {
    /** The name of the effect inside its job. */
    readonly name: string
    /** `repeatable`: act again under the same key. `confirm`: a read tells whether the act happened. `person`: the job parks, and only a person decides to act again. */
    readonly settle: "repeatable" | "confirm" | "person"
}

/** The act, and the read that confirms a lost one. */
export interface EffectCall<T> {
    /** Acts outside the database and answers what `outsideCall` gave for the one request, or `outsideWork` for an operation with layers of its own. `key` is for the other side, as its idempotency key or the id of a message: it stays over the tries of a job, and is a new one after the job was handed back if the act was refused or a person said that it was not made. It stays the same after that too for a `confirm` act, and for a `repeatable` one of which an earlier try may have been made. */
    readonly act: (key: string) => Promise<OutsideAnswer<T>>
    /** For `confirm`: answers the result when the act happened, or null when it did not, so it is made. */
    readonly confirm?: () => Promise<T | null>
    /** For `person`: what the act answers when a person said that it was made, for its own answer was lost; absent: null. */
    readonly made?: () => T
    /** True when the result is a secret: it is kept sealed, never as plain text. */
    readonly secret?: boolean
}

/** The act of an effect declared `confirm`, which may make several requests: whatever its failure says, the read tells what became of it. */
export interface ConfirmedCall<T> extends Omit<EffectCall<T>, "act" | "confirm"> {
    readonly act: (key: string) => Promise<T>
    readonly confirm: () => Promise<T | null>
}

/** What the error of an integration says of the act it failed in: `true` when it was surely not made, `false` when it may have been. */
export interface ActFailure {
    readonly notMade: boolean
}

/** The one door of an act outside the database. */
export interface Effects {
    /**
     * Commits an intent under `key` (`JobClaims.effectKey`), acts, and keeps the result. A key that has its result answers it without acting. An intent with no result is an act whose outcome
     * was lost: it is settled as the declaration says. An act that throws has lost its outcome as well, and so has one whose result could not be written. Only when its error SAYS that nothing was
     * made, by `notMade: true` on it or on one of its causes, is the intent of a `repeatable` and of a `person` act taken back: `outsideCall` says it for the request (inside `outsideWork` as well), `beforeActing` for what comes before it,
     * `notMade` for what the integration knows. A `confirm` act is looked up by the next start in any case. A `person` act is therefore ONE call: a second call that is refused says nothing of the first. One that must do more says `notMade: false` once something has left.
     */
    once<T>(key: string, effect: JobEffectDeclaration, call: EffectCall<T>): Promise<T>
    /** The same for an effect whose type says that it is a `confirm` one: its act answers the result as it is. */
    once<T>(key: string, effect: JobEffectDeclaration & { readonly settle: "confirm" }, call: ConfirmedCall<T>): Promise<T>
    /** Keeps a non-secret answer to an open intent in the caller’s transaction. A missing intent, conflicting answer, person’s word or lost claim aborts the write. */
    settleIn(tx: EntityManager, key: string, result: unknown): Promise<void>
}

/** The key of the phantom member `OutsideReads` carries; never set. */
declare const OUTSIDE_READS: unique symbol

/** What a port names as its outside READS, which need no intent: `extends OutsideReads<"member" | ...>`; every other member is an act. */
export interface OutsideReads<Member extends string> {
    readonly [OUTSIDE_READS]?: Member
}
