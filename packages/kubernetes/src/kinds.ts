/** The closed list of object kinds `objects` touches and `rbacFor` names. No client and no other import: `rbac` uses it too. */

/** What the package knows of one kind. */
export interface KindFacts {
    readonly apiVersion: string
    readonly kind: string
    /** The API group and plural an RBAC rule names. */
    readonly apiGroup: string
    readonly resource: string
    /** True for a kind that lives in no namespace; no namespaced Role can grant it. */
    readonly clusterWide: boolean
    /** True for a kind the package only reads. */
    readonly readOnly: boolean
}

const of = (apiVersion: string, kind: string, resource: string, facts: { clusterWide?: true; readOnly?: true } = {}): KindFacts => ({
    apiVersion,
    kind,
    apiGroup: apiVersion.includes("/") ? apiVersion.slice(0, apiVersion.indexOf("/")) : "",
    resource,
    clusterWide: facts.clusterWide === true,
    readOnly: facts.readOnly === true,
})

/** The kinds, by the name a call uses. */
export const OBJECT_KINDS = {
    namespace: of("v1", "Namespace", "namespaces", { clusterWide: true }),
    node: of("v1", "Node", "nodes", { clusterWide: true, readOnly: true }),
    secret: of("v1", "Secret", "secrets"),
    configmap: of("v1", "ConfigMap", "configmaps"),
    service: of("v1", "Service", "services"),
    serviceaccount: of("v1", "ServiceAccount", "serviceaccounts"),
    persistentvolumeclaim: of("v1", "PersistentVolumeClaim", "persistentvolumeclaims"),
    pod: of("v1", "Pod", "pods"),
    job: of("batch/v1", "Job", "jobs"),
    cronjob: of("batch/v1", "CronJob", "cronjobs"),
    deployment: of("apps/v1", "Deployment", "deployments"),
    statefulset: of("apps/v1", "StatefulSet", "statefulsets"),
    daemonset: of("apps/v1", "DaemonSet", "daemonsets"),
    ingress: of("networking.k8s.io/v1", "Ingress", "ingresses"),
    networkpolicy: of("networking.k8s.io/v1", "NetworkPolicy", "networkpolicies"),
    role: of("rbac.authorization.k8s.io/v1", "Role", "roles"),
    rolebinding: of("rbac.authorization.k8s.io/v1", "RoleBinding", "rolebindings"),
    clusterrole: of("rbac.authorization.k8s.io/v1", "ClusterRole", "clusterroles", { clusterWide: true }),
    clusterrolebinding: of("rbac.authorization.k8s.io/v1", "ClusterRoleBinding", "clusterrolebindings", { clusterWide: true }),
    lease: of("coordination.k8s.io/v1", "Lease", "leases"),
    certificate: of("cert-manager.io/v1", "Certificate", "certificates"),
    clusterissuer: of("cert-manager.io/v1", "ClusterIssuer", "clusterissuers", { clusterWide: true }),
    helmchartconfig: of("helm.cattle.io/v1", "HelmChartConfig", "helmchartconfigs"),
} as const satisfies Readonly<Record<string, KindFacts>>

/** A kind `objects` takes. */
export type ObjectKind = keyof typeof OBJECT_KINDS

/** True for a kind of the list. */
export const isObjectKind = (value: string): value is ObjectKind => Object.hasOwn(OBJECT_KINDS, value)
