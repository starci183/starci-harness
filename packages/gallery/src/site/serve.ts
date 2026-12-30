// The built folder over HTTP on this computer's loopback only; a tunnel's host is named to be answered.
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import zlib from "node:zlib"

const TYPES: Readonly<Record<string, string>> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".webm": "video/webm",
    ".mp4": "video/mp4",
    ".ico": "image/x-icon",
    ".wasm": "application/wasm",
}

/** Whether a request's `Host` is this computer or a host that was named. */
export function isAllowed(host: string | undefined, allowed: readonly string[]): boolean {
    const name = (host ?? "").replace(/:\d+$/u, "").toLowerCase()
    return name === "localhost" || name === "127.0.0.1" || name === "[::1]" || allowed.includes(name)
}

/** The file an address names inside a folder, or null when it steps outside. */
export function fileAt(folder: string, url: string): string | null {
    let pathname: string
    try {
        pathname = decodeURIComponent(new URL(url, "http://gallery.invalid").pathname)
    } catch {
        return null
    }
    const root = path.resolve(folder)
    const file = path.join(root, pathname === "/" ? "index.html" : pathname)
    return file.startsWith(`${root}${path.sep}`) ? file : null
}

/** Answers one request with a file of the folder; `false` when there is none. */
export function send(folder: string, request: http.IncomingMessage, response: http.ServerResponse): boolean {
    const file = fileAt(folder, request.url ?? "/")
    if (file === null || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false
    const type = TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream"
    const isZipped = /text|json|javascript|svg/u.test(type) && (request.headers["accept-encoding"]?.toString() ?? "").includes("gzip")
    // a built asset is named by its content; everything else is asked again
    const isNamed = /\/assets\/[^/]+-[\w-]{8}\.\w+$/u.test(file.replaceAll("\\", "/"))
    response.writeHead(200, { "content-type": type, "cache-control": isNamed ? "public, max-age=31536000, immutable" : "no-cache", "x-content-type-options": "nosniff", ...(isZipped ? { "content-encoding": "gzip" } : {}) })
    const body = fs.readFileSync(file)
    response.end(isZipped ? zipped(file, body) : body)
    return true
}

const kept = new Map<string, { readonly at: number; readonly body: Buffer }>()

/** A file is packed once, and again only when it changes: a wall asks the same bundle for every frame. */
function zipped(file: string, body: Buffer): Buffer {
    const at = fs.statSync(file).mtimeMs
    const known = kept.get(file)
    if (known?.at === at) return known.body
    const packed = zlib.gzipSync(body)
    kept.set(file, { at, body: packed })
    return packed
}

export function serve(folder: string, port: number, allowed: readonly string[] = []): Promise<http.Server> {
    const server = http.createServer((request, response) => {
        if (!isAllowed(request.headers.host, allowed)) {
            response.writeHead(403)
            response.end("this host is not named (--allow-host)")
            return
        }
        if (!send(folder, request, response)) {
            response.writeHead(404)
            response.end("not here")
        }
    })
    return new Promise((done, fail) => {
        server.once("error", fail)
        server.listen(port, "127.0.0.1", () => {
            done(server)
        })
    })
}
