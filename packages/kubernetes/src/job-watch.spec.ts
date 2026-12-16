import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { V1Job, V1JobList } from "@kubernetes/client-node"
import { offApis } from "./client.ts"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import { FakeApis, FakeClock, FakeTimer, apiFailure, settle, testSettings, watchRefusal } from "./fake-apis.spec.ts"
import type { JobWatchEvent, JobWatchOptions, KubernetesJobWatch } from "./job-spec.ts"
import { asJob, isGone, resourceVersionOf, watchFailure } from "./job-watch.ts"
import { KubernetesJobs } from "./jobs.ts"

const OWN = "app.kubernetes.io/managed-by=starci-kubernetes"

const job = (name: string, resourceVersion: string, status: V1Job["status"] = {}): V1Job => ({
    metadata: { name, namespace: "jobs", uid: `uid-${name}`, resourceVersion, labels: { "app.kubernetes.io/managed-by": "starci-kubernetes" } },
    status,
})
const running = (name: string, resourceVersion: string): V1Job => job(name, resourceVersion, { active: 1, ready: 1 })
const succeeded = (name: string, resourceVersion: string): V1Job => job(name, resourceVersion, { succeeded: 1, conditions: [{ type: "Complete", status: "True" }] })
const failed = (name: string, resourceVersion: string): V1Job => job(name, resourceVersion, { failed: 1, conditions: [{ type: "Failed", status: "True", reason: "DeadlineExceeded" }] })
const list = (resourceVersion: string, ...items: V1Job[]): V1JobList => ({ metadata: { resourceVersion }, items })
const gone = { kind: "Status", status: "Failure", code: 410, reason: "Expired", message: "too old resource version: 100 (200)" }

/** A watch over the fakes, with the events it delivered and the errors it reported. */
interface Rig {
    readonly apis: FakeApis
    readonly timer: FakeTimer
    readonly clock: FakeClock
    readonly jobs: KubernetesJobs
    readonly events: string[]
    readonly errors: KubernetesError[]
    readonly watch: KubernetesJobWatch
}

const rig = async (
    setUp: (apis: FakeApis) => void = () => undefined,
    options: Omit<JobWatchOptions, "onError"> = {},
    handler: (event: JobWatchEvent) => Promise<void> | void = () => undefined,
    random: () => number = () => 0.5,
): Promise<Rig> => {
    const apis = new FakeApis()
    apis.watchRefusedWith = null
    setUp(apis)
    const timer = new FakeTimer()
    const clock = new FakeClock()
    const jobs = new KubernetesJobs(apis, testSettings(clock, 1_000, timer, random))
    const events: string[] = []
    const errors: KubernetesError[] = []
    const watch = await jobs.watch(
        {
            ...options,
            onError: (error) => {
                errors.push(error)
            },
        },
        async (event) => {
            events.push(`${event.type} ${event.job.name} ${event.job.phase}`)
            await handler(event)
        },
    )
    await settle()
    return { apis, timer, clock, jobs, events, errors, watch }
}

const rejection = async (action: Promise<unknown>): Promise<KubernetesError> => {
    try {
        await action
    } catch (error) {
        assert.ok(error instanceof KubernetesError, String(error))
        return error
    }
    return assert.fail("the call should have been refused")
}

describe("KubernetesJobs.watch: list, then watch from the list", () => {
    it("lists the package's Jobs, delivers every one (a finished one as added then finished), then streams from the list's resource version", async () => {
        const { apis, events, watch } = await rig((fake) => {
            fake.jobList = list("100", running("a", "90"), succeeded("b", "95"))
        }, { labelSelector: "tenant=t-1" })
        assert.deepEqual(events, ["added a running", "added b succeeded", "finished b succeeded"])
        assert.deepEqual(apis.callsOf("listNamespacedJob")[0]?.param, { namespace: "jobs", labelSelector: `${OWN},tenant=t-1`, limit: 500 })
        const stream = apis.stream()
        assert.equal(stream.path, "/apis/batch/v1/namespaces/jobs/jobs")
        assert.deepEqual(stream.query, { labelSelector: `${OWN},tenant=t-1`, allowWatchBookmarks: true, timeoutSeconds: 300, resourceVersion: "100" })
        assert.equal(watch.state().connected, true)
        assert.equal(watch.state().reconnects, 0)
        assert.ok(watch.state().lastEventAt instanceof Date)
        await watch.stop()
    })

    it("follows the list's continue tokens and resumes from the last page's resource version", async () => {
        const { apis, events, watch } = await rig((fake) => {
            fake.jobPages = [{ metadata: { resourceVersion: "100", _continue: "page-2" }, items: [running("a", "90")] }, list("100", running("b", "91"))]
        })
        assert.deepEqual(events, ["added a running", "added b running"])
        assert.deepEqual(apis.callsOf("listNamespacedJob")[1]?.param, { namespace: "jobs", labelSelector: OWN, limit: 500, _continue: "page-2" })
        assert.equal(apis.stream().query.resourceVersion, "100")
        await watch.stop()
    })

    it("delivers finished exactly once, changed for any other change, nothing for an unchanged object, and removed on delete", async () => {
        const { apis, events, watch } = await rig((fake) => {
            fake.jobList = list("100", running("a", "90"))
        })
        const stream = apis.stream()
        stream.send("MODIFIED", running("a", "101"))
        stream.send("MODIFIED", job("a", "102", { active: 1, ready: 0 }))
        stream.send("MODIFIED", failed("a", "103"))
        stream.send("MODIFIED", job("a", "104", { failed: 2, conditions: [{ type: "Failed", status: "True", reason: "DeadlineExceeded" }] }))
        stream.send("ADDED", succeeded("c", "105"))
        stream.send("DELETED", failed("a", "106"))
        stream.send("DELETED", succeeded("d", "107"))
        stream.send("ADDED", "not an object")
        await settle()
        // Order holds per Job; the queues of different Jobs interleave.
        const of = (name: string): string[] => events.filter((event) => event.split(" ")[1] === name)
        assert.deepEqual(of("a"), ["added a running", "changed a pending", "finished a failed", "changed a failed", "removed a failed"])
        assert.deepEqual(of("c"), ["added c succeeded", "finished c succeeded"])
        assert.deepEqual(of("d"), ["finished d succeeded", "removed d succeeded"])
        assert.equal(events.length, 9)
        await watch.stop()
    })

    it("keys a Job without a uid by its name", async () => {
        const nameless = { metadata: { name: "e", resourceVersion: "90" }, status: {} }
        const { apis, events, watch } = await rig((fake) => {
            fake.jobList = list("100", nameless)
        })
        apis.stream().send("MODIFIED", { ...nameless, status: { succeeded: 1, conditions: [{ type: "Complete", status: "True" }] } })
        await settle()
        assert.deepEqual(events, ["added e pending", "finished e succeeded"])
        await watch.stop()
    })
})

describe("KubernetesJobs.watch: reconnects", () => {
    it("reopens a stream that ended, after the backoff, from the last event's or bookmark's resource version, without listing again", async () => {
        const { apis, timer, events, errors, watch } = await rig((fake) => {
            fake.jobList = list("100", running("a", "90"))
        })
        const first = apis.stream()
        first.send("MODIFIED", running("a", "120"))
        first.send("BOOKMARK", { kind: "Job", metadata: { resourceVersion: "150" } })
        first.end()
        assert.equal(watch.state().connected, false)
        assert.equal(timer.fire(), 750)
        await settle()
        assert.equal(apis.streams.length, 2)
        assert.equal(apis.stream().query.resourceVersion, "150")
        assert.equal(apis.callsOf("listNamespacedJob").length, 1)
        assert.deepEqual(watch.state(), { connected: true, lastEventAt: watch.state().lastEventAt, reconnects: 1, lastError: null, stopped: false })
        assert.deepEqual(errors, [])
        assert.deepEqual(events, ["added a running"])
        await watch.stop()
    })

    it("backs off exponentially with jitter, capped at maxMs, while the stream is refused, and starts over once the API answers", async () => {
        const draws = [0, 0.999, 0, 0.999, 0, 0.5]
        const { apis, timer, errors, watch } = await rig(
            (fake) => {
                fake.jobList = list("100")
                fake.watchStatus = 500
            },
            { backoff: { initialMs: 100, maxMs: 400 } },
            () => undefined,
            () => draws.shift() ?? 0,
        )
        const delays: number[] = []
        for (let attempt = 0; attempt < 5; attempt += 1) {
            delays.push(timer.fire())
            await settle()
            apis.stream().end(watchRefusal(503))
        }
        assert.deepEqual(delays, [50, 200, 200, 400, 200])
        assert.equal(errors.length, 6)
        assert.equal(errors[0]?.code, KUBERNETES_ERROR_CODES.Unavailable)
        assert.equal(errors[0].status, 500)
        assert.equal(watch.state().lastError, KUBERNETES_ERROR_CODES.Unavailable)
        assert.equal(watch.state().reconnects, 5)
        // An event resets the attempts: the next wait is drawn from the first ceiling again.
        timer.fire()
        await settle()
        apis.stream().send("BOOKMARK", { metadata: { resourceVersion: "300" } })
        apis.stream().end()
        assert.equal(timer.fire(), 50)
        // A clean end of an open stream that heard nothing starts over too (the server's timeoutSeconds in a quiet namespace).
        await settle()
        apis.stream().end(watchRefusal(500))
        timer.fire()
        await settle()
        apis.stream().end()
        assert.equal(timer.fire(), 50)
        await watch.stop()
    })

    it("drops a stream silent past timeoutSeconds plus the margin, reports KUBERNETES_TIMEOUT and reconnects", async () => {
        const { apis, timer, errors, watch } = await rig((fake) => {
            fake.jobList = list("100")
        }, { timeoutSeconds: 60 })
        const first = apis.stream()
        assert.equal(first.query.timeoutSeconds, 60)
        assert.equal(timer.fire(), 90_000)
        assert.equal(first.aborted, true)
        assert.equal(errors[0]?.code, KUBERNETES_ERROR_CODES.Timeout)
        timer.fire()
        await settle()
        assert.equal(apis.streams.length, 2)
        await watch.stop()
    })

    it("reports an ERROR event that is not 410 and reconnects from the same resource version", async () => {
        const { apis, timer, errors, watch } = await rig((fake) => {
            fake.jobList = list("100")
        })
        apis.stream().send("ERROR", { kind: "Status", code: 500, message: "etcd leader changed" })
        assert.equal(apis.streams[0]?.aborted, true)
        assert.equal(errors[0]?.code, KUBERNETES_ERROR_CODES.Unavailable)
        assert.equal(errors[0].detail, "etcd leader changed")
        timer.fire()
        await settle()
        assert.equal(apis.stream().query.resourceVersion, "100")
        assert.equal(apis.callsOf("listNamespacedJob").length, 1)
        await watch.stop()
    })

    it("bounds the opening of a stream by requestTimeoutMs and closes a stream that opens late", async () => {
        const apis = new FakeApis()
        apis.watchRefusedWith = null
        apis.jobList = list("100")
        apis.watchHang = true
        const timer = new FakeTimer()
        const errors: KubernetesError[] = []
        const watch = await new KubernetesJobs(apis, testSettings(new FakeClock(), 5, timer)).watch(
            {
                onError: (error) => {
                    errors.push(error)
                },
            },
            () => undefined,
        )
        assert.equal(errors[0]?.code, KUBERNETES_ERROR_CODES.Timeout)
        assert.equal(timer.pending().length, 1)
        apis.openLate()
        await settle()
        assert.equal(apis.stream().aborted, true)
        await watch.stop()
    })
})

describe("KubernetesJobs.watch: 410 Gone", () => {
    it("on an expired resource version, lists again and diffs: a Job that finished meanwhile gets finished, one deleted meanwhile gets removed", async () => {
        const { apis, timer, events, errors, watch } = await rig((fake) => {
            fake.jobList = list("100", running("a", "90"), running("b", "91"), running("c", "92"))
        })
        apis.jobList = list("300", succeeded("a", "250"), running("c", "92"), running("new", "260"))
        apis.stream().send("ERROR", gone)
        assert.equal(apis.streams[0]?.aborted, true)
        timer.fire()
        await settle()
        assert.deepEqual(events.slice(3), ["finished a succeeded", "added new running", "removed b running"])
        assert.equal(apis.callsOf("listNamespacedJob").length, 2)
        assert.equal(apis.stream().query.resourceVersion, "300")
        assert.deepEqual(errors, [])
        assert.equal(watch.state().lastError, null)
        await watch.stop()
    })

    it("lists again when the API refuses to resume a stream with 410", async () => {
        const { apis, timer, events, watch } = await rig((fake) => {
            fake.jobList = list("100", running("a", "90"))
        })
        apis.stream().end()
        apis.watchStatus = 410
        apis.jobList = list("400", failed("a", "390"))
        timer.fire()
        await settle()
        timer.fire()
        await settle()
        assert.deepEqual(events, ["added a running", "finished a failed"])
        assert.equal(apis.callsOf("listNamespacedJob").length, 2)
        assert.equal(apis.stream().query.resourceVersion, "400")
        await watch.stop()
    })

    it("retries a failed re-list with backoff and reports it", async () => {
        const { apis, timer, errors, watch } = await rig((fake) => {
            fake.jobList = list("100")
        })
        apis.stream().send("ERROR", gone)
        apis.listFailures = [apiFailure(503, "unavailable", "ServiceUnavailable")]
        timer.fire()
        await settle()
        assert.equal(errors[0]?.code, KUBERNETES_ERROR_CODES.Unavailable)
        assert.equal(errors[0].context.operation, "jobs.watch.list")
        assert.equal(timer.fire(), 1_500)
        await settle()
        assert.equal(apis.callsOf("listNamespacedJob").length, 3)
        assert.equal(watch.state().connected, true)
        await watch.stop()
    })
})

describe("KubernetesJobs.watch: handlers", () => {
    it("catches a handler that throws or rejects, reports KUBERNETES_HANDLER_FAILED, and keeps delivering; an onError that throws is ignored", async () => {
        const apis = new FakeApis()
        apis.watchRefusedWith = null
        apis.jobList = list("100", running("a", "90"), running("b", "91"))
        const seen: string[] = []
        const errors: KubernetesError[] = []
        const watch = await new KubernetesJobs(apis, testSettings()).watch(
            {
                onError: (error) => {
                    errors.push(error)
                    throw new Error("onError broke too")
                },
            },
            (event) => {
                seen.push(`${event.type} ${event.job.name}`)
                if (event.job.name === "a") throw new Error("handler broke")
                if (event.type === "finished") return Promise.reject(new Error("async handler broke"))
                return undefined
            },
        )
        apis.stream().send("MODIFIED", succeeded("b", "101"))
        await settle()
        assert.deepEqual(seen, ["added a", "added b", "finished b"])
        assert.deepEqual(errors.map((error) => [error.code, error.kind, error.detail, error.context.name, error.context.event]), [
            [KUBERNETES_ERROR_CODES.HandlerFailed, "internal", "handler broke", "a", "added"],
            [KUBERNETES_ERROR_CODES.HandlerFailed, "internal", "async handler broke", "b", "finished"],
        ])
        assert.ok(errors[0]?.cause instanceof Error)
        assert.equal(watch.state().lastError, null)
        await watch.stop()
    })

    it("serializes the calls of one Job in order while other Jobs go on", async () => {
        const releases: (() => void)[] = []
        const started: string[] = []
        const finished: string[] = []
        const { apis, watch } = await rig(
            (fake) => {
                fake.jobList = list("100", running("a", "90"))
            },
            {},
            async (event) => {
                started.push(`${event.type} ${event.job.name}`)
                if (event.job.name === "a") {
                    await new Promise<void>((resolve) => {
                        releases.push(resolve)
                    })
                }
                finished.push(`${event.type} ${event.job.name}`)
            },
        )
        apis.stream().send("MODIFIED", succeeded("a", "101"))
        apis.stream().send("ADDED", running("b", "102"))
        await settle()
        assert.deepEqual(started, ["added a", "added b"])
        assert.deepEqual(finished, ["added b"])
        releases.shift()?.()
        await settle()
        assert.deepEqual(started, ["added a", "added b", "finished a"])
        releases.shift()?.()
        await settle()
        assert.deepEqual(finished, ["added b", "added a", "finished a"])
        await watch.stop()
    })
})

describe("KubernetesJobs.watch: stop and refusals", () => {
    it("stop aborts the stream and every timer, waits for the handler call in progress, drops the rest, and is idempotent", async () => {
        let release = (): void => undefined
        const { apis, timer, events, watch } = await rig(
            (fake) => {
                fake.jobList = list("100", running("a", "90"))
            },
            {},
            async (event) => {
                if (event.type === "added") {
                    await new Promise<void>((resolve) => {
                        release = resolve
                    })
                }
            },
        )
        apis.stream().send("MODIFIED", succeeded("a", "101"))
        const stopped = watch.stop()
        assert.equal(watch.stop(), stopped)
        assert.equal(apis.stream().aborted, true)
        assert.deepEqual(timer.pending(), [])
        let settledYet = false
        void stopped.then(() => {
            settledYet = true
        })
        await settle()
        assert.equal(settledYet, false)
        release()
        await stopped
        assert.deepEqual(events, ["added a running"])
        assert.equal(watch.state().stopped, true)
        assert.equal(watch.state().connected, false)
        apis.stream().send("MODIFIED", failed("a", "102"))
        await settle()
        assert.deepEqual(events, ["added a running"])
    })

    it("stop during a backoff cancels the reconnect; a stopped watch never reopens", async () => {
        const { apis, timer, watch } = await rig((fake) => {
            fake.jobList = list("100")
        })
        apis.stream().end()
        assert.equal(timer.pending().length, 1)
        await watch.stop()
        assert.deepEqual(timer.pending(), [])
        assert.equal(apis.streams.length, 1)
    })

    it("stop during a list waits for it and opens no stream", async () => {
        const apis = new FakeApis()
        apis.watchRefusedWith = null
        apis.jobList = list("100")
        const timer = new FakeTimer()
        const watch = await new KubernetesJobs(apis, testSettings(new FakeClock(), 1_000, timer)).watch({}, () => undefined)
        apis.stream().send("ERROR", gone)
        let answer: (value: V1JobList) => void = () => undefined
        apis.batch.listNamespacedJob = () =>
            new Promise<V1JobList>((resolve) => {
                answer = resolve
            })
        timer.fire()
        const stopped = watch.stop()
        answer(list("200", running("x", "150")))
        await stopped
        assert.equal(apis.streams.length, 1)
    })

    it("refuses with KUBERNETES_OFF when the module is off, and with the first list's refusal when no retry can mend it", async () => {
        const off = new KubernetesJobs(offApis(), testSettings())
        assert.equal((await rejection(off.watch({}, () => undefined))).code, KUBERNETES_ERROR_CODES.Off)
        await assert.rejects(offApis().watch.watch("/", {}, () => undefined, () => undefined), { code: "KUBERNETES_OFF" })
        const apis = new FakeApis()
        apis.failWith = apiFailure(403, 'jobs.batch is forbidden: cannot list resource "jobs"')
        const timer = new FakeTimer()
        const jobs = new KubernetesJobs(apis, testSettings(new FakeClock(), 1_000, timer))
        const forbidden = await rejection(jobs.watch({}, () => undefined))
        assert.equal(forbidden.code, KUBERNETES_ERROR_CODES.Forbidden)
        assert.deepEqual(timer.pending(), [])
        await jobs.onModuleDestroy()
    })

    it("starts on a first list that failed for a while, reports it, and lists again after the backoff", async () => {
        const apis = new FakeApis()
        apis.watchRefusedWith = null
        apis.jobList = list("100", running("a", "90"))
        apis.listFailures = [apiFailure(503, "unavailable", "ServiceUnavailable")]
        const timer = new FakeTimer()
        const errors: KubernetesError[] = []
        const events: string[] = []
        const watch = await new KubernetesJobs(apis, testSettings(new FakeClock(), 1_000, timer)).watch(
            {
                onError: (error) => {
                    errors.push(error)
                },
            },
            (event) => {
                events.push(event.type)
            },
        )
        assert.equal(watch.state().lastError, KUBERNETES_ERROR_CODES.Unavailable)
        assert.equal(watch.state().connected, false)
        assert.equal(errors.length, 1)
        assert.equal(timer.fire(), 750)
        await settle()
        assert.deepEqual(events, ["added"])
        assert.equal(watch.state().connected, true)
        await watch.stop()
    })

    it("refuses a bad selector, timeout or backoff before calling", async () => {
        const apis = new FakeApis()
        const jobs = new KubernetesJobs(apis, testSettings())
        for (const options of [{ labelSelector: "a=b\nc=d" }, { timeoutSeconds: 0 }, { timeoutSeconds: 3_601 }, { backoff: { initialMs: 0 } }, { backoff: { initialMs: 500, maxMs: 100 } }]) {
            assert.equal((await rejection(jobs.watch(options, () => undefined))).code, KUBERNETES_ERROR_CODES.SpecInvalid, JSON.stringify(options))
        }
        assert.equal(apis.calls.length, 0)
    })

    it("onModuleDestroy stops every running watch", async () => {
        const apis = new FakeApis()
        apis.watchRefusedWith = null
        apis.jobList = list("100")
        const jobs = new KubernetesJobs(apis, testSettings())
        const first = await jobs.watch({}, () => undefined)
        const second = await jobs.watch({ labelSelector: "tenant=t-2" }, () => undefined)
        await jobs.onModuleDestroy()
        assert.equal(first.state().stopped, true)
        assert.equal(second.state().stopped, true)
        assert.ok(apis.streams.every((stream) => stream.aborted))
    })
})

describe("watch helpers", () => {
    it("read a watch event's object, its resource version and a 410, and map what ends a stream", () => {
        assert.equal(asJob(null), null)
        assert.equal(asJob({ kind: "Job" }), null)
        assert.equal(resourceVersionOf({ metadata: { resourceVersion: "" } }), null)
        assert.equal(resourceVersionOf({ metadata: { resourceVersion: "7" } }), "7")
        assert.equal(isGone(watchRefusal(410)), true)
        assert.equal(isGone(gone), true)
        assert.equal(isGone(watchRefusal(500)), false)
        const refused = watchFailure(watchRefusal(403), { namespace: "jobs" })
        assert.deepEqual([refused.code, refused.status, refused.context.operation], [KUBERNETES_ERROR_CODES.Forbidden, 403, "jobs.watch"])
        assert.equal(watchFailure({ statusCode: 429 }, {}).detail, "")
        assert.equal(watchFailure(Object.assign(new Error("reset"), { code: "ECONNRESET" }), {}).code, KUBERNETES_ERROR_CODES.Unavailable)
        assert.equal(watchFailure("odd", {}).code, KUBERNETES_ERROR_CODES.Unknown)
    })
})
