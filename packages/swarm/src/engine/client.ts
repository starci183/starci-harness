import { isRecord } from "@starci/common"
import { SWARM_ERROR_CODES, SwarmError } from "../errors.ts"
import type { SwarmErrorCode } from "../errors.ts"
import type {
    EngineFilters,
    EngineJobServiceSpec,
    EngineJsonObject,
    EngineSecret,
    EngineSecretCreated,
    EngineSecretSpec,
    EngineService,
    EngineServiceCreated,
    EngineTask,
} from "./types.ts"
import type { EngineRequest, EngineResponse, EngineTransport } from "./transport.ts"

/** The most bytes a JSON answer may have; a list larger than this is an Engine the package does not expect. */
export const MAX_JSON_BYTES = 16 * 1024 * 1024
/** The longest Engine message an error carries in its context. */
const MAX_MESSAGE_LENGTH = 300

/** What an Engine call is, for its error context and for the status mapping of the few endpoints with their own meaning. */
type Operation =
    | "service-create"
    | "service-inspect"
    | "service-list"
    | "service-update"
    | "service-remove"
    | "service-logs"
    | "task-list"
    | "secret-create"
    | "secret-list"
    | "secret-remove"

/** Operations whose Engine message is dropped from errors: their request carried a secret value. */
const SECRET_BEARING: ReadonlySet<Operation> = new Set<Operation>(["secret-create"])

/** The answer of `GET /services/{id}/logs`, read up to a byte limit. */
export interface EngineLogs {
    /** The log bytes, demultiplexed when the Engine framed them. */
    readonly bytes: Uint8Array
    readonly truncated: boolean
}

/** What the logs call asks for. */
export interface EngineLogsQuery {
    readonly tail: number
    readonly maxBytes: number
}

const decoder = new TextDecoder()

const messageOf = (response: EngineResponse): string => {
    try {
        const parsed: unknown = JSON.parse(decoder.decode(response.body))
        if (isRecord(parsed) && typeof parsed.message === "string") return parsed.message.slice(0, MAX_MESSAGE_LENGTH)
    } catch {
        return decoder.decode(response.body.subarray(0, MAX_MESSAGE_LENGTH))
    }
    return ""
}

/** The code an Engine status means for an operation (API v1.44 responses; "update out of sequence" is the swarmkit text of a stale version index). */
export const codeOfStatus = (status: number, operation: Operation, message: string): SwarmErrorCode => {
    if (/update out of sequence/iu.test(message)) return SWARM_ERROR_CODES.VersionConflict
    if (status === 409 && operation === "service-update") return SWARM_ERROR_CODES.VersionConflict
    if (status === 409) return SWARM_ERROR_CODES.Conflict
    if (status === 404) return SWARM_ERROR_CODES.NotFound
    if (status === 403) return SWARM_ERROR_CODES.Forbidden
    if (status === 503) return SWARM_ERROR_CODES.NotManager
    if (status === 400 && operation === "secret-remove" && /in use/iu.test(message)) return SWARM_ERROR_CODES.Conflict
    if (status >= 400 && status < 500) return SWARM_ERROR_CODES.Rejected
    return SWARM_ERROR_CODES.Unknown
}

/**
 * Splits the Engine's multiplexed stream (`application/vnd.docker.multiplexed-stream`): frames of an 8-byte header
 * `[STREAM_TYPE, 0, 0, 0, SIZE1..SIZE4]` (size big-endian) and a payload. A frame cut by the byte limit keeps the bytes read.
 */
export const demultiplex = (bytes: Uint8Array): Uint8Array => {
    const parts: Uint8Array[] = []
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let offset = 0
    while (offset + 8 <= bytes.byteLength) {
        const size = view.getUint32(offset + 4, false)
        const start = offset + 8
        parts.push(bytes.subarray(start, Math.min(start + size, bytes.byteLength)))
        offset = start + size
    }
    return Buffer.concat(parts)
}

/**
 * The Engine API endpoints the package uses, typed, over one transport. Every path is prefixed with the API version;
 * every failure is a `SwarmError` whose context holds the operation, the status and the Engine's message (dropped for
 * secret-bearing calls), never a request body.
 */
export class EngineClient {
    readonly #transport: EngineTransport
    readonly #prefix: string
    readonly #on: boolean

    /** `on` false is the `off` connection: `ensureOn` refuses before any check or call. */
    constructor(transport: EngineTransport, apiVersion: string, on = true) {
        this.#transport = transport
        this.#prefix = `/v${apiVersion}`
        this.#on = on
    }

    /** Refuses with SWARM_OFF when the module was registered with `connection: { kind: "off" }`. */
    ensureOn(): void {
        if (!this.#on) throw new SwarmError(SWARM_ERROR_CODES.Off)
    }

    /** `POST /services/create`. */
    createService(spec: EngineJobServiceSpec): Promise<EngineServiceCreated> {
        return this.#json<EngineServiceCreated>("service-create", { method: "POST", path: "/services/create", body: JSON.stringify(spec) })
    }

    /** `GET /services/{id}`: by ID or name. */
    inspectService(idOrName: string): Promise<EngineService> {
        return this.#json<EngineService>("service-inspect", { method: "GET", path: `/services/${encodeURIComponent(idOrName)}` })
    }

    /** `GET /services?filters=`. */
    listServices(filters: EngineFilters): Promise<readonly EngineService[]> {
        return this.#json<readonly EngineService[]>("service-list", { method: "GET", path: `/services?filters=${encodeURIComponent(JSON.stringify(filters))}` })
    }

    /** `POST /services/{id}/update?version=`: the spec read with `version`, changed and sent back whole. */
    async updateService(id: string, version: number, spec: EngineJsonObject): Promise<void> {
        await this.#call("service-update", { method: "POST", path: `/services/${encodeURIComponent(id)}/update?version=${String(version)}`, body: JSON.stringify(spec) })
    }

    /** `DELETE /services/{id}`. */
    async removeService(idOrName: string): Promise<void> {
        await this.#call("service-remove", { method: "DELETE", path: `/services/${encodeURIComponent(idOrName)}` })
    }

    /** `GET /services/{id}/logs` with stdout and stderr, no follow, the last `tail` lines, at most `maxBytes`. */
    async serviceLogs(idOrName: string, query: EngineLogsQuery): Promise<EngineLogs> {
        const response = await this.#call("service-logs", {
            method: "GET",
            path: `/services/${encodeURIComponent(idOrName)}/logs?stdout=true&stderr=true&follow=false&timestamps=false&tail=${String(query.tail)}`,
            maxBytes: query.maxBytes,
        })
        const raw = response.contentType.startsWith("application/vnd.docker.raw-stream")
        return { bytes: raw ? response.body : demultiplex(response.body), truncated: response.truncated }
    }

    /** `GET /tasks?filters=`. */
    listTasks(filters: EngineFilters): Promise<readonly EngineTask[]> {
        return this.#json<readonly EngineTask[]>("task-list", { method: "GET", path: `/tasks?filters=${encodeURIComponent(JSON.stringify(filters))}` })
    }

    /** `POST /secrets/create`; answers the new secret's ID. */
    async createSecret(spec: EngineSecretSpec): Promise<string> {
        const created = await this.#json<EngineSecretCreated>("secret-create", { method: "POST", path: "/secrets/create", body: JSON.stringify(spec) })
        const id = created.ID ?? created.Id
        if (id === undefined || id === "") throw new SwarmError(SWARM_ERROR_CODES.Unknown, { context: { operation: "secret-create", reason: "no id in the answer" } })
        return id
    }

    /** `GET /secrets?filters=` (never carries data). */
    listSecrets(filters: EngineFilters): Promise<readonly EngineSecret[]> {
        return this.#json<readonly EngineSecret[]>("secret-list", { method: "GET", path: `/secrets?filters=${encodeURIComponent(JSON.stringify(filters))}` })
    }

    /** `DELETE /secrets/{id}`. */
    async removeSecret(id: string): Promise<void> {
        await this.#call("secret-remove", { method: "DELETE", path: `/secrets/${encodeURIComponent(id)}` })
    }

    async #json<T>(operation: Operation, request: PlainRequest): Promise<T> {
        const response = await this.#call(operation, request)
        if (response.truncated) throw new SwarmError(SWARM_ERROR_CODES.Unknown, { context: { operation, reason: "answer larger than the limit" } })
        try {
            // The Engine's documented response shape for this endpoint (API v1.44); the fields read are checked where they are used.
            return JSON.parse(decoder.decode(response.body)) as T
        } catch (cause) {
            throw new SwarmError(SWARM_ERROR_CODES.Unknown, { cause, context: { operation, reason: "answer is not JSON" } })
        }
    }

    async #call(operation: Operation, request: PlainRequest): Promise<EngineResponse> {
        const versioned: EngineRequest = {
            method: request.method,
            path: `${this.#prefix}${request.path}`,
            maxBytes: request.maxBytes ?? MAX_JSON_BYTES,
            ...(request.body === undefined ? {} : { body: request.body }),
        }
        const response = await this.#transport.send(versioned)
        if (response.status >= 200 && response.status < 300) return response
        const message = SECRET_BEARING.has(operation) ? "" : messageOf(response)
        throw new SwarmError(codeOfStatus(response.status, operation, message), { context: { operation, status: response.status, message } })
    }
}

/** A request before its path is versioned. */
interface PlainRequest {
    readonly method: EngineRequest["method"]
    readonly path: string
    readonly body?: string
    readonly maxBytes?: number
}
