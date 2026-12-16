/** One HTTP request to the Engine API, its path already versioned (`/v1.44/services/create`). */
export interface EngineRequest {
    readonly method: "GET" | "POST" | "DELETE"
    /** The versioned path with its query string. */
    readonly path: string
    /** The JSON body, already serialised. Never logged by the package. */
    readonly body?: string
    /** The most response bytes to read; the rest is dropped and `truncated` set. For a stream, the most bytes of a refusal's body. */
    readonly maxBytes: number
}

/** The Engine's answer. */
export interface EngineResponse {
    readonly status: number
    /** The `Content-Type` header, lowercased, or the empty string. */
    readonly contentType: string
    readonly body: Uint8Array
    /** True when the body was longer than `maxBytes` and was cut. */
    readonly truncated: boolean
}

/**
 * The Engine's answer to a streaming request (`GET /events`), once its headers arrived. A 2xx stream hands each chunk
 * to the caller as it comes and `ended` settles when the stream does; any other status carries its body (cut at
 * `maxBytes`) and `ended` is already resolved.
 */
export interface EngineStreamResponse extends EngineResponse {
    /** Resolves when the Engine ends the stream or the caller aborts it; rejects with SWARM_UNAVAILABLE when the connection breaks. */
    readonly ended: Promise<void>
}

/**
 * The one port the package reaches the Engine through: Node's HTTP client over a socket, a pipe or TCP with TLS in
 * production, a scripted engine in specs. A connection that fails rejects with SWARM_UNAVAILABLE and a call that runs
 * past its time with SWARM_TIMEOUT; any HTTP status resolves.
 */
export interface EngineTransport {
    send(request: EngineRequest): Promise<EngineResponse>
    /**
     * Opens a long-lived response (`GET /events`) and resolves once its headers arrived (within the request time; past
     * it SWARM_TIMEOUT). Each body chunk of a 2xx answer goes to `onChunk`; `signal` closes the stream, after which
     * `ended` resolves and no chunk follows.
     */
    stream(request: EngineRequest, onChunk: (chunk: Uint8Array) => void, signal: AbortSignal): Promise<EngineStreamResponse>
}
