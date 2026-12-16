/** One HTTP request to the Engine API, its path already versioned (`/v1.44/services/create`). */
export interface EngineRequest {
    readonly method: "GET" | "POST" | "DELETE"
    /** The versioned path with its query string. */
    readonly path: string
    /** The JSON body, already serialised. Never logged by the package. */
    readonly body?: string
    /** The most response bytes to read; the rest is dropped and `truncated` set. */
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
 * The one port the package reaches the Engine through: Node's HTTP client over a socket, a pipe or TCP with TLS in
 * production, a scripted engine in specs. A connection that fails rejects with SWARM_UNREACHABLE and a call that runs
 * past its time with SWARM_TIMEOUT; any HTTP status resolves.
 */
export interface EngineTransport {
    send(request: EngineRequest): Promise<EngineResponse>
}
