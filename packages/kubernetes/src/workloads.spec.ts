import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import { FakeApis, FakeClock, apiFailure, contentTypeOf, testSettings } from "./fake-apis.spec.ts"
import { KubernetesWorkloads, restartPatchOf } from "./workloads.ts"

describe("KubernetesWorkloads.restart", () => {
    it("patches a Deployment's pod template with the restartedAt annotation, as kubectl rollout restart does", async () => {
        const apis = new FakeApis()
        const answer = await new KubernetesWorkloads(apis, testSettings(new FakeClock())).restart("deployment", "api")
        assert.deepEqual(answer, { kind: "deployment", name: "api", restartedAt: "2026-12-17T08:00:00.000Z" })
        const [call] = apis.callsOf("patchNamespacedDeployment")
        assert.deepEqual(call?.param, {
            name: "api",
            namespace: "jobs",
            body: { spec: { template: { metadata: { annotations: { "kubectl.kubernetes.io/restartedAt": "2026-12-17T08:00:00.000Z" } } } } },
        })
        assert.equal(await contentTypeOf(call.options), "application/merge-patch+json")
        assert.equal(apis.callsOf("patchNamespacedStatefulSet").length, 0)
    })

    it("patches a StatefulSet through its own call", async () => {
        const apis = new FakeApis()
        await new KubernetesWorkloads(apis, testSettings()).restart("statefulset", "worker")
        assert.equal(apis.callsOf("patchNamespacedStatefulSet").length, 1)
        assert.equal(apis.callsOf("patchNamespacedDeployment").length, 0)
    })

    it("refuses a bad name before calling and maps a refusal", async () => {
        const apis = new FakeApis()
        const workloads = new KubernetesWorkloads(apis, testSettings())
        await assert.rejects(workloads.restart("deployment", "API"), (error: unknown) => error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.SpecInvalid)
        assert.equal(apis.calls.length, 0)
        apis.failWith = apiFailure(403, 'deployments.apps "api" is forbidden')
        await assert.rejects(workloads.restart("deployment", "api"), (error: unknown) => error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.Forbidden && error.context.operation === "deployments.restart")
    })

    it("builds the patch as a pure function", () => {
        assert.deepEqual(restartPatchOf(new Date(0)), { spec: { template: { metadata: { annotations: { "kubectl.kubernetes.io/restartedAt": "1970-01-01T00:00:00.000Z" } } } } })
    })
})
