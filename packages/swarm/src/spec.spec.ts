import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { SWARM_ERROR_CODES, isSwarmError } from "./errors.ts"
import { DEADLINE_LABEL, JOB_LABEL, buildJobService, jobNameOf } from "./spec.ts"
import type { SwarmJobSpec } from "./spec.ts"

const DIGEST = `registry.example/tools/migrate@sha256:${"a".repeat(64)}`
const AT = Date.UTC(2026, 0, 1)
const base: SwarmJobSpec = { namePrefix: "migrate", image: DIGEST }
const build = (spec: Partial<SwarmJobSpec>): ReturnType<typeof buildJobService> => buildJobService({ ...base, ...spec }, "migrate-abcd1234", AT)
const refused = (spec: Partial<SwarmJobSpec>, field: string): void => {
    assert.throws(() => build(spec), (error: unknown) => isSwarmError(error, SWARM_ERROR_CODES.SpecInvalid) && error.context.field === field)
}

describe("the service-create body of a job", () => {
    it("sets every secure default when the spec names only a prefix and an image", () => {
        const body = build({})
        assert.deepEqual(body, {
            Name: "migrate-abcd1234",
            Labels: { [JOB_LABEL]: "true" },
            TaskTemplate: {
                ContainerSpec: {
                    Image: DIGEST,
                    Env: [],
                    User: "65534:65534",
                    ReadOnly: true,
                    Privileges: { NoNewPrivileges: true, Seccomp: { Mode: "default" }, AppArmor: { Mode: "default" } },
                    CapabilityDrop: ["ALL"],
                    CapabilityAdd: [],
                    Mounts: [],
                    Secrets: [],
                    Init: true,
                    TTY: false,
                },
                Resources: { Limits: { NanoCPUs: 1_000_000_000, MemoryBytes: 512 * 1024 * 1024, Pids: 256 }, Reservations: {} },
                RestartPolicy: { Condition: "none", MaxAttempts: 0 },
                Placement: { Constraints: [] },
                Networks: [],
                LogDriver: { Name: "json-file", Options: { "max-size": "10m", "max-file": "2" } },
            },
            Mode: { ReplicatedJob: { MaxConcurrent: 1, TotalCompletions: 1 } },
        })
        assert.equal(JSON.stringify(body).includes("\"bind\""), false)
        assert.equal(JSON.stringify(body).includes("docker.sock"), false)
    })

    it("carries the spec's command, env, secrets, resources, deadline, networks, labels, tmpfs and placement", () => {
        const body = build({
            command: ["/bin/migrate"],
            args: ["up", "--all"],
            env: { LOG_LEVEL: "info" },
            secretRefs: [{ secret: { id: "sec1", name: "db-url-v1-x" }, target: "db_url" }, { secret: { id: "sec2", name: "token-v1-y" }, target: "token", mode: 0o440 }],
            resources: { limits: { cpus: 0.5, memoryBytes: 128 * 1024 * 1024, pids: 64 }, reservations: { cpus: 0.25, memoryBytes: 64 * 1024 * 1024 } },
            deadlineSeconds: 600,
            networks: ["jobs-net"],
            labels: { team: "data" },
            tmpfs: [{ target: "/tmp/", sizeBytes: 16 * 1024 * 1024, mode: 0o1777 }],
            placement: ["node.labels.pool==jobs"],
            user: "1000:2000",
            workingDir: "/work",
        })
        const container = body.TaskTemplate.ContainerSpec
        assert.deepEqual([container.Command, container.Args, container.Env, container.Dir, container.User], [["/bin/migrate"], ["up", "--all"], ["LOG_LEVEL=info"], "/work", "1000:2000"])
        assert.deepEqual(container.Secrets, [
            { File: { Name: "db_url", UID: "1000", GID: "2000", Mode: 0o400 }, SecretID: "sec1", SecretName: "db-url-v1-x" },
            { File: { Name: "token", UID: "1000", GID: "2000", Mode: 0o440 }, SecretID: "sec2", SecretName: "token-v1-y" },
        ])
        assert.deepEqual(container.Mounts, [{ Type: "tmpfs", Target: "/tmp", TmpfsOptions: { SizeBytes: 16 * 1024 * 1024, Mode: 0o1777 } }])
        assert.deepEqual(body.TaskTemplate.Resources, {
            Limits: { NanoCPUs: 500_000_000, MemoryBytes: 128 * 1024 * 1024, Pids: 64 },
            Reservations: { NanoCPUs: 250_000_000, MemoryBytes: 64 * 1024 * 1024 },
        })
        assert.deepEqual(body.TaskTemplate.Networks, [{ Target: "jobs-net" }])
        assert.deepEqual(body.TaskTemplate.Placement, { Constraints: ["node.labels.pool==jobs"] })
        assert.deepEqual(body.Labels, { team: "data", [JOB_LABEL]: "true", [DEADLINE_LABEL]: String(AT + 600_000) })
        assert.equal(container.ReadOnly, true)
        assert.deepEqual(container.CapabilityDrop, ["ALL"])
    })

    it("weakens a default only through the named unsafe switch", () => {
        const body = build({ user: "0", allowTag: true, image: "alpine:3.21", unsafe: { allowRoot: true, writableRootFilesystem: true, addCapabilities: ["CAP_NET_BIND_SERVICE"], unlimitedPids: true }, resources: { limits: { pids: 0 } } })
        const container = body.TaskTemplate.ContainerSpec
        assert.deepEqual([container.User, container.ReadOnly, container.CapabilityDrop, container.CapabilityAdd, container.Image], ["0", false, ["ALL"], ["CAP_NET_BIND_SERVICE"], "alpine:3.21"])
        assert.equal(body.TaskTemplate.Resources.Limits.Pids, 0)
    })

    it("refuses what would weaken isolation without its switch", () => {
        refused({ image: "alpine:3.21" }, "image")
        refused({ image: "alpine" }, "image")
        refused({ user: "0" }, "user")
        refused({ user: "1000:0" }, "user")
        refused({ user: "root" }, "user")
        refused({ user: "app" }, "user")
        refused({ resources: { limits: { pids: 0 } } }, "resources.limits.pids")
        refused({ unsafe: { addCapabilities: ["CAP_SYS_ADMIN"] } }, "unsafe.addCapabilities.0")
        refused({ unsafe: { addCapabilities: ["net_raw"] } }, "unsafe.addCapabilities.0")
        refused({ networks: ["host"] }, "networks.0")
        refused({ networks: ["Bridge"] }, "networks.0")
        refused({ networks: [" "] }, "networks.0")
        refused({ labels: { "starci.swarm.job": "false" } }, "labels.starci.swarm.job")
        refused({ labels: { "bad key": "x" } }, "labels.bad key")
    })

    it("refuses tmpfs over the root, system paths, the secrets folder or the Docker socket, and tmpfs without a size", () => {
        for (const target of ["/", "/proc", "/sys/fs", "/dev", "/run/secrets", "/run/secrets/x", "/var/run", "/var/run/docker.sock", "/run/docker.sock", "relative", "/a/../b"]) {
            refused({ tmpfs: [{ target, sizeBytes: 1024 }] }, "tmpfs.0.target")
        }
        refused({ tmpfs: [{ target: "/tmp", sizeBytes: 0 }] }, "tmpfs.0.sizeBytes")
        refused({ tmpfs: [{ target: "/tmp", sizeBytes: 1.5 }] }, "tmpfs.0.sizeBytes")
        refused({ tmpfs: [{ target: "/tmp", sizeBytes: 1024, mode: -1 }] }, "tmpfs.0.mode")
    })

    it("refuses malformed fields", () => {
        refused({ env: { "1BAD": "x" } }, "env.1BAD")
        refused({ env: { OK: "a\u0000b" } }, "env.OK")
        refused({ secretRefs: [{ secret: { id: "s", name: "n" }, target: "../etc/passwd" }] }, "secretRefs.0.target")
        refused({ secretRefs: [{ secret: { id: "s", name: "n" }, target: "a..b" }] }, "secretRefs.0.target")
        refused({ secretRefs: [{ secret: { id: "s", name: "n" }, target: "a" }, { secret: { id: "t", name: "m" }, target: "a" }] }, "secretRefs.1.target")
        refused({ secretRefs: [{ secret: { id: "", name: "n" }, target: "a" }] }, "secretRefs.0.secret")
        refused({ secretRefs: [{ secret: { id: "s", name: "n" }, target: "a", mode: 0o1000 }] }, "secretRefs.0.mode")
        refused({ resources: { limits: { cpus: 0 } } }, "resources.limits.cpus")
        refused({ resources: { limits: { memoryBytes: 1024 } } }, "resources.limits.memoryBytes")
        refused({ resources: { reservations: { cpus: -1 } } }, "resources.reservations.cpus")
        refused({ resources: { reservations: { memoryBytes: 0 } } }, "resources.reservations.memoryBytes")
        refused({ deadlineSeconds: 0 }, "deadlineSeconds")
        refused({ command: [] }, "command")
        refused({ workingDir: "work" }, "workingDir")
        refused({ placement: [""] }, "placement.0")
    })

    it("names a job by its prefix and a suffix within Swarm's 63 characters", () => {
        assert.equal(jobNameOf("migrate", "abcd1234"), "migrate-abcd1234")
        assert.ok(jobNameOf(`a${"b".repeat(39)}`, "f".repeat(16)).length <= 63)
        for (const prefix of ["", "Migrate", "1job", "a_b", "a".repeat(41)]) assert.throws(() => jobNameOf(prefix, "abcd"), { code: SWARM_ERROR_CODES.SpecInvalid })
        assert.throws(() => jobNameOf("ok", "AB"), { code: SWARM_ERROR_CODES.SpecInvalid })
    })
})
