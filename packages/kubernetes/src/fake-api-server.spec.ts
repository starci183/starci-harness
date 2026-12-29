import { createServer } from "node:http"
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http"
import { createServer as createSecureServer } from "node:https"
import { createRequire } from "node:module"
import type { AddressInfo } from "node:net"
import type { Duplex } from "node:stream"

/** One accepted WebSocket of the fake API server, as a spec drives it. */
export interface WireSocket {
    readonly protocol: string
    send(data: Buffer): void
    close(): void
    terminate(): void
    on(event: "message", listener: (data: Buffer) => void): unknown
    on(event: "close", listener: () => void): unknown
}

/** One request or upgrade the fake API server received. */
export interface SeenRequest {
    readonly method: string
    readonly url: URL
    readonly authorization: string | undefined
}

/** What a spec answers to requests and upgrades; a number refuses an upgrade with that HTTP status. */
export interface FakeApiRoutes {
    request(url: URL, response: ServerResponse, request: IncomingMessage): void
    upgrade?(url: URL): number | ((socket: WireSocket) => void)
}

/** A running fake API server on 127.0.0.1. */
export interface FakeApi {
    readonly url: string
    readonly port: number
    readonly seen: SeenRequest[]
    close(): Promise<void>
}

/** The part of the client's `ws` the server uses. */
interface WsModule {
    readonly WebSocketServer: new (options: { readonly noServer: true }) => {
        handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer, callback: (accepted: WireSocket) => void): void
    }
}

/** The `ws` the client installed for itself, so the package needs no dependency of its own. */
const requireClient = createRequire(createRequire(import.meta.url).resolve("@kubernetes/client-node/package.json"))
const ws = requireClient("ws") as WsModule

/** Starts a fake API server on a free port of 127.0.0.1, over TLS when a key and certificate are given. */
export const startFakeApi = async (routes: FakeApiRoutes, tls?: { readonly key: string; readonly cert: string }): Promise<FakeApi> => {
    const seen: SeenRequest[] = []
    const open = new Set<WireSocket>()
    const sockets = new ws.WebSocketServer({ noServer: true })
    const scheme = tls === undefined ? "http" : "https"
    let base = `${scheme}://127.0.0.1`
    const see = (request: IncomingMessage): URL => {
        const url = new URL(request.url ?? "/", base)
        seen.push({ method: request.method ?? "", url, authorization: request.headers.authorization })
        return url
    }
    const answer: RequestListener = (request, response) => {
        routes.request(see(request), response, request)
    }
    const server = tls === undefined ? createServer(answer) : createSecureServer({ key: tls.key, cert: tls.cert }, answer)
    server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
        const route = routes.upgrade?.(see(request)) ?? 404
        if (typeof route === "number") {
            socket.on("error", () => undefined)
            socket.end(`HTTP/1.1 ${String(route)} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
            return
        }
        sockets.handleUpgrade(request, socket, head, (accepted) => {
            open.add(accepted)
            accepted.on("close", () => {
                open.delete(accepted)
            })
            route(accepted)
        })
    })
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject)
        server.listen(0, "127.0.0.1", resolve)
    })
    const { port } = server.address() as AddressInfo
    base = `${base}:${String(port)}`
    return {
        url: base,
        port,
        seen,
        close: () =>
            new Promise<void>((resolve, reject) => {
                for (const socket of open) socket.terminate()
                server.closeAllConnections()
                server.close((error) => {
                    if (error === undefined) resolve()
                    else reject(error)
                })
            }),
    }
}
