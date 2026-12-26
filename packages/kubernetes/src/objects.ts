import { PatchStrategy } from "@kubernetes/client-node"
import { isRecord } from "@starci/common"
import type { KubernetesApis } from "./client.ts"
import { withDeadline } from "./client.ts"
import { KUBERNETES_ERROR_CODES, KubernetesError, invalidSpec, mapApiFailure } from "./errors.ts"
import { OBJECT_KINDS, isObjectKind } from "./kinds.ts"
import type { KindFacts, ObjectKind } from "./kinds.ts"
import type { KubernetesSettings } from "./kubernetes.options.ts"
import { requireDnsLabel, requireDnsSubdomain, requireSelector, requireWhole } from "./policy.ts"

/** The field manager `apply` writes as. */
export const FIELD_MANAGER = "starci-kubernetes"
/** How long `remove` waits for an object to be gone when the call names nothing, in milliseconds. */
export const DEFAULT_REMOVE_TIMEOUT_MS = 180_000

/** The metadata of an object. */
export interface KubeMetadata {
    readonly name: string
    readonly namespace?: string
    readonly labels?: Readonly<Record<string, string>>
    readonly annotations?: Readonly<Record<string, string>>
    readonly [field: string]: unknown
}

/** An object as its JSON says it. */
export interface KubeObject {
    readonly apiVersion: string
    readonly kind: string
    readonly metadata: KubeMetadata
    readonly [field: string]: unknown
}

/** One named object. */
export interface ObjectRef {
    readonly kind: ObjectKind
    readonly name: string
    /** Defaults to the cluster's namespace; refused for a kind that lives in none. */
    readonly namespace?: string
}

/** What `list` takes. */
export interface ObjectListOptions {
    readonly namespace?: string
    readonly labelSelector?: string
    readonly fieldSelector?: string
}

/** What `apply` takes. */
export interface ApplyOptions {
    /** Take over fields another manager owns; without it such a change is refused with `KUBERNETES_CONFLICT`. */
    readonly force?: boolean
}

/** What `remove` takes. */
export interface RemoveOptions {
    /** Wait until the object is gone. Defaults to true. */
    readonly wait?: boolean
    /** Delete what the object owns before it goes itself, so a Job is gone only when its pods are. */
    readonly foreground?: boolean
    /** How long to wait, in milliseconds. Defaults to 180000. */
    readonly timeoutMs?: number
}

/** Where one call goes: the kind's facts and the namespace, if the kind has one. */
interface Place {
    readonly facts: KindFacts
    readonly namespace: string | undefined
}

/** The fields the server owns; a written object carries none. */
const SERVER_FIELDS = ["creationTimestamp", "deletionTimestamp", "generation", "managedFields", "resourceVersion", "selfLink", "uid"] as const

const without = (value: object, fields: readonly string[]): Record<string, unknown> =>
    Object.fromEntries(Object.entries(value).filter(([key]) => !fields.includes(key)))

const plain = (value: unknown): KubeObject => JSON.parse(JSON.stringify(value)) as KubeObject

/**
 * Get, list, apply, create, replace, patch and remove objects of a closed list of kinds. A failure on a Secret carries neither the cause nor
 * the API's words, and no value is logged.
 */
export class KubernetesObjects {
    readonly #apis: KubernetesApis
    readonly #settings: KubernetesSettings

    constructor(apis: KubernetesApis, settings: KubernetesSettings) {
        this.#apis = apis
        this.#settings = settings
    }

    /** One object, or null when there is none. */
    async get(ref: ObjectRef): Promise<KubeObject | null> {
        const { facts, namespace } = this.#named(ref)
        try {
            return plain(await this.#call("objects.get", ref.kind, ref.name, this.#apis.objects.read({ apiVersion: facts.apiVersion, kind: facts.kind, metadata: { name: ref.name, ...(namespace === undefined ? {} : { namespace }) } })))
        } catch (error) {
            if (error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.NotFound) return null
            throw error
        }
    }

    /** Every object of a kind, page after page, narrowed by the selectors. */
    async list(kind: ObjectKind, options: ObjectListOptions = {}): Promise<KubeObject[]> {
        const { facts, namespace } = this.#place(kind, options.namespace)
        const labels = options.labelSelector === undefined ? undefined : requireSelector(options.labelSelector)
        const fields = options.fieldSelector === undefined ? undefined : requireSelector(options.fieldSelector)
        const items: KubeObject[] = []
        let next: string | undefined
        do {
            const page = await this.#call("objects.list", kind, "", this.#apis.objects.list(facts.apiVersion, facts.kind, namespace, undefined, undefined, undefined, fields, labels, 500, next))
            items.push(...page.items.map((item) => ({ ...plain(item), apiVersion: facts.apiVersion, kind: facts.kind })))
            next = page.metadata?._continue === "" ? undefined : page.metadata?._continue
        } while (next !== undefined)
        return items
    }

    /** Makes the object or brings it to this state, server side, as the field manager `starci-kubernetes`. */
    async apply(object: KubeObject, options: ApplyOptions = {}): Promise<KubeObject> {
        const { kind, body } = this.#written(object)
        return plain(await this.#call("objects.apply", kind, body.metadata.name, this.#apis.objects.patch(body, undefined, undefined, FIELD_MANAGER, options.force === true, PatchStrategy.ServerSideApply)))
    }

    /** Makes the object; one that stands is `KUBERNETES_CONFLICT` and is not touched. */
    async create(object: KubeObject): Promise<KubeObject> {
        const { kind, body } = this.#written(object)
        return plain(await this.#call("objects.create", kind, body.metadata.name, this.#apis.objects.create(body, undefined, undefined, FIELD_MANAGER)))
    }

    /**
     * Puts the object in the place of the one standing, only while that one still has `metadata.resourceVersion`: somebody who was
     * faster makes it `KUBERNETES_CONFLICT`. What a lock (a Lease) is taken over with.
     */
    async replace(object: KubeObject): Promise<KubeObject> {
        const version = object.metadata.resourceVersion
        if (typeof version !== "string" || version === "") throw invalidSpec("replace takes the metadata.resourceVersion that was read", { field: "metadata.resourceVersion" })
        const { kind, body } = this.#written(object)
        const sent = { ...body, metadata: { ...body.metadata, resourceVersion: version } }
        return plain(await this.#call("objects.replace", kind, body.metadata.name, this.#apis.objects.replace(sent, undefined, undefined, FIELD_MANAGER)))
    }

    /** Merges the patch (RFC 7386) into an object that stands: what it does not name stays, a null removes a field. */
    async patch(ref: ObjectRef, mergePatch: Readonly<Record<string, unknown>>): Promise<KubeObject> {
        const { facts, namespace } = this.#named(ref)
        this.#writable(facts)
        const metadata = isRecord(mergePatch.metadata) ? mergePatch.metadata : {}
        const body = { ...mergePatch, apiVersion: facts.apiVersion, kind: facts.kind, metadata: { ...metadata, name: ref.name, ...(namespace === undefined ? {} : { namespace }) } }
        return plain(await this.#call("objects.patch", ref.kind, ref.name, this.#apis.objects.patch(body, undefined, undefined, FIELD_MANAGER, undefined, PatchStrategy.MergePatch)))
    }

    /** Deletes an object and what it owns; false when there was none. */
    async remove(ref: ObjectRef, options: RemoveOptions = {}): Promise<boolean> {
        const { facts, namespace } = this.#named(ref)
        this.#writable(facts)
        const timeoutMs = requireWhole("timeoutMs", options.timeoutMs ?? DEFAULT_REMOVE_TIMEOUT_MS, 1, 3_600_000)
        const header = { apiVersion: facts.apiVersion, kind: facts.kind, metadata: { name: ref.name, ...(namespace === undefined ? {} : { namespace }) } }
        try {
            await this.#call("objects.remove", ref.kind, ref.name, this.#apis.objects.delete(header, undefined, undefined, undefined, undefined, options.foreground === true ? "Foreground" : "Background"))
        } catch (error) {
            if (error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.NotFound) return false
            throw error
        }
        if (options.wait === false) return true
        const clock = this.#settings.clock
        const deadline = clock.now().getTime() + timeoutMs
        while ((await this.get(ref)) !== null) {
            if (clock.now().getTime() >= deadline) {
                throw new KubernetesError(KUBERNETES_ERROR_CODES.WaitTimeout, { detail: `the object was not gone within ${String(timeoutMs)} ms`, context: { operation: "objects.remove", kind: ref.kind, name: ref.name } })
            }
            await clock.sleep(this.#settings.pollIntervalMs)
        }
        return true
    }

    #place(kind: string, namespace: string | undefined): Place {
        if (!isObjectKind(kind)) throw invalidSpec("this kind is not one the package touches", { field: "kind" })
        const facts: KindFacts = OBJECT_KINDS[kind]
        if (facts.clusterWide) {
            if (namespace !== undefined) throw invalidSpec("this kind lives in no namespace", { field: "namespace" })
            return { facts, namespace: undefined }
        }
        return { facts, namespace: requireDnsLabel("namespace", namespace ?? this.#settings.namespace) }
    }

    #named(ref: ObjectRef): Place {
        requireDnsSubdomainOrRbacName(ref.kind, ref.name)
        return this.#place(ref.kind, ref.namespace)
    }

    #writable(facts: KindFacts): void {
        if (facts.readOnly) throw invalidSpec("this kind is only read", { field: "kind" })
    }

    /** The object as it is sent: its kind checked against the list, its namespace set, the server's own fields taken out. */
    #written(object: KubeObject): { kind: ObjectKind; body: KubeObject } {
        const kind = object.kind.toLowerCase()
        if (!isObjectKind(kind)) throw invalidSpec("this kind is not one the package touches", { field: "kind" })
        const { facts, namespace } = this.#place(kind, object.metadata.namespace)
        if (object.apiVersion !== facts.apiVersion || object.kind !== facts.kind) throw invalidSpec(`a ${facts.kind} is ${facts.apiVersion}`, { field: "apiVersion" })
        this.#writable(facts)
        requireDnsSubdomainOrRbacName(kind, object.metadata.name)
        const metadata = without({ ...object.metadata, ...(namespace === undefined ? {} : { namespace }) }, SERVER_FIELDS)
        return { kind, body: { ...without(object, ["status"]), metadata: metadata as KubeMetadata } as KubeObject }
    }

    async #call<T>(operation: string, kind: string, name: string, call: Promise<T>): Promise<T> {
        try {
            return await withDeadline(call, this.#settings.requestTimeoutMs, operation)
        } catch (error) {
            throw mapApiFailure(error, { operation, sensitive: kind === "secret", context: { kind, ...(name === "" ? {} : { name }) } })
        }
    }
}

/** The names of RBAC objects may hold a colon (`system:...`); every other name is an RFC 1123 subdomain. */
const requireDnsSubdomainOrRbacName = (kind: string, name: string): void => {
    const rbac = kind === "role" || kind === "rolebinding" || kind === "clusterrole" || kind === "clusterrolebinding"
    requireDnsSubdomain("name", rbac ? name.replaceAll(":", "-") : name)
}
