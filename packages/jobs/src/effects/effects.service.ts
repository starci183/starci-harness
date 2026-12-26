import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import type { EntityManager } from "typeorm"
import { callFunction } from "../database.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobsHost } from "../host.ts"
import type { RevealedSecret } from "../queue/index.ts"
import type { JobsStore } from "../schema-version.ts"
import { isEffectKey } from "./effect-key.ts"
import type { ConfirmedCall, EffectCall, Effects, JobEffectDeclaration } from "./effects.port.ts"
import { isNotMade } from "./not-made.ts"
import { OutsideAnswer } from "./outside-answer.ts"

type AnyCall<T> = EffectCall<T> | ConfirmedCall<T>

/** What `job_effect_begin` answers: the intent is new, its result is kept, or its outcome was lost. */
interface BeginRow<T> {
    readonly state: "new" | "settled" | "unknown"
    readonly result: T
    readonly sealed: string | null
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
        const [begun] = await callFunction<BeginRow<T>>(this.#store.manager, this.#store.schema, "job_effect_begin", [key, effect.name, effect.settle, this.#host.clock.now()])
        if (begun?.state === "settled") return begun.sealed === null ? begun.result : (JSON.parse(this.#unseal(key, begun.sealed)) as T)
        if (begun?.state === "unknown") {
            if (effect.settle === "person") throw new JobsError({ code: JOBS_ERROR_CODES.EffectOutcomeUnknown, params: { key } })
            const found = effect.settle === "confirm" ? await call.confirm?.() : null
            if (found !== null && found !== undefined) return this.#settle(key, found, call)
        }
        return this.#act(key, effect, call)
    }

    async settleIn(tx: EntityManager, key: string, result: unknown): Promise<void> {
        if (!isEffectKey(key)) throw new JobsError({ code: JOBS_ERROR_CODES.EffectKeyInvalid, params: { key } })
        await callFunction(tx, this.#store.schema, "job_effect_settle", [key, JSON.stringify(result ?? null), null, this.#host.clock.now()])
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
    async #act<T>(key: string, effect: JobEffectDeclaration, call: AnyCall<T>): Promise<T> {
        let result: T
        try {
            const answer = await call.act()
            result = answer instanceof OutsideAnswer ? answer.value : answer
        } catch (cause) {
            if (effect.settle !== "confirm" && isNotMade(cause)) await callFunction(this.#store.manager, this.#store.schema, "job_effect_release", [key])
            else if (effect.settle === "person") throw new JobsError({ code: JOBS_ERROR_CODES.EffectOutcomeUnknown, params: { key }, cause })
            throw cause
        }
        try {
            return await this.#settle(key, result, call)
        } catch (cause) {
            // the act was made and its answer is lost with this start: nothing may take the error of the database for one of the act
            throw effect.settle === "person" ? new JobsError({ code: JOBS_ERROR_CODES.EffectOutcomeUnknown, params: { key }, cause }) : cause
        }
    }

    async #settle<T>(key: string, result: T, call: AnyCall<T>): Promise<T> {
        const text = JSON.stringify(result ?? null)
        const [plain, sealed] = call.secret === true ? ["null", this.#seal(key, text)] : [text, null]
        await callFunction(this.#store.manager, this.#store.schema, "job_effect_settle", [key, plain, sealed, this.#host.clock.now()])
        return result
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
