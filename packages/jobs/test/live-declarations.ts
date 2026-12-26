import { definitionOf } from "./jobs-declarations.ts"

const textOf = (payload: object, key: string): string => {
    const value: unknown = Reflect.get(payload, key)
    if (typeof value !== "string") throw new Error(`the payload has no ${key}`)
    return value
}

/** A job whose payload says who may follow it. */
export const FOLLOWED = definitionOf("followed", { progress: { topic: (payload) => ({ principalId: textOf(payload, "owner"), root: textOf(payload, "root") }) } })

/** One a person has to start again, and whose act may be lost. */
export const PERSONAL = definitionOf("personal", {
    resume: "person", effects: [{ name: "send", settle: "person" }], progress: { topic: (payload) => ({ principalId: textOf(payload, "owner"), root: textOf(payload, "root") }) },
})
