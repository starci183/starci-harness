import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import { isFencedOut, JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobsHost } from "../host.ts"
import type { RevealedSecret } from "../queue/index.ts"
import type { JobsStore } from "../schema-version.ts"
import { beginAct, tokenFor } from "../jobs/claim.scope.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import { isEffectKey, outsideKeyOf } from "./effect-key.ts"
import type { ConfirmedCall, EffectCall, Effects, JobEffectDeclaration } from "./effects.port.ts"
import { isNotMade } from "./not-made.ts"
import { OutsideAnswer } from "./outside-answer.ts"

type AnyCall<T> = EffectCall<T> | ConfirmedCall<T>

/** What `job_effect_open` answers: the intent is new, its result is kept, its outcome was lost, or the job is no longer this worker's. `said`: only a person's word is kept, and no result. */
interface BeginRow<T> {
    readonly state: "new" | "settled" | "unknown" | "outdated"
    readonly result: T
    readonly sealed: string | null
    readonly round: number
    readonly said: boolean
}

const jobIdOf = (key: string): string => key.split(":", 1)[0] ?? ""

/** The token the call holds for the job of the act; null for an act made outside of its processor, which nobody can call outdated. */
const tokenOf = (key: string): number | null => tokenFor(jobIdOf(key))

const outdated = (key: string): JobsError => new JobsError({ code: JOBS_ERROR_CODES.FencedOut, params: { jobId: jobIdOf(key), token: tokenOf(key) ?? 0 } })

/** The act of one round. */
interface ActRound {
    readonly key: string
    readonly round: number
    /** Says that this start has not made the act after all. */
    readonly takeBack: () => void
}

const CIPHER = "aes-256-gcm"
const KEY_BYTES = 32
const IV_BYTES = 12
const TAG_BYTES = 16

/** True when `cause` says that nobody knows whether an act of a `person` effect was made: its answer was lost, now or on an earlier start. */
export const isActLostError = (cause: unknown): boolean => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.EffectOutcomeUnknown

/** Keeps the intent of every outside act on the connection of the jobs, outside the transactions of its caller: a crash between the act and its result leaves the intent, which the declaration settles. */
export class EffectsService implements Effects {
    readonly #store: JobsStore
    readonly #host: JobsHost
    readonly #sealing: RevealedSecret | undefined

    constructor(store: JobsStore, host: JobsHost, sealing?: RevealedSecret) {
        this.#store = store
        this.#host = host
        this.#sealing = sealing
    }

    once<T>(key: string, effect: JobEffectDeclaration, call: EffectCall<T>): Promise<T>
    once<T>(key: string, effect: JobEffectDeclaration & { readonly settle: "confirm" }, call: ConfirmedCall<T>): Promise<T>
    async once<T>(key: string, effect: JobEffectDeclaration, call: AnyCall<T>): Promise<T> {
        this.#check(key, effect, call)
        const takeBack = beginAct(key)
        const [begun] = await callFunction<BeginRow<T>>(this.#store.manager, this.#store.schema, "job_effect_open", [key, effect.name, effect.settle, tokenOf(key), this.#host.clock.now()])
        if (begun === undefined || begun.state === "outdated") throw outdated(key)
        const at: ActRound = { key, round: begun.round, takeBack }
        if (begun.said || begun.state === "settled") takeBack()
        if (begun.said) return (call.made?.() ?? null) as T
        if (begun.state === "settled") return begun.sealed === null ? begun.result : (JSON.parse(this.#unseal(key, begun.sealed)) as T)
        if (begun.state === "unknown") {
            if (effect.settle === "person") throw new JobsError({ code: JOBS_ERROR_CODES.EffectOutcomeUnknown, params: { key } })
            const found = effect.settle === "confirm" ? await call.confirm?.() : null
            if (found !== null && found !== undefined) {
                takeBack()
                return this.#settle(at, found, call)
            }
        }
        return this.#act(at, effect, call)
    }

    async settleIn(tx: EntityManager, key: string, result: unknown): Promise<void> {
        if (!isEffectKey(key)) throw new JobsError({ code: JOBS_ERROR_CODES.EffectKeyInvalid, params: { key } })
        const kept = await callFunction(tx, this.#store.schema, "job_effect_keep", [key, null, JSON.stringify(result ?? null), null, this.#host.clock.now(), tokenOf(key)])
        if (kept.length === 0) throw outdated(key)
    }

    /** What is wrong with the call is told before anything is written or acted. */
    #check<T>(key: string, effect: JobEffectDeclaration, call: AnyCall<T>): void {
        if (!isEffectKey(key)) throw new JobsError({ code: JOBS_ERROR_CODES.EffectKeyInvalid, params: { key } })
        if (effect.settle === "confirm" && call.confirm === undefined) throw new JobsError({ code: JOBS_ERROR_CODES.EffectConfirmMissing, params: { key } })
        if (call.secret === true) this.#sealingKey(key)
    }

    /**
     * A failure that says that the act was not made takes the intent back; any other leaves it, and the next start settles it as declared. Where only a person may settle it no next start can,
     * and the job is told at once. The intent of an act that can be looked up stays in any case: the proof may be that of a later call than the one that got through, and the read tells.
     */
    async #act<T>(at: ActRound, effect: JobEffectDeclaration, call: AnyCall<T>): Promise<T> {
        const { key, round, takeBack } = at
        let result: T
        try {
            const answer = await call.act(outsideKeyOf(key, round))
            result = answer instanceof OutsideAnswer ? answer.value : answer
        } catch (cause) {
            if (isNotMade(cause)) takeBack()
            if (effect.settle !== "confirm" && isNotMade(cause)) await callFunction(this.#store.manager, this.#store.schema, "job_effect_undo", [key, round, tokenOf(key)])
            else if (effect.settle === "person") throw new JobsError({ code: JOBS_ERROR_CODES.EffectOutcomeUnknown, params: { key }, cause })
            throw cause
        }
        try {
            return await this.#settle(at, result, call)
        } catch (cause) {
            if (isFencedOut(cause)) throw cause
            // the act was made and its answer is lost with this start: nothing may take the error of the database for one of the act
            throw effect.settle === "person" ? new JobsError({ code: JOBS_ERROR_CODES.EffectOutcomeUnknown, params: { key }, cause }) : cause
        }
    }

    async #settle<T>({ key, round }: ActRound, result: T, call: AnyCall<T>): Promise<T> {
        const text = JSON.stringify(result ?? null)
        const [plain, sealed] = call.secret === true ? ["null", this.#seal(key, text)] : [text, null]
        const kept = await callFunction(this.#store.manager, this.#store.schema, "job_effect_keep", [key, round, plain, sealed, this.#host.clock.now(), tokenOf(key)])
        if (kept.length > 0) return result
        // the job changed hands, a person spoke, or a different answer is already kept
        this.#host.logger.warn(JOBS_LOG_EVENTS.ActAnsweredLate, { key, round })
        throw outdated(key)
    }

    #sealingKey(key: string): Buffer {
        const bytes = Buffer.from(this.#sealing?.reveal() ?? "", "base64")
        if (bytes.length !== KEY_BYTES) throw new JobsError({ code: JOBS_ERROR_CODES.EffectSealingKey, params: { key } })
        return bytes
    }

    #seal(key: string, text: string): string {
        const iv = randomBytes(IV_BYTES)
        const cipher = createCipheriv(CIPHER, this.#sealingKey(key), iv)
        const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()])
        return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")
    }

    /** The text `once` sealed under this key: a seal that opens proves that nothing else wrote it. */
    #unseal(key: string, sealed: string): string {
        const raw = Buffer.from(sealed, "base64")
        const decipher = createDecipheriv(CIPHER, this.#sealingKey(key), raw.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES })
        decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
        return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8")
    }
}
