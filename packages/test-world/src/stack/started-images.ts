/**
 * The images a world starts, listed beside the code that starts them: the state file of a run carries the list, and the result cache of `@starci/jest-preset`
 * counts an image tag that moved only when the world runs it.
 */
import { REGISTRY_IMAGE, resolveK3sImage } from "./cluster/config"
import type { StackImageRequest } from "./contracts"
import { TOXIPROXY_IMAGE } from "./naming"

/** What a run starts from. */
export interface StartedImagesInput {
    /** The infra services of the run, with the image each one runs. */
    readonly services: ReadonlyArray<StackImageRequest>
    /** The sibling services, name to image. */
    readonly siblings: Readonly<Record<string, string>>
    /** Whether the world has a cluster (k3d): then its registry and k3s images are started too. */
    readonly cluster: boolean
}

/** Every image reference the run starts, sorted, each once: toxiproxy, the services, the siblings and, with a cluster, the registry and k3s. */
export const startedImages = (input: StartedImagesInput, env: NodeJS.ProcessEnv = process.env): string[] =>
    [
        ...new Set([
            TOXIPROXY_IMAGE,
            ...input.services.map((service) => service.image),
            ...Object.values(input.siblings),
            ...(input.cluster ? [REGISTRY_IMAGE, resolveK3sImage(env)] : []),
        ]),
    ].sort()
