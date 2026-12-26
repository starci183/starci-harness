/**
 * The least-privilege RBAC of one component, as plain manifests: one ServiceAccount, and, when the component needs any access, one
 * namespaced Role and one RoleBinding. Pure functions with no client and no cluster; a chart renders what they return. Never a
 * ClusterRole and never a wildcard. A capability that names one object is narrowed to it; `objects:list`, `objects:create`, the `create`
 * half of `objects:apply`, `pods:list` and `pods:exec` reach every object of their kind in the namespace (`objects:list:secret` reads every
 * Secret there). A right to patch answers the whole object, so it can read what it patches; `objects:remove` of one object holds `get` on
 * it; whoever may create Jobs or pods can mount any Secret of the namespace. Arguments of `exec` stand in the API server's audit log.
 */
import { invalidSpec } from "../errors.ts"
import { OBJECT_KINDS, isObjectKind } from "../kinds.ts"
import type { KindFacts, ObjectKind } from "../kinds.ts"

/** Run Jobs: `create` on `batch/jobs`. */
export type JobsRunCapability = "jobs:run"
/** Read Jobs and their pods' logs: `get`, `list`, `watch` on `batch/jobs` and `pods`, `get` on `pods/log`. */
export type JobsReadCapability = "jobs:read"
/**
 * Read and watch Jobs alone: `get`, `list`, `watch` on `batch/jobs`, and nothing on pods. What `status`, `wait`, `list` and `watch` need;
 * narrower than `jobs:read` for a component that never reads a pod's log.
 */
export type JobsWatchCapability = "jobs:watch"
/** Cancel Jobs: `delete` on `batch/jobs` (the garbage collector removes the pods). */
export type JobsCancelCapability = "jobs:cancel"
/** Write and remove keys of one Secret: `patch` on that Secret alone. */
export type SecretsWriteCapability = `secrets:write:${string}`
/** Restart one Deployment: `patch` on that Deployment alone. */
export type DeploymentRestartCapability = `workloads:restart:deployment/${string}`
/** Restart one StatefulSet: `patch` on that StatefulSet alone. */
export type StatefulSetRestartCapability = `workloads:restart:statefulset/${string}`

/** Read one workload (`waitReady`, `images`): `get` on that object alone. */
export type WorkloadReadCapability = `workloads:read:${"deployment" | "statefulset" | "daemonset"}/${string}`
/** Scale one Deployment or StatefulSet: `patch` on its `scale` subresource alone. */
export type WorkloadScaleCapability = `workloads:scale:${"deployment" | "statefulset"}/${string}`
/** Restart one DaemonSet. */
export type DaemonSetRestartCapability = `workloads:restart:daemonset/${string}`
/** One verb of `objects` on one named object of a namespaced kind. */
export type ObjectNamedCapability = `objects:${"get" | "apply" | "replace" | "patch" | "remove"}:${ObjectKind}/${string}`
/** List or create the objects of a namespaced kind: the API cannot narrow either to a name. */
export type ObjectKindCapability = `objects:${"list" | "create"}:${ObjectKind}`
/** List pods. */
export type PodsListCapability = "pods:list"
/** Read and follow pod logs. */
export type PodsLogCapability = "pods:log"
/** Run programs in pods: any pod of the namespace, or one named. */
export type PodsExecCapability = "pods:exec" | `pods:exec/${string}`

/** One thing a component may do through `@starci/kubernetes`. */
export type RbacCapability =
    | JobsRunCapability
    | JobsReadCapability
    | JobsWatchCapability
    | JobsCancelCapability
    | SecretsWriteCapability
    | DeploymentRestartCapability
    | StatefulSetRestartCapability
    | WorkloadReadCapability
    | WorkloadScaleCapability
    | DaemonSetRestartCapability
    | ObjectNamedCapability
    | ObjectKindCapability
    | PodsListCapability
    | PodsLogCapability
    | PodsExecCapability

/** What `rbacFor` takes. */
export interface RbacRequest {
    /** The component: the name of its ServiceAccount, Role and RoleBinding (an RFC 1123 label). */
    readonly component: string
    /** The namespace of all three (an RFC 1123 label). */
    readonly namespace: string
    /** What the component does. */
    readonly capabilities: readonly RbacCapability[]
    /** Extra labels of the three objects. */
    readonly labels?: Readonly<Record<string, string>>
}

/** The metadata of a namespaced object. */
export interface ObjectMeta {
    readonly name: string
    readonly namespace: string
    readonly labels: Readonly<Record<string, string>>
}

/** A ServiceAccount. */
export interface ServiceAccountManifest {
    readonly apiVersion: "v1"
    readonly kind: "ServiceAccount"
    readonly metadata: ObjectMeta
    /** True: the component itself calls the API, so its pods mount the token. */
    readonly automountServiceAccountToken: boolean
}

/** One rule of a Role. */
export interface PolicyRule {
    readonly apiGroups: readonly string[]
    readonly resources: readonly string[]
    readonly verbs: readonly string[]
    /** Present when the rule is narrowed to named objects. */
    readonly resourceNames?: readonly string[]
}

/** A namespaced Role. */
export interface RoleManifest {
    readonly apiVersion: "rbac.authorization.k8s.io/v1"
    readonly kind: "Role"
    readonly metadata: ObjectMeta
    readonly rules: readonly PolicyRule[]
}

/** The subject of a binding: the component's ServiceAccount. */
export interface ServiceAccountSubject {
    readonly kind: "ServiceAccount"
    readonly name: string
    readonly namespace: string
}

/** The Role a binding grants. */
export interface RoleRef {
    readonly apiGroup: "rbac.authorization.k8s.io"
    readonly kind: "Role"
    readonly name: string
}

/** A RoleBinding of the Role to the ServiceAccount. */
export interface RoleBindingManifest {
    readonly apiVersion: "rbac.authorization.k8s.io/v1"
    readonly kind: "RoleBinding"
    readonly metadata: ObjectMeta
    readonly roleRef: RoleRef
    readonly subjects: readonly ServiceAccountSubject[]
}

/** What `rbacFor` returns: the three objects, and the list a chart renders in order. */
export interface ComponentRbac {
    readonly serviceAccount: ServiceAccountManifest
    /** Null when the component asks for no capability. */
    readonly role: RoleManifest | null
    /** Null when the component asks for no capability. */
    readonly roleBinding: RoleBindingManifest | null
    readonly manifests: readonly (ServiceAccountManifest | RoleManifest | RoleBindingManifest)[]
}

const DNS_LABEL = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/u
const DNS_SUBDOMAIN = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?(?:\.[a-z0-9](?:[-a-z0-9]*[a-z0-9])?)*$/u

const label = (field: string, value: string): string => {
    if (value.length > 63 || !DNS_LABEL.test(value)) throw invalidSpec(`${field} must be an RFC 1123 label`, { field })
    return value
}

const subdomain = (field: string, value: string): string => {
    if (value.length > 253 || !DNS_SUBDOMAIN.test(value)) throw invalidSpec(`${field} must name one object (an RFC 1123 subdomain)`, { field })
    return value
}

interface RuleKey {
    readonly apiGroup: string
    readonly resource: string
    readonly verbs: readonly string[]
}

/** One rule a capability needs, on every object of its resource (null) or on one named object. */
interface CapabilityRule extends RuleKey {
    readonly resourceName: string | null
}

/** Rules of one group, resource and verbs being merged: their resource names, or null for a rule on every object. */
interface MergedRule {
    readonly key: RuleKey
    readonly names: Set<string> | null
}

const WORKLOAD = /^workloads:(read|scale|restart):(deployment|statefulset|daemonset)\/(.*)$/u
const OBJECT = /^objects:(get|list|create|apply|replace|patch|remove):([a-z]+)(?:\/(.*))?$/u

const workloadRules = (verb: string, kind: string, name: string): readonly CapabilityRule[] => {
    const resourceName = subdomain("workloads name", name)
    const resource = `${kind}s`
    if (verb === "read") return [{ apiGroup: "apps", resource, verbs: ["get"], resourceName }]
    if (verb === "restart") return [{ apiGroup: "apps", resource, verbs: ["patch"], resourceName }]
    if (kind === "daemonset") throw invalidSpec("a DaemonSet is not scaled", { field: "capabilities" })
    return [{ apiGroup: "apps", resource: `${resource}/scale`, verbs: ["patch"], resourceName }]
}

const objectRules = (verb: string, kind: string, name: string | undefined): readonly CapabilityRule[] => {
    if (!isObjectKind(kind)) throw invalidSpec("unknown object kind", { field: "capabilities", kind })
    const facts: KindFacts = OBJECT_KINDS[kind]
    if (facts.clusterWide) throw invalidSpec("a cluster-wide kind cannot be granted by a namespaced Role", { field: "capabilities", kind })
    const perName = verb !== "list" && verb !== "create"
    if (perName !== (name !== undefined)) throw invalidSpec(perName ? "this verb names one object" : "this verb takes a kind alone", { field: "capabilities" })
    const rule = (verbs: readonly string[], resourceName: string | null): CapabilityRule => ({ apiGroup: facts.apiGroup, resource: facts.resource, verbs, resourceName })
    if (name === undefined) return [rule([verb], null)]
    const named = subdomain("objects name", name)
    if (verb === "get") return [rule(["get"], named)]
    if (verb === "patch") return [rule(["patch"], named)]
    if (verb === "replace") return [rule(["update"], named)]
    if (verb === "remove") return [rule(["delete", "get"], named)]
    // A server-side apply patches the object, and creates it when it does not stand; `create` cannot be narrowed to a name.
    return [rule(["patch"], named), rule(["create"], null)]
}

/** The rules each capability needs, before rules of the same group, resource and verbs are merged. */
const rulesOf = (capability: RbacCapability): readonly CapabilityRule[] => {
    if (capability === "jobs:run") return [{ apiGroup: "batch", resource: "jobs", verbs: ["create"], resourceName: null }]
    if (capability === "jobs:read") {
        return [
            { apiGroup: "batch", resource: "jobs", verbs: ["get", "list", "watch"], resourceName: null },
            { apiGroup: "", resource: "pods", verbs: ["get", "list", "watch"], resourceName: null },
            { apiGroup: "", resource: "pods/log", verbs: ["get"], resourceName: null },
        ]
    }
    if (capability === "jobs:watch") return [{ apiGroup: "batch", resource: "jobs", verbs: ["get", "list", "watch"], resourceName: null }]
    if (capability === "jobs:cancel") return [{ apiGroup: "batch", resource: "jobs", verbs: ["delete"], resourceName: null }]
    if (capability.startsWith("secrets:write:")) {
        return [{ apiGroup: "", resource: "secrets", verbs: ["patch"], resourceName: subdomain("secrets:write name", capability.slice("secrets:write:".length)) }]
    }
    const workload = WORKLOAD.exec(capability)
    if (workload !== null) {
        const [, verb = "", kind = "", name = ""] = workload
        return workloadRules(verb, kind, name)
    }
    const object = OBJECT.exec(capability)
    if (object !== null) {
        const [, verb = "", kind = "", name] = object
        return objectRules(verb, kind, name)
    }
    if (capability === "pods:list") return [{ apiGroup: "", resource: "pods", verbs: ["get", "list"], resourceName: null }]
    if (capability === "pods:log") {
        return [
            { apiGroup: "", resource: "pods", verbs: ["get", "list"], resourceName: null },
            { apiGroup: "", resource: "pods/log", verbs: ["get"], resourceName: null },
        ]
    }
    if (capability === "pods:exec" || capability.startsWith("pods:exec/")) {
        const resourceName = capability === "pods:exec" ? null : subdomain("pods:exec name", capability.slice("pods:exec/".length))
        // The WebSocket upgrade asks `get`, newer API servers `create` as well. The container is looked up by listing pods, for one pod by
        // its name alone, which RBAC can narrow.
        return [
            { apiGroup: "", resource: "pods", verbs: ["list"], resourceName },
            { apiGroup: "", resource: "pods/exec", verbs: ["create", "get"], resourceName },
        ]
    }
    throw invalidSpec("unknown capability", { field: "capabilities", capability })
}

/** The rules of a capability set: one rule per group, resource and verbs, its resource names merged and sorted. */
export const rulesFor = (capabilities: readonly RbacCapability[]): PolicyRule[] => {
    const merged = new Map<string, MergedRule>()
    for (const capability of capabilities) {
        for (const rule of rulesOf(capability)) {
            const id = `${rule.apiGroup}|${rule.resource}|${rule.verbs.join(",")}|${rule.resourceName === null ? "all" : "named"}`
            const entry: MergedRule = merged.get(id) ?? { key: rule, names: rule.resourceName === null ? null : new Set<string>() }
            if (rule.resourceName !== null) entry.names?.add(rule.resourceName)
            merged.set(id, entry)
        }
    }
    return [...merged.values()]
        .map(({ key, names }): PolicyRule => ({
            apiGroups: [key.apiGroup],
            resources: [key.resource],
            verbs: [...key.verbs],
            ...(names === null ? {} : { resourceNames: [...names].sort() }),
        }))
        .sort((left, right) => `${left.apiGroups.join()}/${left.resources.join()}/${left.verbs.join()}`.localeCompare(`${right.apiGroups.join()}/${right.resources.join()}/${right.verbs.join()}`))
}

/**
 * The ServiceAccount, Role and RoleBinding of one component in one namespace, from the capabilities it needs. Each capability expands to
 * the narrowest verbs it needs, one that names an object to that object by `resourceNames`; no rule holds `*` and no object is
 * cluster-wide.
 */
export const rbacFor = (request: RbacRequest): ComponentRbac => {
    const name = label("component", request.component)
    const namespace = label("namespace", request.namespace)
    const metadata: ObjectMeta = { name, namespace, labels: { ...(request.labels ?? {}), "app.kubernetes.io/component": name, "app.kubernetes.io/managed-by": "starci-kubernetes" } }
    const serviceAccount: ServiceAccountManifest = { apiVersion: "v1", kind: "ServiceAccount", metadata, automountServiceAccountToken: true }
    const rules = rulesFor(request.capabilities)
    if (rules.length === 0) return { serviceAccount, role: null, roleBinding: null, manifests: [serviceAccount] }
    const role: RoleManifest = { apiVersion: "rbac.authorization.k8s.io/v1", kind: "Role", metadata, rules }
    const roleBinding: RoleBindingManifest = {
        apiVersion: "rbac.authorization.k8s.io/v1",
        kind: "RoleBinding",
        metadata,
        roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "Role", name },
        subjects: [{ kind: "ServiceAccount", name, namespace }],
    }
    return { serviceAccount, role, roleBinding, manifests: [serviceAccount, role, roleBinding] }
}
