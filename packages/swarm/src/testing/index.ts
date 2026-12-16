import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { isPlainRecord } from "@starci/common"
import type { EngineRequest, EngineResponse, EngineTransport } from "../engine/transport.ts"
import type { EngineJsonObject, EngineService, EngineTask, EngineTaskState } from "../engine/types.ts"
import { createSwarm } from "../swarm.providers.ts"
import type { Swarm } from "../swarm.providers.ts"
import { SWARM_JOBS, SWARM_SECRETS, SWARM_SERVICES } from "../swarm.decorators.ts"
import type { SwarmClock, SwarmOptions } from "../swarm.options.ts"

/** A clock whose `sleep` moves time at once; `onSleep` lets a spec change the engine while a `wait` sleeps. */
export class FakeSwarmClock implements SwarmClock {
    #at: number
    /** Every sleep asked for, in milliseconds. */
    readonly sleeps: number[] = []
    /** Called after each sleep with the new time in epoch milliseconds. */
    onSleep: ((now: number) => void) | undefined

    constructor(start: number = Date.UTC(2026, 0, 1)) {
        this.#at = start
    }

    now(): Date {
        return new Date(this.#at)
    }

    sleep(milliseconds: number): Promise<void> {
        this.sleeps.push(milliseconds)
        this.#at += milliseconds
        this.onSleep?.(this.#at)
        return Promise.resolve()
    }

    /** Moves time forward. */
    advance(milliseconds: number): void {
        this.#at += milliseconds
    }
}

/** A failure the fake engine answers once (or `times` times) for requests matching `method` and `path`. */
export interface FakeEngineFailure {
    readonly method?: EngineRequest["method"]
    /** Matched against the path without the version prefix. */
    readonly path: RegExp
    readonly status: number
    readonly message: string
    readonly times?: number
}

/** One line of a job's log. */
export interface FakeLogLine {
    readonly stream: "stdout" | "stderr"
    readonly text: string
}

/** A task as a spec sets it on the fake engine. */
export interface FakeTask {
    readonly state: EngineTaskState
    readonly createdAt?: string
    readonly timestamp?: string
    readonly err?: string
    readonly message?: string
    readonly exitCode?: number
}

/** A secret the fake engine holds; `data` is what the create body carried. */
export interface FakeSecret {
    readonly ID: string
    readonly Spec: FakeSecretSpec
    readonly data: Uint8Array
}

/** The spec of a held secret. */
export interface FakeSecretSpec {
    readonly Name: string
    readonly Labels: Readonly<Record<string, string>>
}

/** A request the fake engine received, its path split from the version. */
export interface FakeEngineCall {
    readonly method: EngineRequest["method"]
    readonly version: string
    readonly path: string
    readonly body: string | undefined
}

/** The version index of a held service, moved by every update. */
interface HeldVersion {
    Index: number
}

/** A service the fake engine holds. */
interface HeldService {
    ID: string
    Version: HeldVersion
    CreatedAt: string
    Spec: EngineJsonObject
}

/** Frames lines as the Engine's multiplexed stream: an 8-byte header `[type, 0, 0, 0, size (uint32 BE)]` and the payload. */
export const multiplexed = (lines: readonly FakeLogLine[]): Uint8Array =>
    Buffer.concat(
        lines.map((line) => {
            const payload = Buffer.from(`${line.text}\n`, "utf8")
            const header = Buffer.alloc(8)
            header.writeUInt8(line.stream === "stdout" ? 1 : 2, 0)
            header.writeUInt32BE(payload.byteLength, 4)
            return Buffer.concat([header, payload])
        }),
    )

const encoder = new TextEncoder()

const json = (status: number, value: unknown): EngineResponse => ({ status, contentType: "application/json", body: encoder.encode(JSON.stringify(value)), truncated: false })

const filtersOf = (query: URLSearchParams): Readonly<Record<string, readonly string[]>> => {
    const parsed: unknown = JSON.parse(query.get("filters") ?? "{}")
    if (!isPlainRecord(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, Array.isArray(value) ? value.map(String) : []]))
}

const labelsMatch = (labels: unknown, wanted: readonly string[]): boolean =>
    wanted.every((filter) => {
        if (!isPlainRecord(labels)) return false
        const [key = "", ...rest] = filter.split("=")
        return rest.length === 0 ? key in labels : labels[key] === rest.join("=")
    })

/**
 * An in-memory Engine API v1.44 behind the transport port: services with version indexes, tasks a spec sets, logs,
 * secrets, and failures a spec scripts. It answers the status codes and messages the v1.44 reference documents, and
 * "update out of sequence" for a stale version index, as swarmkit words it.
 */
export class FakeSwarmEngine implements EngineTransport {
    readonly services = new Map<string, HeldService>()
    readonly tasks = new Map<string, EngineTask[]>()
    readonly logs = new Map<string, Uint8Array>()
    readonly secrets = new Map<string, FakeSecret>()
    readonly calls: FakeEngineCall[] = []
    /** The next N updates find the version index moved by another writer. */
    concurrentWrites = 0
    readonly #failures: FakeEngineFailure[] = []
    readonly #remaining = new Map<FakeEngineFailure, number>()
    readonly #clock: SwarmClock
    #ids = 0

    constructor(clock: SwarmClock = new FakeSwarmClock()) {
        this.#clock = clock
    }

    /** Scripts a failure. */
    fail(failure: FakeEngineFailure): void {
        this.#failures.push(failure)
        this.#remaining.set(failure, failure.times ?? 1)
    }

    /** Sets the tasks of the service `nameOrId`. */
    setTasks(nameOrId: string, tasks: readonly FakeTask[]): void {
        const service = this.#find(nameOrId)
        if (service === undefined) throw new Error(`no service ${nameOrId}`)
        this.tasks.set(
            service.ID,
            tasks.map((task, index) => ({
                ID: `${service.ID}-t${String(index)}`,
                ServiceID: service.ID,
                CreatedAt: task.createdAt ?? service.CreatedAt,
                Status: {
                    State: task.state,
                    ...(task.timestamp === undefined ? {} : { Timestamp: task.timestamp }),
                    ...(task.err === undefined ? {} : { Err: task.err }),
                    ...(task.message === undefined ? {} : { Message: task.message }),
                    ...(task.exitCode === undefined ? {} : { ContainerStatus: { ExitCode: task.exitCode } }),
                },
            })),
        )
    }

    /** Sets the log of the service `nameOrId`, framed as the Engine frames it. */
    setLogs(nameOrId: string, lines: readonly FakeLogLine[]): void {
        const service = this.#find(nameOrId)
        if (service === undefined) throw new Error(`no service ${nameOrId}`)
        this.logs.set(service.ID, multiplexed(lines))
    }

    /** The service `nameOrId` as the engine holds it. */
    service(nameOrId: string): EngineService | undefined {
        return this.#find(nameOrId)
    }

    send(request: EngineRequest): Promise<EngineResponse> {
        const url = new URL(request.path, "http://docker")
        const [, version = "", ...rest] = url.pathname.split("/")
        const path = `/${rest.join("/")}`
        this.calls.push({ method: request.method, version, path: `${path}${url.search}`, body: request.body })
        const failure = this.#failures.find((candidate) => (candidate.method === undefined || candidate.method === request.method) && candidate.path.test(path) && (this.#remaining.get(candidate) ?? 0) > 0)
        if (failure !== undefined) {
            this.#remaining.set(failure, (this.#remaining.get(failure) ?? 1) - 1)
            return Promise.resolve(json(failure.status, { message: failure.message }))
        }
        return Promise.resolve(this.#route(request, path, url.searchParams))
    }

    #route(request: EngineRequest, path: string, query: URLSearchParams): EngineResponse {
        const parts = path.split("/").filter((part) => part !== "").map(decodeURIComponent)
        const [kind = "", id = "", action = ""] = parts
        if (kind === "services") return this.#services(request, id, action, query)
        if (kind === "tasks" && request.method === "GET") return this.#listTasks(query)
        if (kind === "secrets") return this.#secrets(request, id, query)
        return json(404, { message: "page not found" })
    }

    #services(request: EngineRequest, id: string, action: string, query: URLSearchParams): EngineResponse {
        if (request.method === "POST" && id === "create") return this.#createService(request.body ?? "{}")
        if (request.method === "GET" && id === "") {
            const labels = filtersOf(query).label ?? []
            return json(200, [...this.services.values()].filter((service) => labelsMatch(service.Spec.Labels, labels)))
        }
        const service = this.#find(id)
        if (service === undefined) return json(404, { message: `service ${id} not found` })
        if (request.method === "GET" && action === "") return json(200, service)
        if (request.method === "GET" && action === "logs") {
            const bytes = this.logs.get(service.ID) ?? new Uint8Array()
            const cut = bytes.byteLength > request.maxBytes
            return { status: 200, contentType: "application/vnd.docker.multiplexed-stream", body: cut ? bytes.subarray(0, request.maxBytes) : bytes, truncated: cut }
        }
        if (request.method === "POST" && action === "update") return this.#updateService(service, Number(query.get("version")), request.body ?? "{}")
        if (request.method === "DELETE" && action === "") {
            this.services.delete(service.ID)
            this.tasks.delete(service.ID)
            this.logs.delete(service.ID)
            return { status: 200, contentType: "", body: new Uint8Array(), truncated: false }
        }
        return json(404, { message: "page not found" })
    }

    #createService(body: string): EngineResponse {
        const parsed: unknown = JSON.parse(body)
        if (!isPlainRecord(parsed) || typeof parsed.Name !== "string") return json(400, { message: "invalid spec" })
        const name = parsed.Name
        if (this.#find(name) !== undefined) return json(409, { message: `rpc error: code = AlreadyExists desc = name conflicts with an existing object: service ${name} already exists` })
        this.#ids += 1
        const ID = `svc${String(this.#ids)}`
        // The body is the JSON the package serialised from its own typed spec.
        this.services.set(ID, { ID, Version: { Index: this.#ids * 10 }, CreatedAt: this.#clock.now().toISOString(), Spec: parsed as EngineJsonObject })
        return json(201, { ID, Warnings: null })
    }

    #updateService(service: HeldService, version: number, body: string): EngineResponse {
        if (this.concurrentWrites > 0) {
            this.concurrentWrites -= 1
            service.Version.Index += 1
        }
        if (version !== service.Version.Index) return json(500, { message: "rpc error: code = Unknown desc = update out of sequence" })
        // The body is the spec the package read and changed.
        service.Spec = JSON.parse(body) as EngineJsonObject
        service.Version.Index += 1
        return json(200, { Warnings: null })
    }

    #listTasks(query: URLSearchParams): EngineResponse {
        const names = filtersOf(query).service ?? []
        const found = names.map((name) => this.#find(name)).filter((service): service is HeldService => service !== undefined)
        return json(200, found.flatMap((service) => this.tasks.get(service.ID) ?? []))
    }

    #secrets(request: EngineRequest, id: string, query: URLSearchParams): EngineResponse {
        if (request.method === "POST" && id === "create") {
            const parsed: unknown = JSON.parse(request.body ?? "{}")
            if (!isPlainRecord(parsed) || typeof parsed.Name !== "string" || typeof parsed.Data !== "string") return json(400, { message: "invalid secret" })
            const name = parsed.Name
            if ([...this.secrets.values()].some((secret) => secret.Spec.Name === name)) return json(409, { message: `secret ${name} already exists` })
            this.#ids += 1
            const ID = `sec${String(this.#ids)}`
            const labels = isPlainRecord(parsed.Labels) ? Object.fromEntries(Object.entries(parsed.Labels).map(([key, value]) => [key, String(value)])) : {}
            this.secrets.set(ID, { ID, Spec: { Name: name, Labels: labels }, data: Buffer.from(parsed.Data, "base64") })
            return json(201, { ID })
        }
        if (request.method === "GET" && id === "") {
            const filters = filtersOf(query)
            const names = filters.name ?? []
            const ids = filters.id ?? []
            const listed = [...this.secrets.values()]
                .filter((secret) => names.every((name) => secret.Spec.Name.startsWith(name)) && ids.every((wanted) => secret.ID.startsWith(wanted)))
                .map((secret) => ({ ID: secret.ID, Spec: secret.Spec }))
            return json(200, listed)
        }
        const secret = this.secrets.get(id)
        if (secret === undefined) return json(404, { message: `secret ${id} not found` })
        if (request.method === "DELETE") {
            const user = [...this.services.values()].find((service) => JSON.stringify(service.Spec).includes(`"SecretID":"${secret.ID}"`))
            if (user !== undefined) return json(400, { message: `rpc error: code = InvalidArgument desc = secret '${secret.Spec.Name}' is in use by the following service: ${user.ID}` })
            this.secrets.delete(id)
            return { status: 204, contentType: "", body: new Uint8Array(), truncated: false }
        }
        return json(404, { message: "page not found" })
    }

    #find(nameOrId: string): HeldService | undefined {
        return this.services.get(nameOrId) ?? [...this.services.values()].find((service) => service.Spec.Name === nameOrId)
    }
}

/** The options a spec registers with: a socket connection (never opened: the fake engine is the transport), a fake clock and a fixed name suffix. */
export const swarmTestingOptions = (overrides: Partial<SwarmOptions> = {}): SwarmOptions => ({
    connection: { kind: "socket", path: "/nonexistent/fake-engine.sock" },
    clock: new FakeSwarmClock(),
    nameSuffix: () => "abcd1234",
    ...overrides,
})

/** The real adapters over a fake engine, for a spec. */
export interface TestSwarm extends Swarm {
    readonly engine: FakeSwarmEngine
    readonly clock: FakeSwarmClock
}

/** Builds the real adapters over a `FakeSwarmEngine`; nothing leaves the process. */
export const createTestSwarm = (overrides: Partial<SwarmOptions> = {}): TestSwarm => {
    const clock = overrides.clock instanceof FakeSwarmClock ? overrides.clock : new FakeSwarmClock()
    const engine = new FakeSwarmEngine(clock)
    return { ...createSwarm(swarmTestingOptions({ ...overrides, clock }), engine), engine, clock }
}

/** A Nest module that provides the adapters of `swarm` under their tokens, for a spec that composes real modules. */
export const swarmTestingModule = (swarm: Swarm = createTestSwarm()): DynamicModule => {
    class SwarmTestingModule {
        readonly swarm = swarm
    }
    Module({})(SwarmTestingModule)
    return {
        module: SwarmTestingModule,
        global: true,
        providers: [
            { provide: SWARM_JOBS, useValue: swarm.jobs },
            { provide: SWARM_SECRETS, useValue: swarm.secrets },
            { provide: SWARM_SERVICES, useValue: swarm.services },
        ],
        exports: [SWARM_JOBS, SWARM_SECRETS, SWARM_SERVICES],
    }
}
