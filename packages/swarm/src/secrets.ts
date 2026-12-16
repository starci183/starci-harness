import { randomBytes } from "node:crypto"
import { invalid } from "./errors.ts"
import { LABEL_PREFIX } from "./spec.ts"
import type { SwarmSecretRef } from "./spec.ts"
import type { EngineClient } from "./engine/client.ts"
import type { SecretInput, SwarmSettings } from "./swarm.options.ts"
import { revealed } from "./swarm.options.ts"

/** A secret value: text, a holder that reveals it, or bytes. */
export type SwarmSecretValue = SecretInput | Uint8Array

/** The label a versioned secret carries: the name `put` was called with. */
export const SECRET_FAMILY_LABEL = `${LABEL_PREFIX}secret`
/** The largest secret Swarm stores: 500 KiB (swarmkit `MaxSecretSize`, the v1.44 reference of `SecretSpec.Data`). */
export const MAX_SECRET_BYTES = 500 * 1024

const FAMILY = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/u
const SECRET_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,62}[A-Za-z0-9])?$/u

const bytesOf = (value: SwarmSecretValue): Uint8Array => (value instanceof Uint8Array ? value : new TextEncoder().encode(revealed(value)))

/**
 * Swarm secrets. A Swarm secret cannot be changed after it is created (only its labels can), so `put` always creates a
 * new version named `<name>-v<time>-<random>`; a service moves to it with `SwarmServices.rotateSecret`, and the old
 * version is removed once no service uses it. The value is sent once, base64-encoded in the create body, and is never
 * returned, logged or put in an error.
 */
export class SwarmSecrets {
    readonly #engine: EngineClient
    readonly #options: SwarmSettings

    constructor(engine: EngineClient, options: SwarmSettings) {
        this.#engine = engine
        this.#options = options
    }

    /** Creates a new version of the secret `name` (letters, digits, `.`, `_`, `-`; 1 to 40) holding `value` (1 byte to 500 KiB). */
    async put(name: string, value: SwarmSecretValue): Promise<SwarmSecretRef> {
        this.#engine.ensureOn()
        if (!FAMILY.test(name)) throw invalid("name", "letters, digits, '.', '_' and '-', 1 to 40, starting with a letter or digit")
        const bytes = bytesOf(value)
        if (bytes.byteLength === 0 || bytes.byteLength > MAX_SECRET_BYTES) throw invalid("value", "1 byte to 500 KiB")
        const suffix = this.#options.nameSuffix?.() ?? randomBytes(4).toString("hex")
        const versioned = `${name}-v${this.#options.clock.now().getTime().toString(36)}-${suffix}`
        if (!SECRET_NAME.test(versioned)) throw invalid("nameSuffix", "letters and digits")
        const id = await this.#engine.createSecret({ Name: versioned, Labels: { [SECRET_FAMILY_LABEL]: name }, Data: Buffer.from(bytes).toString("base64") })
        return { id, name: versioned }
    }

    /** Removes the secret with this exact versioned name or ID. Answers false when there is none; SWARM_CONFLICT while a service uses it. */
    async remove(nameOrId: string): Promise<boolean> {
        this.#engine.ensureOn()
        if (!SECRET_NAME.test(nameOrId)) throw invalid("name", "a secret name or ID")
        const found = (await this.#engine.listSecrets({ name: [nameOrId] })).find((secret) => secret.Spec.Name === nameOrId)
            ?? (await this.#engine.listSecrets({ id: [nameOrId] })).find((secret) => secret.ID === nameOrId)
        if (found === undefined) return false
        await this.#engine.removeSecret(found.ID)
        return true
    }
}
