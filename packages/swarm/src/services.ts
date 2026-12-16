import { SWARM_ERROR_CODES, SwarmError, invalid, isSwarmError } from "./errors.ts"
import type { SwarmSecretRef } from "./spec.ts"
import type { EngineClient } from "./engine/client.ts"
import type { EngineJson, EngineJsonObject } from "./engine/types.ts"
import type { SwarmSettings } from "./swarm.options.ts"

/** What `rotateSecret` swaps: the secret mounted at the file name `target` becomes `newSecret`. */
export interface SwarmSecretRotation {
    /** The file name the service mounts the secret at (`ContainerSpec.Secrets[].File.Name`). */
    readonly target: string
    /** The new version, as `SwarmSecrets.put` returned it. */
    readonly newSecret: SwarmSecretRef
}

/** What `rotateSecret` did. */
export interface SwarmSecretRotated {
    readonly service: string
    /** The version the service used before; remove it with `SwarmSecrets.remove` once nothing else uses it. */
    readonly previous: SwarmSecretRef
    readonly current: SwarmSecretRef
    /** False when the service already used `newSecret` and nothing was updated. */
    readonly updated: boolean
}

/** A change to a service spec, and whether it changes anything. */
interface SpecChange<T> {
    readonly spec: EngineJsonObject | null
    readonly result: T
}

const SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/u

const isObject = (value: EngineJson | undefined): value is EngineJsonObject => typeof value === "object" && value !== null && !Array.isArray(value)

const objectAt = (parent: EngineJsonObject, key: string, service: string): EngineJsonObject => {
    const value = parent[key]
    if (!isObject(value)) throw new SwarmError(SWARM_ERROR_CODES.Unknown, { context: { service, reason: `the service spec has no ${key}` } })
    return value
}

const entriesAt = (parent: EngineJsonObject, key: string): readonly EngineJson[] => {
    const value = parent[key]
    return Array.isArray(value) ? (value as readonly EngineJson[]) : []
}

const textOf = (value: EngineJson | undefined): string => (typeof value === "string" ? value : "")

/** The spec with `ContainerSpec` replaced. */
const withContainerSpec = (spec: EngineJsonObject, containerSpec: EngineJsonObject, service: string): EngineJsonObject => ({
    ...spec,
    TaskTemplate: { ...objectAt(spec, "TaskTemplate", service), ContainerSpec: containerSpec },
})

/**
 * Changes to running services, each an update under the service version index: the spec is read with its
 * `Version.Index`, changed, and sent back with `?version=`; when another writer moved the index in between, the Engine
 * refuses and the change is read and applied again, up to the module's `updateAttempts`, then SWARM_VERSION_CONFLICT.
 */
export class SwarmServices {
    readonly #engine: EngineClient
    readonly #options: SwarmSettings

    constructor(engine: EngineClient, options: SwarmSettings) {
        this.#engine = engine
        this.#options = options
    }

    /**
     * Points the service's secret file `target` at `newSecret` (the secret, its file name, owner and mode otherwise
     * unchanged). Swarm replaces the service's tasks with the new secret mounted, per the service's update config.
     */
    async rotateSecret(service: string, rotation: SwarmSecretRotation): Promise<SwarmSecretRotated> {
        this.#engine.ensureOn()
        if (rotation.newSecret.id === "" || rotation.newSecret.name === "") throw invalid("newSecret", "an id and a name")
        return this.#update(service, (spec) => {
            const containerSpec = objectAt(objectAt(spec, "TaskTemplate", service), "ContainerSpec", service)
            const secrets = entriesAt(containerSpec, "Secrets")
            const index = secrets.findIndex((entry) => isObject(entry) && isObject(entry.File) && entry.File.Name === rotation.target)
            const entry = secrets[index]
            if (!isObject(entry)) throw new SwarmError(SWARM_ERROR_CODES.NotFound, { context: { service, target: rotation.target, reason: "no secret mounted at this target" } })
            const previous = { id: textOf(entry.SecretID), name: textOf(entry.SecretName) }
            const result = { service, previous, current: rotation.newSecret, updated: previous.id !== rotation.newSecret.id }
            if (!result.updated) return { spec: null, result }
            const swapped = secrets.map((item, position) => (position === index ? { ...entry, SecretID: rotation.newSecret.id, SecretName: rotation.newSecret.name } : item))
            return { spec: withContainerSpec(spec, { ...containerSpec, Secrets: swapped }, service), result }
        })
    }

    /** Replaces every task of the service with the spec unchanged (`TaskTemplate.ForceUpdate` raised by one), as `docker service update --force` does. */
    async restart(service: string): Promise<void> {
        this.#engine.ensureOn()
        await this.#update(service, (spec) => {
            const template = objectAt(spec, "TaskTemplate", service)
            const force = template.ForceUpdate
            return { spec: { ...spec, TaskTemplate: { ...template, ForceUpdate: (typeof force === "number" ? force : 0) + 1 } }, result: undefined }
        })
    }

    async #update<T>(service: string, change: (spec: EngineJsonObject) => SpecChange<T>): Promise<T> {
        if (!SERVICE_NAME.test(service)) throw invalid("service", "a service name or ID")
        for (let attempt = 1; ; attempt += 1) {
            const current = await this.#engine.inspectService(service)
            const changed = change(current.Spec)
            if (changed.spec === null) return changed.result
            try {
                await this.#engine.updateService(current.ID, current.Version.Index, changed.spec)
                return changed.result
            } catch (error) {
                if (!isSwarmError(error, SWARM_ERROR_CODES.VersionConflict) || attempt >= this.#options.updateAttempts) throw error
            }
        }
    }
}
