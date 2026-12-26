import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { V1Container, V1Job, V1PodSpec } from "@kubernetes/client-node"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import { MANAGED_BY, MANAGED_BY_LABEL, UNSAFE_ANNOTATION, jobManifest, jobNameOf } from "./job-manifest.ts"
import type { JobSpec } from "./job-spec.ts"

const DIGEST = `sha256:${"a".repeat(64)}`
const IMAGE = `ghcr.io/starci/worker@${DIGEST}`
const base: JobSpec = { namePrefix: "import", image: IMAGE }

const podOf = (job: V1Job): V1PodSpec => {
    const pod = job.spec?.template.spec
    assert.ok(pod)
    return pod
}

const containerOf = (job: V1Job): V1Container => {
    const container = podOf(job).containers[0]
    assert.ok(container)
    return container
}

const refused = (spec: JobSpec, field?: string): void => {
    assert.throws(
        () => jobManifest(spec, "import-abcdefgh", "jobs"),
        (error: unknown) => error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.SpecInvalid && (field === undefined || error.context.field === field),
        JSON.stringify(spec).slice(0, 120),
    )
}

describe("jobManifest secure defaults", () => {
    const job = jobManifest(base, "import-abcdefgh", "jobs")
    const pod = podOf(job)
    const container = containerOf(job)

    it("runs once, is bounded in time and is removed after it ends", () => {
        assert.equal(job.apiVersion, "batch/v1")
        assert.equal(job.kind, "Job")
        assert.deepEqual(job.metadata?.name, "import-abcdefgh")
        assert.deepEqual(job.metadata.namespace, "jobs")
        assert.equal(pod.restartPolicy, "Never")
        assert.equal(job.spec?.backoffLimit, 0)
        assert.equal(job.spec.ttlSecondsAfterFinished, 600)
        assert.equal(job.spec.activeDeadlineSeconds, 3_600)
    })

    it("runs as non-root under the runtime's seccomp profile, with no token, no host namespace and no service links", () => {
        assert.deepEqual(pod.securityContext, { runAsNonRoot: true, seccompProfile: { type: "RuntimeDefault" } })
        assert.equal(pod.automountServiceAccountToken, false)
        assert.equal(pod.hostNetwork, false)
        assert.equal(pod.hostPID, false)
        assert.equal(pod.hostIPC, false)
        assert.equal(pod.enableServiceLinks, false)
        assert.equal(pod.serviceAccountName, undefined)
        assert.deepEqual(pod.volumes, [])
    })

    it("locks the container: no escalation, read-only root, every capability dropped, never privileged", () => {
        assert.deepEqual(container.securityContext, { runAsNonRoot: true, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, privileged: false, capabilities: { drop: ["ALL"] } })
        assert.equal(container.name, "job")
        assert.equal(container.image, IMAGE)
        assert.equal(container.imagePullPolicy, "IfNotPresent")
    })

    it("labels the Job and the pod as the package's own", () => {
        assert.equal(job.metadata?.labels?.[MANAGED_BY_LABEL], MANAGED_BY)
        assert.equal(job.spec?.template.metadata?.labels?.[MANAGED_BY_LABEL], MANAGED_BY)
        assert.deepEqual(job.metadata.annotations, {})
    })

    it("never carries a host path volume or a second container", () => {
        const text = JSON.stringify(job)
        assert.equal(text.includes("hostPath"), false)
        assert.equal(pod.containers.length, 1)
    })
})

describe("jobManifest mapping", () => {
    const spec: JobSpec = {
        ...base,
        command: ["node"],
        args: ["dist/import.js", "--all"],
        env: { MODE: "full" },
        secretEnv: { DATABASE_URL: { secret: "import-db", key: "url" } },
        resources: { requests: { cpu: "250m", memory: "256Mi" }, limits: { cpu: "1", memory: "1Gi" } },
        activeDeadlineSeconds: 900,
        ttlSecondsAfterFinished: 60,
        backoffLimit: 2,
        serviceAccountName: "import-runner",
        runAsUser: 10_001,
        runAsGroup: 10_001,
        labels: { "app.kubernetes.io/name": "import", tenant: "t-1" },
        annotations: { "starci.dev/requested-by": "user 42" },
        volumes: [{ name: "tmp", mountPath: "/tmp", sizeLimit: "64Mi" }, { name: "cache", mountPath: "/var/cache/app", sizeLimit: "128Mi", medium: "Memory" }],
        network: { labels: { "network.starci.dev/egress": "database" } },
    }
    const job = jobManifest(spec, "import-abcdefgh", "jobs")
    const pod = podOf(job)
    const container = containerOf(job)

    it("maps the command, arguments, plain and Secret environment and resources", () => {
        assert.deepEqual(container.command, ["node"])
        assert.deepEqual(container.args, ["dist/import.js", "--all"])
        assert.deepEqual(container.env, [
            { name: "MODE", value: "full" },
            { name: "DATABASE_URL", valueFrom: { secretKeyRef: { name: "import-db", key: "url", optional: false } } },
        ])
        assert.deepEqual(container.resources, { requests: { cpu: "250m", memory: "256Mi" }, limits: { cpu: "1", memory: "1Gi" } })
    })

    it("maps the limits of time and retries, the service account and the user, keeping the token unmounted", () => {
        assert.equal(job.spec?.activeDeadlineSeconds, 900)
        assert.equal(job.spec.ttlSecondsAfterFinished, 60)
        assert.equal(job.spec.backoffLimit, 2)
        assert.equal(pod.serviceAccountName, "import-runner")
        assert.equal(pod.automountServiceAccountToken, false)
        assert.deepEqual(pod.securityContext, { runAsNonRoot: true, seccompProfile: { type: "RuntimeDefault" }, runAsUser: 10_001, runAsGroup: 10_001 })
    })

    it("maps bounded scratch directories and their mounts", () => {
        assert.deepEqual(pod.volumes, [
            { name: "tmp", emptyDir: { sizeLimit: "64Mi" } },
            { name: "cache", emptyDir: { sizeLimit: "128Mi", medium: "Memory" } },
        ])
        assert.deepEqual(container.volumeMounts, [
            { name: "tmp", mountPath: "/tmp" },
            { name: "cache", mountPath: "/var/cache/app" },
        ])
    })

    it("puts labels and annotations on the Job and the pod, and the network labels on the pod alone", () => {
        assert.deepEqual(job.metadata?.labels, { "app.kubernetes.io/name": "import", tenant: "t-1", [MANAGED_BY_LABEL]: MANAGED_BY })
        assert.deepEqual(job.spec?.template.metadata?.labels, { "network.starci.dev/egress": "database", "app.kubernetes.io/name": "import", tenant: "t-1", [MANAGED_BY_LABEL]: MANAGED_BY })
        assert.deepEqual(job.metadata.annotations, { "starci.dev/requested-by": "user 42" })
        assert.deepEqual(job.spec.template.metadata.annotations, { "starci.dev/requested-by": "user 42" })
    })
})

describe("jobManifest unsafe", () => {
    it("switches each default off only through unsafe, and records which and why", () => {
        const job = jobManifest(
            {
                ...base,
                runAsUser: 0,
                unsafe: {
                    reason: "legacy installer writes to /usr",
                    runAsRoot: true,
                    writableRootFilesystem: true,
                    allowPrivilegeEscalation: true,
                    automountServiceAccountToken: true,
                    seccompUnconfined: true,
                    addCapabilities: ["NET_BIND_SERVICE"],
                },
            },
            "import-abcdefgh",
            "jobs",
        )
        const pod = podOf(job)
        assert.deepEqual(pod.securityContext, { runAsNonRoot: false, seccompProfile: { type: "Unconfined" }, runAsUser: 0 })
        assert.equal(pod.automountServiceAccountToken, true)
        assert.deepEqual(containerOf(job).securityContext, {
            runAsNonRoot: false,
            allowPrivilegeEscalation: true,
            readOnlyRootFilesystem: false,
            privileged: false,
            capabilities: { drop: ["ALL"], add: ["NET_BIND_SERVICE"] },
        })
        assert.equal(
            job.metadata?.annotations?.[UNSAFE_ANNOTATION],
            "runAsRoot,writableRootFilesystem,allowPrivilegeEscalation,automountServiceAccountToken,seccompUnconfined,addCapabilities=NET_BIND_SERVICE; legacy installer writes to /usr",
        )
        assert.equal(pod.restartPolicy, "Never")
        assert.equal(pod.hostNetwork, false)
    })

    it("keeps every other default when unsafe switches one off", () => {
        const job = jobManifest({ ...base, unsafe: { reason: "needs a writable /etc", writableRootFilesystem: true } }, "import-abcdefgh", "jobs")
        assert.deepEqual(containerOf(job).securityContext, { runAsNonRoot: true, allowPrivilegeEscalation: false, readOnlyRootFilesystem: false, privileged: false, capabilities: { drop: ["ALL"] } })
        assert.equal(podOf(job).automountServiceAccountToken, false)
    })

    it("refuses an unsafe with no reason, switching nothing, or adding ALL or SYS_ADMIN, and a root user without runAsRoot", () => {
        refused({ ...base, unsafe: { reason: " ", runAsRoot: true } }, "unsafe.reason")
        refused({ ...base, unsafe: { reason: "a\nb", runAsRoot: true } }, "unsafe.reason")
        refused({ ...base, unsafe: { reason: "nothing" } }, "unsafe")
        refused({ ...base, unsafe: { reason: "x", addCapabilities: ["ALL"] } }, "unsafe.addCapabilities")
        refused({ ...base, unsafe: { reason: "x", addCapabilities: ["SYS_ADMIN"] } }, "unsafe.addCapabilities")
        refused({ ...base, unsafe: { reason: "x", addCapabilities: ["net_admin"] } }, "unsafe.addCapabilities")
        refused({ ...base, runAsUser: 0 }, "runAsUser")
        refused({ ...base, annotations: { [UNSAFE_ANNOTATION]: "forged" } }, "annotations")
    })
})

describe("jobManifest checks", () => {
    it("refuses an image without a digest unless allowTag, and with allowTag a missing or latest tag", () => {
        refused({ ...base, image: "ghcr.io/starci/worker:1.2.3" }, "image")
        refused({ ...base, image: "ghcr.io/starci/worker", allowTag: true }, "image")
        refused({ ...base, image: "ghcr.io/starci/worker:latest", allowTag: true }, "image")
        refused({ ...base, image: "localhost:5000/worker", allowTag: true }, "image")
        refused({ ...base, image: "Not An Image" }, "image")
        assert.equal(containerOf(jobManifest({ ...base, image: "ghcr.io/starci/worker:1.2.3", allowTag: true }, "import-abcdefgh", "jobs")).image, "ghcr.io/starci/worker:1.2.3")
        assert.equal(containerOf(jobManifest({ ...base, image: `localhost:5000/worker:2@${DIGEST}` }, "import-abcdefgh", "jobs")).image, `localhost:5000/worker:2@${DIGEST}`)
    })

    it("refuses labels and annotations that break the key and value rules or use a reserved prefix", () => {
        refused({ ...base, labels: { "Bad Key": "x" } }, "labels")
        refused({ ...base, labels: { ok: "-bad" } }, "labels")
        refused({ ...base, labels: { ok: "x".repeat(64) } }, "labels")
        refused({ ...base, labels: { "kubernetes.io/role": "x" } }, "labels")
        refused({ ...base, labels: { "node.k8s.io/x": "x" } }, "labels")
        refused({ ...base, labels: { [MANAGED_BY_LABEL]: "someone" } }, "labels")
        refused({ ...base, labels: { "/name": "x" } }, "labels")
        refused({ ...base, network: { labels: { "batch.kubernetes.io/job-name": "x" } } }, "network.labels")
        refused({ ...base, annotations: { "kubernetes.io/change-cause": "x" } }, "annotations")
        refused({ ...base, annotations: { big: "x".repeat(262_145) } }, "annotations")
        assert.ok(jobManifest({ ...base, labels: { "app.kubernetes.io/part-of": "", "a.b/c_d.e": "V-1_x.y" } }, "import-abcdefgh", "jobs"))
    })

    it("refuses bad environment names, a name in both env and secretEnv, and a bad Secret reference", () => {
        refused({ ...base, env: { "1BAD": "x" } }, "env")
        refused({ ...base, env: { A: "1" }, secretEnv: { A: { secret: "s", key: "k" } } }, "env")
        refused({ ...base, secretEnv: { A: { secret: "Bad_Secret", key: "k" } } }, "secretEnv.secret")
        refused({ ...base, secretEnv: { A: { secret: "s", key: "a/b" } } }, "key")
    })

    it("refuses quantities, limits and volumes outside the rules", () => {
        refused({ ...base, resources: { limits: { memory: "1 GB" } } }, "resources.limits.memory")
        refused({ ...base, resources: { requests: { cpu: "-1" } } }, "resources.requests.cpu")
        refused({ ...base, activeDeadlineSeconds: 0 }, "activeDeadlineSeconds")
        refused({ ...base, ttlSecondsAfterFinished: 1.5 }, "ttlSecondsAfterFinished")
        refused({ ...base, backoffLimit: 11 }, "backoffLimit")
        refused({ ...base, volumes: [{ name: "tmp", mountPath: "tmp", sizeLimit: "1Mi" }] }, "volumes.mountPath")
        refused({ ...base, volumes: [{ name: "tmp", mountPath: "/", sizeLimit: "1Mi" }] }, "volumes.mountPath")
        refused({ ...base, volumes: [{ name: "tmp", mountPath: "/a/../etc", sizeLimit: "1Mi" }] }, "volumes.mountPath")
        refused({ ...base, volumes: [{ name: "tmp", mountPath: "/tmp", sizeLimit: "lots" }] }, "volumes.sizeLimit")
        refused({ ...base, volumes: [{ name: "Tmp", mountPath: "/tmp", sizeLimit: "1Mi" }] }, "volumes.name")
        refused({ ...base, volumes: [{ name: "a", mountPath: "/tmp", sizeLimit: "1Mi" }, { name: "b", mountPath: "/tmp", sizeLimit: "1Mi" }] }, "volumes")
        refused({ ...base, serviceAccountName: "Runner" }, "serviceAccountName")
        refused({ ...base, runAsGroup: -1 }, "runAsGroup")
    })

    it("refuses a bad namespace or name", () => {
        assert.throws(() => jobManifest(base, "import-abcdefgh", "Jobs"), KubernetesError)
        assert.throws(() => jobManifest(base, "x".repeat(64), "jobs"), KubernetesError)
    })
})

describe("jobNameOf", () => {
    it("appends a dash and 8 random lowercase letters and digits", () => {
        assert.match(jobNameOf("import"), /^import-[a-z0-9]{8}$/u)
        assert.equal(jobNameOf("import", () => new Uint8Array([0, 1, 2, 25, 26, 35, 36, 255])), "import-abcz09ad")
        assert.notEqual(jobNameOf("x"), jobNameOf("x"))
    })

    it("refuses a prefix over 50 characters or that is not an RFC 1123 label", () => {
        assert.throws(() => jobNameOf("x".repeat(51)), KubernetesError)
        assert.throws(() => jobNameOf("Import"), KubernetesError)
        assert.throws(() => jobNameOf("import-"), KubernetesError)
        assert.equal(jobNameOf("x".repeat(50)).length, 59)
    })
})
