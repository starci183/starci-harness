import http from "node:http"
import https from "node:https"
import type { ClientRequest, IncomingMessage, RequestOptions } from "node:http"
import { SWARM_ERROR_CODES, SwarmError } from "../errors.ts"
import { DEFAULT_UNIX_SOCKET, DEFAULT_WINDOWS_PIPE, revealed } from "../swarm.options.ts"
import type { SwarmSocketConnection, SwarmTcpConnection } from "../swarm.options.ts"
import type { EngineRequest, EngineResponse, EngineStreamResponse, EngineTransport } from "./transport.ts"

/** The socket or pipe the Engine listens on when the connection names none. */
export const defaultSocketPath = (platform: NodeJS.Platform = process.platform): string => (platform === "win32" ? DEFAULT_WINDOWS_PIPE : DEFAULT_UNIX_SOCKET)

/** How one request is opened: over a socket path, or over TLS to a host and port. */
type Opener = (options: RequestOptions, onResponse: (response: IncomingMessage) => void) => ClientRequest

/** Reads a response up to `maxBytes`, cutting the rest. */
const readBody = (response: IncomingMessage, maxBytes: number): Promise<EngineResponse> =>
    new Promise((resolve, reject) => {
        const chunks: Buffer[] = []
        let size = 0
        let truncated = false
        const finish = (): void => {
            resolve({
                status: response.statusCode ?? 0,
                contentType: (response.headers["content-type"] ?? "").toLowerCase(),
                body: Buffer.concat(chunks),
                truncated,
            })
        }
        response.on("data", (chunk: Buffer) => {
            if (truncated) return
            const room = maxBytes - size
            if (chunk.byteLength > room) {
                chunks.push(chunk.subarray(0, room))
                size = maxBytes
                truncated = true
                response.destroy()
                finish()
                return
            }
            chunks.push(chunk)
            size += chunk.byteLength
        })
        response.on("end", finish)
        response.on("error", (cause) => {
            if (!truncated) reject(new SwarmError(SWARM_ERROR_CODES.Unavailable, { cause, context: { stage: "response" } }))
        })
    })

/**
 * The Engine API over Node's own HTTP client: a unix socket or a Windows named pipe (`socketPath`), or TCP with mutual
 * TLS (`https`, the certificate verified). No agent keeps connections open; every call has a deadline.
 */
export class HttpEngineTransport implements EngineTransport {
    readonly #open: Opener
    readonly #base: RequestOptions
    readonly #timeoutMs: number

    private constructor(open: Opener, base: RequestOptions, timeoutMs: number) {
        this.#open = open
        this.#base = base
        this.#timeoutMs = timeoutMs
    }

    /** The Engine on a unix socket or a named pipe. */
    static overSocket(connection: SwarmSocketConnection, timeoutMs: number): HttpEngineTransport {
        return new HttpEngineTransport((options, onResponse) => http.request(options, onResponse), { socketPath: connection.path ?? defaultSocketPath(), agent: false }, timeoutMs)
    }

    /** The Engine over TCP with mutual TLS; a certificate that does not verify fails the call. */
    static overTls(connection: SwarmTcpConnection, timeoutMs: number): HttpEngineTransport {
        const base: https.RequestOptions = {
            host: connection.host,
            port: connection.port,
            ca: revealed(connection.tls.ca),
            cert: revealed(connection.tls.cert),
            key: revealed(connection.tls.key),
            rejectUnauthorized: true,
            agent: false,
            ...(connection.tls.servername === undefined ? {} : { servername: connection.tls.servername }),
        }
        return new HttpEngineTransport((options, onResponse) => https.request(options, onResponse), base, timeoutMs)
    }

    send(request: EngineRequest): Promise<EngineResponse> {
        return new Promise((resolve, reject) => {
            const headers: http.OutgoingHttpHeaders = { Host: "docker", Accept: "application/json" }
            if (request.body !== undefined) {
                headers["Content-Type"] = "application/json"
                headers["Content-Length"] = Buffer.byteLength(request.body)
            }
            let settled = false
            const fail = (error: SwarmError): void => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                outgoing.destroy()
                reject(error)
            }
            const outgoing = this.#open({ ...this.#base, method: request.method, path: request.path, headers }, (response) => {
                readBody(response, request.maxBytes).then(
                    (answer) => {
                        if (settled) return
                        settled = true
                        clearTimeout(timer)
                        resolve(answer)
                    },
                    (error: unknown) => {
                        fail(error instanceof SwarmError ? error : new SwarmError(SWARM_ERROR_CODES.Unavailable, { cause: error }))
                    },
                )
            })
            const timer = setTimeout(() => {
                fail(new SwarmError(SWARM_ERROR_CODES.Timeout, { context: { operation: "engine-request", method: request.method, timeoutMs: this.#timeoutMs } }))
            }, this.#timeoutMs)
            outgoing.on("error", (cause) => {
                fail(new SwarmError(SWARM_ERROR_CODES.Unavailable, { cause, context: { stage: "connect", method: request.method } }))
            })
            outgoing.end(request.body)
        })
    }

    /**
     * Opens a long-lived GET (`/events`): the request time bounds the wait for the headers only. A 2xx body goes to
     * `onChunk` chunk by chunk until the Engine ends it (`ended` resolves), the connection breaks (`ended` rejects with
     * SWARM_UNAVAILABLE) or `signal` aborts it (`ended` resolves). Another status is read whole up to `maxBytes`.
     */
    stream(request: EngineRequest, onChunk: (chunk: Uint8Array) => void, signal: AbortSignal): Promise<EngineStreamResponse> {
        return new Promise((resolve, reject) => {
            if (signal.aborted) {
                reject(new SwarmError(SWARM_ERROR_CODES.Unavailable, { context: { stage: "aborted", method: request.method } }))
                return
            }
            let opened = false
            const fail = (error: SwarmError): void => {
                if (opened) return
                opened = true
                clearTimeout(timer)
                signal.removeEventListener("abort", onAbort)
                outgoing.destroy()
                reject(error)
            }
            const onAbort = (): void => {
                fail(new SwarmError(SWARM_ERROR_CODES.Unavailable, { context: { stage: "aborted", method: request.method } }))
            }
            const outgoing = this.#open({ ...this.#base, method: request.method, path: request.path, headers: { Host: "docker", Accept: "application/json" } }, (response) => {
                if (opened) {
                    response.destroy()
                    return
                }
                opened = true
                clearTimeout(timer)
                signal.removeEventListener("abort", onAbort)
                const status = response.statusCode ?? 0
                if (status < 200 || status >= 300) {
                    readBody(response, request.maxBytes).then(
                        (answer) => {
                            resolve({ ...answer, ended: Promise.resolve() })
                        },
                        (error: unknown) => {
                            reject(error instanceof SwarmError ? error : new SwarmError(SWARM_ERROR_CODES.Unavailable, { cause: error }))
                        },
                    )
                    return
                }
                const ended = new Promise<void>((done, broke) => {
                    let settled = false
                    const settle = (error?: SwarmError): void => {
                        if (settled) return
                        settled = true
                        signal.removeEventListener("abort", close)
                        if (error === undefined || signal.aborted) done()
                        else broke(error)
                    }
                    const close = (): void => {
                        response.destroy()
                        outgoing.destroy()
                        settle()
                    }
                    signal.addEventListener("abort", close, { once: true })
                    response.on("data", (chunk: Buffer) => {
                        if (!settled) onChunk(chunk)
                    })
                    response.on("end", () => {
                        settle()
                    })
                    response.on("error", (cause) => {
                        settle(new SwarmError(SWARM_ERROR_CODES.Unavailable, { cause, context: { stage: "stream", method: request.method } }))
                    })
                    response.on("close", () => {
                        settle(response.complete ? undefined : new SwarmError(SWARM_ERROR_CODES.Unavailable, { context: { stage: "stream", method: request.method, reason: "closed early" } }))
                    })
                })
                resolve({ status, contentType: (response.headers["content-type"] ?? "").toLowerCase(), body: new Uint8Array(), truncated: false, ended })
            })
            const timer = setTimeout(() => {
                fail(new SwarmError(SWARM_ERROR_CODES.Timeout, { context: { operation: "engine-stream", method: request.method, timeoutMs: this.#timeoutMs } }))
            }, this.#timeoutMs)
            signal.addEventListener("abort", onAbort, { once: true })
            outgoing.on("error", (cause) => {
                fail(new SwarmError(SWARM_ERROR_CODES.Unavailable, { cause, context: { stage: "connect", method: request.method } }))
            })
            outgoing.end()
        })
    }
}
