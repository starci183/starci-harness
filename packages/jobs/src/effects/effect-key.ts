/** The key of one act of a job, `<jobId>:<step>[:<part>]`: the same on every start and after every resume. Only `JobClaims.effectKey` makes one. */
export type EffectKey = string & {
    /** The brand that keeps a plain string from passing; it never exists at run time. */
    readonly __effectKey: unique symbol
}

const EFFECT_KEY = /^[^:]+:[^:]+(?::[^:]+)?$/u

/** True when the text has the shape of an effect key. */
export const isEffectKey = (text: string): text is EffectKey => EFFECT_KEY.test(text)
