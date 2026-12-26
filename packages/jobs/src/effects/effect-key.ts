/** The key of one act of a job, `<jobId>:<step>[:<part>]`: the same on every start and after every resume. Only `JobClaims.effectKey` makes one. */
export type EffectKey = string & {
    /** The brand that keeps a plain string from passing; it never exists at run time. */
    readonly __effectKey: unique symbol
}

/**
 * The key the other side is to know an act by. It is the same for every try of a round, so that a request which comes twice is one; a job that was handed back announces its refused and unmade acts in a new
 * round, for under the old key the other side may answer with the old refusal. No part of a key is empty, so no key of an act reads like it.
 */
export const outsideKeyOf = (key: string, round: number): string => (round === 0 ? key : `${key}::${String(round)}`)

const EFFECT_KEY = /^[^:]+:[^:]+(?::[^:]+)?$/u

/** True when the text has the shape of an effect key. */
export const isEffectKey = (text: string): text is EffectKey => EFFECT_KEY.test(text)
