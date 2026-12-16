import { PatchStrategy, setHeaderOptions } from "@kubernetes/client-node"
import { invalidSpec, mapApiFailure } from "./errors.ts"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import type { KubernetesSettings } from "./kubernetes.options.ts"
import { requireDnsSubdomain, requireSecretKey } from "./policy.ts"

/** A value, or a holder that reveals it on demand (the app's `Secret`), so a value never travels as a bare field. */
export type SecretInput = string | { reveal(): string }

/** The keys and values one `upsertKeys` writes. */
export type SecretValues = Readonly<Record<string, SecretInput>>

/** The merge patch of a Secret's `data`: a base64 value writes a key, null removes it. */
export interface SecretDataPatch {
    readonly data: Readonly<Record<string, string | null>>
}

/** The most bytes one patch may carry in values, as the API limits a whole Secret. */
export const MAX_SECRET_BYTES = 1_048_576

const revealed = (value: SecretInput): string => (typeof value === "string" ? value : value.reveal())

/** The patch that writes keys: each value base64-encoded under `data`, every key checked, the whole within 1 MiB. */
export const upsertPatchOf = (values: SecretValues): SecretDataPatch => {
    const entries = Object.entries(values)
    if (entries.length === 0) throw invalidSpec("upsertKeys needs at least one key", { field: "values" })
    let bytes = 0
    const data: Record<string, string> = {}
    for (const [key, value] of entries) {
        const encoded = Buffer.from(revealed(value), "utf8").toString("base64")
        bytes += key.length + encoded.length
        data[requireSecretKey(key)] = encoded
    }
    if (bytes > MAX_SECRET_BYTES) throw invalidSpec("the values exceed 1 MiB", { field: "values" })
    return { data }
}

/** The patch that removes keys: each key set to null under `data`. */
export const removePatchOf = (keys: readonly string[]): SecretDataPatch => {
    if (keys.length === 0) throw invalidSpec("removeKeys needs at least one key", { field: "keys" })
    return { data: Object.fromEntries(keys.map((key) => [requireSecretKey(key), null])) }
}

/**
 * Keys of an existing Secret (a chart object; the package never creates one) written and removed by JSON merge patch, so the other keys
 * stay as they are. A value is never logged, returned or kept in an error: a failure carries the code, the status, the Secret's name and
 * the keys' count, and neither the API's words nor the cause.
 */
export class KubernetesSecrets {
    readonly #apis: KubernetesApis
    readonly #settings: KubernetesSettings

    constructor(apis: KubernetesApis, settings: KubernetesSettings) {
        this.#apis = apis
        this.#settings = settings
    }

    /** Writes the keys (adding or replacing each), leaving the Secret's other keys untouched. */
    async upsertKeys(secretName: string, values: SecretValues): Promise<void> {
        requireDnsSubdomain("secretName", secretName)
        await this.#patch("secrets.upsert", secretName, upsertPatchOf(values))
    }

    /** Removes the keys; a key the Secret does not hold is no error. */
    async removeKeys(secretName: string, keys: readonly string[]): Promise<void> {
        requireDnsSubdomain("secretName", secretName)
        await this.#patch("secrets.remove", secretName, removePatchOf(keys))
    }

    async #patch(operation: string, name: string, body: SecretDataPatch): Promise<void> {
        const namespace = this.#settings.namespace
        try {
            await withDeadline(
                this.#apis.core.patchNamespacedSecret({ name, namespace, body }, setHeaderOptions("Content-Type", PatchStrategy.MergePatch)),
                this.#settings.requestTimeoutMs,
                operation,
            )
        } catch (error) {
            throw mapApiFailure(error, { operation, sensitive: true, context: { namespace, name, keys: Object.keys(body.data).length } })
        }
    }
}
