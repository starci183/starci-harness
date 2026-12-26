import assert from "node:assert/strict"
import { PassThrough, Readable } from "node:stream"
import { describe, it } from "node:test"
import { apisVia } from "./client.ts"
import { KUBERNETES_ERROR_CODES, KubernetesError, mapApiFailure } from "./errors.ts"
import { FakeApis, FakeClock, FakeTimer, apiFailure, testSettings } from "./fake-apis.spec.ts"
import { loadKubeConfigText, throughEndpoint } from "./kubeconfig.ts"
import { createKubernetesClusters } from "./clusters.ts"
import { KubernetesJobs } from "./jobs.ts"
import { KubernetesObjects } from "./objects.ts"
import { KubernetesPods } from "./pods.ts"
import { rulesFor } from "./rbac/index.ts"
import { KubernetesWorkloads } from "./workloads.ts"

const present = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}

const refusedWith = (code: string) => (error: unknown) => error instanceof KubernetesError && error.code === code

const kubeconfig = (cluster: string, user = "token: t0ken"): string => `apiVersion: v1
kind: Config
current-context: default
clusters:
- name: default
  cluster:
    ${cluster}
users:
- name: default
  user:
    ${user}
contexts:
- name: default
  context: { cluster: default, user: default }
`

describe("a kubeconfig given as text", () => {
    it("is taken with inline credentials", () => {
        assert.equal(loadKubeConfigText(kubeconfig("server: https://127.0.0.1:6443")).getCurrentCluster()?.server, "https://127.0.0.1:6443")
    })

    for (const [what, cluster, user] of [
        ["a program to run", "server: https://k:6443", "exec: { command: sh, apiVersion: client.authentication.k8s.io/v1 }"],
        ["an auth provider", "server: https://k:6443", "auth-provider: { name: gcp }"],
        ["a token file", "server: https://k:6443", "token-file: /etc/passwd"],
        ["a client key file", "server: https://k:6443", "client-key: /root/.ssh/id_rsa"],
        ["a CA file", "server: https://k:6443\n    certificate-authority: /etc/ssl/ca.pem", "token: t"],
        ["no TLS check", "server: https://k:6443\n    insecure-skip-tls-verify: true", "token: t"],
        ["a proxy", "server: https://k:6443\n    proxy-url: http://evil:3128", "token: t"],
        ["a plain http server", "server: http://k:8080", "token: t"],
    ] as const) {
        it(`is refused with ${what}`, () => {
            assert.throws(() => loadKubeConfigText(kubeconfig(cluster, user)), refusedWith(KUBERNETES_ERROR_CODES.ConfigInvalid))
        })
    }

    it("never shows its text in the refusal", () => {
        assert.throws(
            () => loadKubeConfigText("users: [ token: s3cr3t-value"),
            (error: unknown) => error instanceof KubernetesError && error.cause === undefined && !`${error.detail}${JSON.stringify(error.context)}`.includes("s3cr3t"),
        )
    })

    it("is moved to a tunnel's end, keeping the server's name for the certificate", () => {
        const moved = throughEndpoint(loadKubeConfigText(kubeconfig("server: https://k3s.internal:6443")), { host: "127.0.0.1", port: 40123 }).getCurrentCluster()
        assert.deepEqual([moved?.server, moved?.tlsServerName], ["https://127.0.0.1:40123", "k3s.internal"])
        const k3s = throughEndpoint(loadKubeConfigText(kubeconfig("server: https://127.0.0.1:6443")), { host: "127.0.0.1", port: 40123 }).getCurrentCluster()
        assert.equal(k3s?.tlsServerName, undefined)
    })

    it("asks the tunnel before every call and says when it cannot be opened", async () => {
        let asked = 0
        const cluster = await createKubernetesClusters().open(
            {
                kind: "kubeconfig-text",
                text: { reveal: () => kubeconfig("server: https://127.0.0.1:6443") },
                tunnel: {
                    endpoint: () => {
                        asked += 1
                        return Promise.reject(new Error("ssh is gone"))
                    },
                },
            },
            { namespace: "shop" },
        )
        assert.equal(cluster.namespace, "shop")
        assert.equal(cluster.in("monitoring").namespace, "monitoring")
        await assert.rejects(cluster.jobs.status("a"), refusedWith(KUBERNETES_ERROR_CODES.Unavailable))
        await assert.rejects(cluster.pods.list(), refusedWith(KUBERNETES_ERROR_CODES.Unavailable))
        assert.equal(asked, 2)
        await cluster.close()
        await assert.rejects(cluster.pods.list(), refusedWith(KUBERNETES_ERROR_CODES.Off))
        assert.equal(asked, 2)
    })

    it("answers every call with the clients of that moment", async () => {
        const first = new FakeApis()
        const second = new FakeApis()
        let current = first
        const jobs = new KubernetesJobs(apisVia(() => Promise.resolve(current)), testSettings())
        await jobs.cancel("a")
        current = second
        await jobs.cancel("a")
        assert.deepEqual([first.calls.length, second.calls.length], [1, 1])
    })

    it("reads a socket failure wrapped by fetch as unavailable", () => {
        const failure = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }) })
        assert.equal(mapApiFailure(failure, { operation: "x", sensitive: false, context: {} }).code, KUBERNETES_ERROR_CODES.Unavailable)
    })
})

const lost = (): Error => Object.assign(new Error("socket"), { code: "ECONNRESET" })

describe("waiting through a lost connection", () => {
    it("jobs.wait goes on until the Job ends", async () => {
        const apis = new FakeApis()
        const reads: (() => Promise<object>)[] = [
            () => Promise.resolve({ metadata: { name: "a" }, status: { active: 1 } }),
            () => Promise.reject(lost()),
            () => Promise.resolve({ metadata: { name: "a" }, status: { conditions: [{ type: "Complete", status: "True" }] } }),
        ]
        apis.batch.readNamespacedJob = () => present(reads.shift())()
        assert.equal((await new KubernetesJobs(apis, testSettings(new FakeClock())).wait("a", { timeoutMs: 60_000 })).phase, "succeeded")
    })

    it("workloads.waitReady waits for the newest template and gives up at the deadline", async () => {
        const apis = new FakeApis()
        const old = { metadata: { generation: 2 }, spec: { replicas: 1 }, status: { observedGeneration: 1, replicas: 1, readyReplicas: 1, updatedReplicas: 1, availableReplicas: 1 } }
        const fresh = { ...old, status: { ...old.status, observedGeneration: 2 } }
        apis.workloadReads = [old, fresh]
        const workloads = new KubernetesWorkloads(apis, testSettings(new FakeClock()))
        assert.equal((await workloads.waitReady("deployment", "api", { timeoutMs: 10_000 })).ready, 1)
        apis.workloadReads = [old]
        await assert.rejects(workloads.waitReady("deployment", "api", { timeoutMs: 10_000 }), refusedWith(KUBERNETES_ERROR_CODES.WaitTimeout))
    })

    it("scales through the scale subresource and names the images", async () => {
        const apis = new FakeApis()
        const workloads = new KubernetesWorkloads(apis, testSettings())
        await workloads.scale("statefulset", "db", 0)
        assert.equal(apis.callsOf("patchNamespacedStatefulSetScale").length, 1)
        apis.workloadReads = [{ spec: { template: { spec: { initContainers: [{ name: "i", image: "a:1" }], containers: [{ name: "c", image: "b:2" }] } } } }]
        assert.deepEqual(await workloads.images("deployment", "api"), [
            { container: "i", image: "a:1", init: true },
            { container: "c", image: "b:2", init: false },
        ])
    })
})

describe("KubernetesObjects", () => {
    const secret = { apiVersion: "v1", kind: "Secret", metadata: { name: "app", uid: "old", resourceVersion: "3" }, data: { A: "cw==" }, status: {} }

    it("applies as its own field manager, forced only when asked, without the server's fields", async () => {
        const apis = new FakeApis()
        const objects = new KubernetesObjects(apis, testSettings())
        await objects.apply(secret)
        await objects.apply(secret, { force: true })
        const [first = [], second = []] = apis.callsOf("objects.patch").map((call) => call.param as unknown[])
        assert.deepEqual(first[0], { apiVersion: "v1", kind: "Secret", metadata: { name: "app", namespace: "jobs" }, data: { A: "cw==" } })
        assert.deepEqual([first[3], first[4], first[5], second[4]], ["starci-kubernetes", false, "application/apply-patch+yaml", true])
    })

    it("touches only the listed kinds, and reads nodes only", async () => {
        const objects = new KubernetesObjects(new FakeApis(), testSettings())
        await assert.rejects(objects.apply({ apiVersion: "v1", kind: "Endpoints", metadata: { name: "a" } }), refusedWith(KUBERNETES_ERROR_CODES.SpecInvalid))
        await assert.rejects(objects.apply({ apiVersion: "evil/v1", kind: "Secret", metadata: { name: "a" } }), refusedWith(KUBERNETES_ERROR_CODES.SpecInvalid))
        await assert.rejects(objects.remove({ kind: "node", name: "a" }), refusedWith(KUBERNETES_ERROR_CODES.SpecInvalid))
        await assert.rejects(objects.get({ kind: "namespace", name: "a", namespace: "x" }), refusedWith(KUBERNETES_ERROR_CODES.SpecInvalid))
    })

    it("answers null for no object, false for nothing to remove, and every page of a list", async () => {
        const apis = new FakeApis()
        const objects = new KubernetesObjects(apis, testSettings(new FakeClock()))
        assert.equal(await objects.get({ kind: "configmap", name: "a" }), null)
        apis.object = { metadata: { name: "a" } }
        assert.equal(await objects.remove({ kind: "configmap", name: "a" }), true)
        apis.objectPages = [{ items: [{ metadata: { name: "a" } }], next: "n" }, { items: [{ metadata: { name: "b" } }] }]
        assert.deepEqual((await objects.list("secret")).map((item) => item.metadata.name), ["a", "b"])
        apis.failWith = apiFailure(404)
        assert.equal(await objects.remove({ kind: "configmap", name: "a" }), false)
    })

    it("replaces only against the version that was read, so one of two takers of a lock is told", async () => {
        const apis = new FakeApis()
        const objects = new KubernetesObjects(apis, testSettings())
        const lease = { apiVersion: "coordination.k8s.io/v1", kind: "Lease", metadata: { name: "run", resourceVersion: "7" }, spec: { holderIdentity: "a" } }
        await objects.replace(lease)
        assert.equal((apis.callsOf("objects.replace")[0]?.param as { metadata: { resourceVersion: string } }).metadata.resourceVersion, "7")
        apis.failWith = apiFailure(409, "the object has been modified", "Conflict")
        await assert.rejects(objects.replace(lease), refusedWith(KUBERNETES_ERROR_CODES.Conflict))
        await assert.rejects(objects.replace({ ...lease, metadata: { name: "run" } }), refusedWith(KUBERNETES_ERROR_CODES.SpecInvalid))
        assert.deepEqual(rulesFor(["objects:replace:lease/run"]), [{ apiGroups: ["coordination.k8s.io"], resources: ["leases"], verbs: ["update"], resourceNames: ["run"] }])
    })

    it("says nothing of the API's words for a Secret", async () => {
        const apis = new FakeApis()
        apis.failWith = apiFailure(422, "bad value s3cr3t")
        await assert.rejects(new KubernetesObjects(apis, testSettings()).apply(secret), (error: unknown) => error instanceof KubernetesError && error.detail === "" && error.cause === undefined)
    })
})

describe("KubernetesPods.exec", () => {
    const pods = (apis: FakeApis, timer = new FakeTimer()): KubernetesPods => new KubernetesPods(apis, testSettings(new FakeClock(), 1_000, timer))

    it("gives the program its arguments and stdin, and answers its exit code and output", async () => {
        const apis = new FakeApis()
        apis.execScript = (io) => {
            let read = ""
            const stdin = present(io.stdin)
            stdin.on("data", (chunk: Buffer) => {
                read += chunk.toString()
            })
            stdin.on("end", () => {
                io.stdout.write(Buffer.from(`got ${read}`))
                io.stderr.write(Buffer.from("warn"))
                io.end({ status: "Failure", reason: "NonZeroExitCode", details: { causes: [{ reason: "ExitCode", message: "3" }] } })
            })
        }
        assert.deepEqual(await pods(apis).exec("db", ["psql", "-c", "x"], { container: "db", stdin: Readable.from(["sql"]) }), { exitCode: 3, stdout: "got sql", stderr: "warn" })
        assert.deepEqual(apis.callsOf("exec")[0]?.param, { namespace: "jobs", pod: "db", container: "db", command: ["psql", "-c", "x"] })
    })

    it("streams stdout into the caller's stream", async () => {
        const apis = new FakeApis()
        apis.execScript = (io) => {
            io.stdout.write(Buffer.from("dump"))
            io.end({ status: "Success" })
        }
        const sink = new PassThrough()
        const answer = await pods(apis).exec("db", ["pg_dump"], { container: "db", stdout: sink })
        assert.deepEqual([answer.stdout, String(sink.read())], ["", "dump"])
    })

    it("is unavailable when the connection drops, and timed out past timeoutMs", async () => {
        const apis = new FakeApis()
        apis.execScript = (io) => {
            io.socket.drop()
        }
        await assert.rejects(pods(apis).exec("db", ["sleep"], { container: "db" }), refusedWith(KUBERNETES_ERROR_CODES.Unavailable))
        const timer = new FakeTimer()
        apis.execScript = () => {
            timer.fire()
        }
        await assert.rejects(pods(apis, timer).exec("db", ["sleep"], { container: "db" }), refusedWith(KUBERNETES_ERROR_CODES.Timeout))
        assert.equal(apis.execSocket?.closed, true)
    })

    it("reads the status of a refused upgrade, so a missing right is forbidden", async () => {
        const apis = new FakeApis()
        for (const [status, code] of [[403, KUBERNETES_ERROR_CODES.Forbidden], [404, KUBERNETES_ERROR_CODES.NotFound]] as const) {
            apis.failWith = Object.assign(new Error(`Unexpected server response: ${String(status)}`), { type: "error" })
            await assert.rejects(pods(apis).exec("db", ["true"], { container: "db" }), refusedWith(code))
        }
    })

    it("follows a log line by line and says when the stream is lost", async () => {
        const apis = new FakeApis()
        apis.logChunks = ["one\ntw", "o\nthr"]
        const lines: string[] = []
        for await (const line of pods(apis).follow("db")) lines.push(line)
        assert.deepEqual(lines, ["one", "two", "thr"])
        apis.logFailure = lost()
        await assert.rejects(async () => {
            await pods(apis).follow("db")[Symbol.asyncIterator]().next()
            for await (const line of pods(apis).follow("db")) lines.push(line)
        }, refusedWith(KUBERNETES_ERROR_CODES.Unavailable))
    })
})

describe("rbacFor the new calls", () => {
    it("narrows by name", () => {
        assert.deepEqual(rulesFor(["workloads:scale:deployment/api"]), [{ apiGroups: ["apps"], resources: ["deployments/scale"], verbs: ["patch"], resourceNames: ["api"] }])
        assert.deepEqual(rulesFor(["objects:get:secret/app"]), [{ apiGroups: [""], resources: ["secrets"], verbs: ["get"], resourceNames: ["app"] }])
        assert.deepEqual(rulesFor(["pods:exec/db-0"]).find((rule) => rule.resources[0] === "pods/exec")?.resourceNames, ["db-0"])
    })

    it("never grants a cluster-wide kind, or a list by name", () => {
        for (const capability of ["objects:get:namespace/a", "objects:list:clusterrole", "objects:list:secret/a", "objects:get:secret", "objects:get:endpoints/a", "workloads:scale:daemonset/a"]) {
            assert.throws(() => rulesFor([capability as never]), refusedWith(KUBERNETES_ERROR_CODES.SpecInvalid), capability)
        }
    })
})
