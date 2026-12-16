import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { KubernetesError } from "../errors.ts"
import { rbacFor, rulesFor } from "./index.ts"
import type { PolicyRule, RbacCapability } from "./index.ts"

const everything: readonly RbacCapability[] = [
    "jobs:run",
    "jobs:read",
    "jobs:watch",
    "jobs:cancel",
    "secrets:write:app-runtime",
    "secrets:write:app-tokens",
    "workloads:restart:deployment/api",
    "workloads:restart:statefulset/worker",
]

const ruleFor = (rules: readonly PolicyRule[], group: string, resource: string): PolicyRule | undefined =>
    rules.find((rule) => rule.apiGroups.includes(group) && rule.resources.includes(resource))

describe("rbacFor", () => {
    const rbac = rbacFor({ component: "builder", namespace: "apps", capabilities: everything, labels: { "app.kubernetes.io/part-of": "nivo" } })

    it("returns one ServiceAccount, one namespaced Role and one RoleBinding of the same name, bound to that account", () => {
        assert.deepEqual(rbac.serviceAccount, {
            apiVersion: "v1",
            kind: "ServiceAccount",
            metadata: { name: "builder", namespace: "apps", labels: { "app.kubernetes.io/part-of": "nivo", "app.kubernetes.io/component": "builder", "app.kubernetes.io/managed-by": "starci-kubernetes" } },
            automountServiceAccountToken: true,
        })
        assert.equal(rbac.role?.kind, "Role")
        assert.equal(rbac.role.metadata.namespace, "apps")
        assert.deepEqual(rbac.roleBinding?.roleRef, { apiGroup: "rbac.authorization.k8s.io", kind: "Role", name: "builder" })
        assert.deepEqual(rbac.roleBinding.subjects, [{ kind: "ServiceAccount", name: "builder", namespace: "apps" }])
        assert.deepEqual(rbac.manifests.map((manifest) => manifest.kind), ["ServiceAccount", "Role", "RoleBinding"])
        assert.equal(JSON.stringify(rbac).includes("Cluster"), false)
    })

    it("expands each capability to its narrowest verbs", () => {
        const rules = rbac.role?.rules ?? []
        assert.deepEqual(rules, [
            { apiGroups: [""], resources: ["pods"], verbs: ["get", "list", "watch"] },
            { apiGroups: [""], resources: ["pods/log"], verbs: ["get"] },
            { apiGroups: [""], resources: ["secrets"], verbs: ["patch"], resourceNames: ["app-runtime", "app-tokens"] },
            { apiGroups: ["apps"], resources: ["deployments"], verbs: ["patch"], resourceNames: ["api"] },
            { apiGroups: ["apps"], resources: ["statefulsets"], verbs: ["patch"], resourceNames: ["worker"] },
            { apiGroups: ["batch"], resources: ["jobs"], verbs: ["create"] },
            { apiGroups: ["batch"], resources: ["jobs"], verbs: ["delete"] },
            { apiGroups: ["batch"], resources: ["jobs"], verbs: ["get", "list", "watch"] },
        ])
    })

    it("never writes a wildcard in any rule", () => {
        for (const rule of rbac.role?.rules ?? []) {
            for (const value of [...rule.apiGroups, ...rule.resources, ...rule.verbs, ...(rule.resourceNames ?? [])]) assert.equal(value.includes("*"), false, JSON.stringify(rule))
        }
    })

    it("always narrows Secrets and workloads by resourceNames, and grants no Secret read", () => {
        for (const capabilities of [everything, ["secrets:write:one"] as const, ["jobs:read", "secrets:write:a.b"] as const]) {
            const rules = rulesFor(capabilities)
            const secrets = rules.filter((rule) => rule.resources.includes("secrets"))
            assert.ok(secrets.length > 0)
            for (const rule of secrets) {
                assert.ok(rule.resourceNames !== undefined && rule.resourceNames.length > 0, JSON.stringify(rule))
                assert.deepEqual(rule.verbs, ["patch"])
            }
            for (const rule of rules.filter((candidate) => candidate.apiGroups.includes("apps"))) assert.ok((rule.resourceNames ?? []).length > 0)
        }
        assert.equal(ruleFor(rulesFor(["jobs:read"]), "", "secrets"), undefined)
    })

    it("grants watch on Jobs with jobs:read, and with jobs:watch alone nothing on pods or logs", () => {
        assert.deepEqual(ruleFor(rulesFor(["jobs:read"]), "batch", "jobs")?.verbs, ["get", "list", "watch"])
        const watchOnly = rulesFor(["jobs:watch"])
        assert.deepEqual(watchOnly, [{ apiGroups: ["batch"], resources: ["jobs"], verbs: ["get", "list", "watch"] }])
        for (const rule of watchOnly) for (const value of [...rule.apiGroups, ...rule.resources, ...rule.verbs]) assert.equal(value.includes("*"), false)
        assert.deepEqual(rulesFor(["jobs:watch", "jobs:read"]), rulesFor(["jobs:read"]))
    })

    it("merges repeated capabilities and gives a component with none a ServiceAccount alone", () => {
        assert.deepEqual(rulesFor(["jobs:run", "jobs:run", "secrets:write:a", "secrets:write:a"]), [
            { apiGroups: [""], resources: ["secrets"], verbs: ["patch"], resourceNames: ["a"] },
            { apiGroups: ["batch"], resources: ["jobs"], verbs: ["create"] },
        ])
        const bare = rbacFor({ component: "job-runner", namespace: "apps", capabilities: [] })
        assert.equal(bare.role, null)
        assert.equal(bare.roleBinding, null)
        assert.deepEqual(bare.manifests, [bare.serviceAccount])
    })

    it("refuses a bad component, namespace, object name or capability", () => {
        const bad = (capabilities: readonly RbacCapability[], component = "builder", namespace = "apps"): void => {
            assert.throws(() => rbacFor({ component, namespace, capabilities }), KubernetesError)
        }
        bad([], "Builder")
        bad([], "builder", "")
        bad(["secrets:write:"])
        bad(["secrets:write:*"])
        bad(["workloads:restart:deployment/*"])
        bad(["workloads:restart:statefulset/Bad"])
        bad(["jobs:*" as RbacCapability])
    })
})
