import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { isPlainRecord } from "@starci/common"
import { SWARM_ERROR_CODES, SwarmError } from "../errors.ts"
import type { EngineRequest, EngineResponse, EngineStreamResponse, EngineTransport } from "../engine/transport.ts"
import type { EngineEvent, EngineJsonObject, EngineService, EngineTask, EngineTaskState } from "../engine/types.ts"
import { createSwarm } from "../swarm.providers.ts"
import type { Swarm } from "../swarm.providers.ts"
import { SWARM_JOBS, SWARM_SECRETS, SWARM_SERVICES } from "../swarm.decorators.ts"
import type { SwarmClock, SwarmOptions, SwarmScheduled, SwarmTimers } from "../swarm.options.ts"

/** Lets every promise the fake engine and the adapters chained settle: a few turns of the event loop. */
export const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 3; turn += 1) {
        await new Promise<void>((resolve) => {
            setImmediate(resolve)
        })
    }
}

/** A callback a `FakeSwarmClock` holds until its time comes. */
interface Due {
    readonly at: number
    readonly order: number
    readonly run: () => void
}

/**
 * A clock and the timers of a watch, moved by hand. `sleep` moves time at once (`onSleep` lets a spec change the engine
 * while a `wait` sleeps) unless `holdSleeps` is set, when a sleep waits like a timer. `schedule` holds its callback until
 * `advance` or `tick` moves time past it.
 */
export class FakeSwarmClock implements SwarmClock, SwarmTimers {
    #at: number
    #order = 0
    readonly #due = new Set<Due>()
    /** Every sleep asked for, in milliseconds. */
    readonly sleeps: number[] = []
    /** Called after each sleep with the new time in epoch milliseconds. */
    onSleep: ((now: number) => void) | undefined
    /** When true, `sleep` resolves only once `advance` or `tick` moves time past it. */
    holdSleeps = false

    constructor(start: number = Date.UTC(2026, 0, 1)) {
        this.#at = start
    }

    now(): Date {
        return new Date(this.#at)
    }

    sleep(milliseconds: number): Promise<void> {
        this.sleeps.push(milliseconds)
        if (this.holdSleeps) {
            return new Promise((resolve) => {
                this.schedule(resolve, milliseconds)
            })
        }
        this.#at += milliseconds
        this.onSleep?.(this.#at)
        return Promise.resolve()
    }

    schedule(callback: () => void, milliseconds: number): SwarmScheduled {
        this.#order += 1
        const due: Due = { at: this.#at + milliseconds, order: this.#order, run: callback }
        this.#due.add(due)
        return {
            cancel: () => {
                this.#due.delete(due)
            },
        }
    }

    /** The delays, from now, of the callbacks and held sleeps still waiting, soonest first. */
    pending(): readonly number[] {
        return [...this.#due].sort(byTime).map((due) => due.at - this.#at)
    }

    /** Moves time forward and runs what fell due, without letting promises settle in between. */
    advance(milliseconds: number): void {
        const target = this.#at + milliseconds
        for (let due = this.#next(target); due !== undefined; due = this.#next(target)) {
            this.#due.delete(due)
            this.#at = due.at
            due.run()
        }
        this.#at = target
    }

    /** Moves time forward one due callback at a time, letting every promise settle after each, then at the end. */
    async tick(milliseconds: number): Promise<void> {
        const target = this.#at + milliseconds
        await settle()
        for (let due = this.#next(target); due !== undefined; due = this.#next(target)) {
            this.#due.delete(due)
            this.#at = due.at
            due.run()
            await settle()
        }
        this.#at = target
        await settle()
    }

    #next(target: number): Due | undefined {
        return [...this.#due].filter((due) => due.at <= target).sort(byTime)[0]
    }
}

const byTime = (left: Due, right: Due): number => left.at - right.at || left.order - right.order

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

/** An event a spec emits on the fake engine; the engine fills in the scope and times. */
export interface FakeEngineEvent {
    readonly type?: string
    readonly action: string
    readonly id: string
    readonly attributes?: Readonly<Record<string, string>>
}

/** An open `GET /events` stream of the fake engine. */
interface OpenStream {
    readonly filters: Readonly<Record<string, readonly string[]>>
    readonly onChunk: (chunk: Uint8Array) => void
    readonly finish: (error?: SwarmError) => void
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

const nameOf = (service: HeldService): string => (typeof service.Spec.Name === "string" ? service.Spec.Name : service.ID)

const json = (status: number, value: unknown): EngineResponse => ({ status, contentType: "application/json", body: encoder.encode(JSON.stringify(value)), truncated: false })

const filtersOf = (query: URLSearchParams): Readonly<Record<string, readonly string[]>> => {
    const parsed: unknown = JSON.parse(query.get("filters") ?? "{}")
    if (!isPlainRecord(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, Array.isArray(value) ? value.map(String) : []]))
}

/** Whether an event passes the `GET /events` filters the fake engine knows: type, scope, event (action), service (ID or name) and label (on the actor's attributes). */
const eventMatches = (event: EngineEvent, filters: Readonly<Record<string, readonly string[]>>): boolean => {
    const any = (key: string, test: (value: string) => boolean): boolean => {
        const values = filters[key] ?? []
        return values.length === 0 || values.some(test)
    }
    const attributes = event.Actor.Attributes ?? {}
    return (
        any("type", (value) => value === event.Type) &&
        any("scope", (value) => value === event.scope) &&
        any("event", (value) => value === event.Action) &&
        any("service", (value) => event.Type === "service" && (value === event.Actor.ID || value === attributes.name)) &&
        (filters.label ?? []).every((filter) => labelsMatch(attributes, [filter]))
    )
}

const labelsMatch = (labels: unknown, wanted: readonly string[]): boolean =>
    wanted.every((filter) => {
        if (!isPlainRecord(labels)) return false
        const [key = "", ...rest] = filter.split("=")
        return rest.length === 0 ? key in labels : labels[key] === rest.join("=")
    })

/**
 * An in-memory Engine API v1.44 behind the transport port: services with version indexes, tasks a spec sets, logs,
 * secrets, failures a spec scripts, and the `GET /events` stream: a service create, update or remove emits its event
 * (a task change emits none, as on a real Engine), the last `eventHistoryLimit` events are kept for `since`, and a spec
 * can emit, forget or cut the stream. It answers the status codes and messages the v1.44 reference documents, and
 * "update out of sequence" for a stale version index, as swarmkit words it.
 */
export class FakeSwarmEngine implements EngineTransport {
    readonly services = new Map<string, HeldService>()
    readonly tasks = new Map<string, EngineTask[]>()
    readonly logs = new Map<string, Uint8Array>()
    readonly secrets = new Map<string, FakeSecret>()
    readonly calls: FakeEngineCall[] = []
    /** The events kept for `since`, oldest first. */
    readonly events: EngineEvent[] = []
    /** How many events are kept for `since` (the Engine keeps 256). */
    eventHistoryLimit = 256
    readonly #streams = new Set<OpenStream>()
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

    /** How many `GET /events` streams are open. */
    get openStreams(): number {
        return this.#streams.size
    }

    /** Emits an event (a service one unless `type` says otherwise) to the open streams it passes and keeps it for `since`. */
    emit(event: FakeEngineEvent): EngineEvent {
        const at = this.#clock.now().getTime()
        const message: EngineEvent = {
            Type: event.type ?? "service",
            Action: event.action,
            Actor: { ID: event.id, Attributes: event.attributes ?? {} },
            scope: "swarm",
            time: Math.floor(at / 1000),
            timeNano: at * 1_000_000,
        }
        this.events.push(message)
        if (this.events.length > this.eventHistoryLimit) this.events.splice(0, this.events.length - this.eventHistoryLimit)
        for (const stream of this.#streams) if (eventMatches(message, stream.filters)) stream.onChunk(encoder.encode(`${JSON.stringify(message)}\n`))
        return message
    }

    /** Drops the events kept for `since`, as an Engine does once more than its limit happened while nobody listened. */
    forgetEvents(): void {
        this.events.length = 0
    }

    /** Ends every open stream: cleanly, or `broken` as a connection that drops. */
    endStreams(options: { readonly broken?: boolean } = {}): void {
        for (const stream of [...this.#streams]) stream.finish(options.broken === true ? new SwarmError(SWARM_ERROR_CODES.Unavailable, { context: { stage: "stream" } }) : undefined)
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

    stream(request: EngineRequest, onChunk: (chunk: Uint8Array) => void, signal: AbortSignal): Promise<EngineStreamResponse> {
        const url = new URL(request.path, "http://docker")
        const [, version = "", ...rest] = url.pathname.split("/")
        const path = `/${rest.join("/")}`
        this.calls.push({ method: request.method, version, path: `${path}${url.search}`, body: request.body })
        const failure = this.#failures.find((candidate) => (candidate.method === undefined || candidate.method === request.method) && candidate.path.test(path) && (this.#remaining.get(candidate) ?? 0) > 0)
        if (failure !== undefined) {
            this.#remaining.set(failure, (this.#remaining.get(failure) ?? 1) - 1)
            return Promise.resolve({ ...json(failure.status, { message: failure.message }), ended: Promise.resolve() })
        }
        if (request.method !== "GET" || path !== "/events") return Promise.resolve({ ...json(404, { message: "page not found" }), ended: Promise.resolve() })
        const filters = filtersOf(url.searchParams)
        const since = Number(url.searchParams.get("since") ?? "0")
        for (const event of this.events) if ((event.time ?? 0) >= since && eventMatches(event, filters)) onChunk(encoder.encode(`${JSON.stringify(event)}\n`))
        const ended = new Promise<void>((resolve, reject) => {
            const stream: OpenStream = {
                filters,
                onChunk,
                finish: (error) => {
                    if (!this.#streams.delete(stream)) return
                    signal.removeEventListener("abort", abort)
                    if (error === undefined) resolve()
                    else reject(error)
                },
            }
            const abort = (): void => {
                stream.finish()
            }
            this.#streams.add(stream)
            signal.addEventListener("abort", abort, { once: true })
            if (signal.aborted) abort()
        })
        return Promise.resolve({ status: 200, contentType: "application/json", body: new Uint8Array(), truncated: false, ended })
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
            this.emit({ action: "remove", id: service.ID, attributes: { name: nameOf(service) } })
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
        this.emit({ action: "create", id: ID, attributes: { name } })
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
        this.emit({ action: "update", id: service.ID, attributes: { name: nameOf(service) } })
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
    random: () => 0.5,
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
    return { ...createSwarm(swarmTestingOptions({ timers: clock, ...overrides, clock }), engine), engine, clock }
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
