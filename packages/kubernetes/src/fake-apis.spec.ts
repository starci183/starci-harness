import { ApiException, HttpMethod, RequestContext } from "@kubernetes/client-node"
import type { ConfigurationOptions, V1Job, V1JobList, V1Pod, V1PodList } from "@kubernetes/client-node"
import type { AppsApi, CoreApi, JobsApi, KubernetesApis } from "./client.ts"
import type { KubernetesClock, KubernetesSettings } from "./kubernetes.options.ts"

/** One call the fake received: the method, the object parameter and the request options. */
export interface RecordedCall {
    readonly method: string
    readonly param: unknown
    readonly options: ConfigurationOptions | undefined
}

/** A clock a spec moves: `sleep` advances it at once. */
export class FakeClock implements KubernetesClock {
    at: number
    readonly sleeps: number[] = []

    constructor(start = Date.UTC(2026, 11, 17, 8, 0, 0)) {
        this.at = start
    }

    now(): Date {
        return new Date(this.at)
    }

    sleep(milliseconds: number): Promise<void> {
        this.sleeps.push(milliseconds)
        this.at += milliseconds
        return Promise.resolve()
    }
}

/** An `ApiException` as the client throws it for an HTTP status, with a Status body. */
export const apiFailure = (code: number, message = "refused", reason = "Forbidden"): ApiException<string> =>
    new ApiException<string>(code, `HTTP-Code: ${String(code)}`, JSON.stringify({ kind: "Status", status: "Failure", message, reason, code }), {})

/**
 * The API clients replaced at the provider boundary: every call is recorded, answers come from the fields, `failWith` rejects the next
 * calls with that value, and `hang` never answers.
 */
export class FakeApis implements KubernetesApis {
    readonly calls: RecordedCall[] = []
    /** The Jobs `readNamespacedJob` answers, in order; the last one repeats. */
    jobReads: V1Job[] = []
    jobList: V1JobList = { items: [] }
    pods: V1Pod[] = []
    log = ""
    failWith: Error | null = null
    hang = false

    readonly batch: JobsApi = {
        createNamespacedJob: (param, options) => this.#answer("createNamespacedJob", param, options, (): V1Job => param.body),
        readNamespacedJob: (param, options) =>
            this.#answer("readNamespacedJob", param, options, (): V1Job => (this.jobReads.length > 1 ? this.jobReads.shift() : this.jobReads[0]) ?? {}),
        listNamespacedJob: (param, options) => this.#answer("listNamespacedJob", param, options, (): V1JobList => this.jobList),
        deleteNamespacedJob: (param, options) => this.#answer("deleteNamespacedJob", param, options, () => ({ kind: "Status", status: "Success" })),
    }

    readonly core: CoreApi = {
        listNamespacedPod: (param, options) => this.#answer("listNamespacedPod", param, options, (): V1PodList => ({ items: this.pods })),
        readNamespacedPodLog: (param, options) => this.#answer("readNamespacedPodLog", param, options, () => this.log),
        patchNamespacedSecret: (param, options) => this.#answer("patchNamespacedSecret", param, options, () => ({ metadata: { name: param.name } })),
    }

    readonly apps: AppsApi = {
        patchNamespacedDeployment: (param, options) => this.#answer("patchNamespacedDeployment", param, options, () => ({ metadata: { name: param.name } })),
        patchNamespacedStatefulSet: (param, options) => this.#answer("patchNamespacedStatefulSet", param, options, () => ({ metadata: { name: param.name } })),
    }

    /** The calls of one method. */
    callsOf(method: string): RecordedCall[] {
        return this.calls.filter((call) => call.method === method)
    }

    #answer<T>(method: string, param: unknown, options: ConfigurationOptions | undefined, value: () => T): Promise<T> {
        this.calls.push({ method, param, options })
        if (this.hang) return new Promise<T>(() => undefined)
        if (this.failWith !== null) return Promise.reject(this.failWith)
        return Promise.resolve(value())
    }
}

/** The settings of a spec: namespace `jobs`, a short request timeout and the fake clock. */
export const testSettings = (clock: KubernetesClock = new FakeClock(), requestTimeoutMs = 1_000): KubernetesSettings => ({ namespace: "jobs", requestTimeoutMs, pollIntervalMs: 2_000, clock })

/** The Content-Type the request options of a call set, by running their middleware on a request. */
export const contentTypeOf = async (options: ConfigurationOptions | undefined): Promise<string | undefined> => {
    const request = new RequestContext("https://api.test/apis", HttpMethod.PATCH)
    request.setHeaderParam("Content-Type", "application/json-patch+json")
    for (const middleware of options?.middleware ?? []) await middleware.pre(request).toPromise()
    return request.getHeaders()["Content-Type"]
}
