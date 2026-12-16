// Network, clock, and local-web proxy arrangement for @starci/gallery/shooter.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { emptied } from "./entries.ts"
import type { ScreenStateFields } from "./entries.ts"
import type { PlaywrightContext } from "./playwright-types.ts"

export interface ArrangeOptions {
    readonly repoRoot: string
    readonly base: string
    readonly state: string
    readonly entry: ScreenStateFields
    readonly keepOperations: readonly string[]
    readonly localWeb?: string
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

interface GraphqlRequestBody {
    readonly operationName?: string
    readonly variables?: Record<string, unknown>
}

const parseGraphqlBody = (raw: unknown): GraphqlRequestBody => {
    if (!isRecord(raw)) return {}
    const operationName = typeof raw.operationName === "string" ? raw.operationName : undefined
    const variables = isRecord(raw.variables) ? raw.variables : undefined
    return {
        ...(operationName !== undefined ? { operationName } : {}),
        ...(variables !== undefined ? { variables } : {}),
    }
}

const varyKeyValue = (variables: Record<string, unknown> | undefined, key: string): string => {
    if (variables === undefined) return "undefined"
    const direct = variables[key]
    if (direct !== undefined) return typeof direct === "string" || typeof direct === "number" || typeof direct === "boolean" ? String(direct) : JSON.stringify(direct)
    const input = variables.input
    if (isRecord(input) && input[key] !== undefined) {
        const nested = input[key]
        return typeof nested === "string" || typeof nested === "number" || typeof nested === "boolean" ? String(nested) : JSON.stringify(nested)
    }
    return "undefined"
}

/** Resolves `$after`, `$vary`, and `$sequence` mock directives against the current request and history. */
export function resolveMockDirective(
    mock: unknown,
    body: GraphqlRequestBody,
    answered: ReadonlySet<string>,
    asked: Map<string, number>,
): unknown {
    let at: unknown = mock
    for (let step = 0; step < 8 && isRecord(at); step += 1) {
        if (typeof at.$after === "string") {
            at = answered.has(at.$after) ? at.then : at.else
        } else if (typeof at.$vary === "string") {
            const by = isRecord(at.by) ? at.by : {}
            const lookup = varyKeyValue(body.variables, at.$vary)
            at = lookup in by ? by[lookup] : at.else
        } else if (Array.isArray(at.$sequence)) {
            const op = body.operationName ?? ""
            const time = asked.get(op) ?? 0
            asked.set(op, time + 1)
            const seq: readonly unknown[] = at.$sequence
            at = seq.length === 0 ? undefined : seq[Math.min(time, seq.length - 1)]
        } else {
            break
        }
    }
    return at
}

/** Applies a dotted-path patch (or `+` to append to an array) in-place on a parsed JSON payload. */
export function applyJsonPatch(target: unknown, dottedPath: string, value: unknown): void {
    const keys = dottedPath.split(".")
    if (keys.length === 0) return
    let cursor: unknown = target
    for (let i = 0; i < keys.length - 1; i += 1) {
        const segment = keys[i]
        if (segment === undefined) return
        if (Array.isArray(cursor)) {
            const idx = Number(segment)
            if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) return
            cursor = cursor[idx]
        } else if (isRecord(cursor)) {
            cursor = cursor[segment]
        } else {
            return
        }
    }
    const last = keys[keys.length - 1]
    if (last === undefined) return
    if (last === "+" && Array.isArray(cursor)) {
        cursor.push(value)
    } else if (Array.isArray(cursor)) {
        const idx = Number(last)
        if (Number.isInteger(idx) && idx >= 0) cursor[idx] = value
    } else if (isRecord(cursor)) {
        cursor[last] = value
    }
}

/**
 * Installs network routes (RSC prefetch abort, REST mocks, GraphQL interception/patching/empty/error/loading),
 * optional `--local-web` HTTP + `/_next/` WebSocket proxy, and optional fixed clock (`entry.now`) on a Playwright context.
 */
export async function arrangeContext(context: PlaywrightContext, options: ArrangeOptions): Promise<void> {
    const { repoRoot, base, state, entry, keepOperations, localWeb } = options
    const answered = new Set<string>()
    const asked = new Map<string, number>()

    // Prevent parallel Next.js route prefetches from racing and replaying rotating refresh tokens.
    await context.route(
        (url) => url.searchParams.has("_rsc"),
        (route) => (route.request().headers()["next-router-prefetch"] === undefined ? route.continue() : route.abort()),
    )

    for (const answer of entry.rest ?? []) {
        await context.route(new RegExp(answer.match, "u"), (route) =>
            route.fulfill({
                status: answer.status ?? 200,
                contentType: answer.file === undefined ? "application/json" : (answer.contentType ?? "application/octet-stream"),
                headers: {
                    "access-control-allow-origin": base,
                    "access-control-allow-credentials": "true",
                    vary: "Origin",
                    ...(answer.headers ?? {}),
                },
                body: answer.file === undefined ? JSON.stringify(answer.json) : readFileSync(join(repoRoot, answer.file)),
            }),
        )
    }

    const keep = entry.keep ?? keepOperations
    await context.route(/\/graphql(\?|$)/u, async (route) => {
        const request = route.request()
        if (request.method() !== "POST") {
            await route.continue()
            return
        }
        const body = parseGraphqlBody(request.postDataJSON())
        const opName = body.operationName ?? ""
        const mocked = resolveMockDirective(entry.mock?.[opName], body, answered, asked)

        if (mocked === "hang") return
        if (mocked === undefined && keep.includes(opName)) {
            await route.continue()
            return
        }
        if (mocked === undefined && state === "error") {
            await route.abort("connectionfailed")
            return
        }
        if (mocked === undefined && state === "loading") return

        const patches = entry.patch?.[opName]
        if (mocked === undefined && patches !== undefined) {
            const real = await route.fetch().catch(() => null)
            if (real === null) return
            const json: unknown = await real.json()
            for (const [patchPath, patchValue] of patches) {
                applyJsonPatch(json, patchPath, patchValue)
            }
            await route.fulfill({ response: real, body: JSON.stringify(json) })
            return
        }
        if (mocked === undefined) {
            await route.continue()
            return
        }
        if (mocked === "empty") {
            const real = await route.fetch()
            await route.fulfill({ response: real, body: JSON.stringify(emptied(await real.json())) })
            return
        }
        if (opName !== "") answered.add(opName)
        await route.fulfill({
            status: 200,
            contentType: "application/json",
            headers: {
                "access-control-allow-origin": base,
                "access-control-allow-credentials": "true",
                vary: "Origin",
            },
            body: JSON.stringify(mocked),
        })
    })

    if (localWeb !== undefined && localWeb !== "") {
        const cleanLocal = localWeb.replace(/\/$/u, "")
        const baseUrl = new URL(base)
        const localUrl = new URL(cleanLocal)
        await context.routeWebSocket(
            (url) => url.pathname.includes("/_next/"),
            (socket) => {
                const upstreamUrl = socket.url().replace(/^wss?:\/\/[^/]+/u, cleanLocal.replace(/^http/u, "ws"))
                const upstream = new WebSocket(upstreamUrl)
                upstream.binaryType = "arraybuffer"
                const queued: (string | Buffer)[] = []
                upstream.addEventListener("open", () => {
                    for (const message of queued.splice(0)) upstream.send(message)
                })
                upstream.addEventListener("message", (event) => {
                    if (typeof event.data === "string") {
                        socket.send(event.data)
                    } else if (event.data instanceof ArrayBuffer) {
                        socket.send(Buffer.from(event.data))
                    }
                })
                upstream.addEventListener("close", () => {
                    void socket.close().catch(() => undefined)
                })
                socket.onMessage((message) => {
                    if (upstream.readyState === WebSocket.OPEN) upstream.send(message)
                    else queued.push(message)
                })
                socket.onClose(() => {
                    upstream.close()
                })
            },
        )
        await context.route(`${base}/**`, async (route) => {
            try {
                const incoming = await route.request().allHeaders()
                const headers: Record<string, string> = {
                    ...incoming,
                    host: localUrl.host,
                    origin: incoming.origin ?? base,
                    "x-forwarded-host": baseUrl.host,
                    "x-forwarded-proto": baseUrl.protocol.replace(/:$/u, ""),
                }
                const response = await route.fetch({
                    url: route.request().url().replace(base, cleanLocal),
                    headers,
                })
                await route.fulfill({ response })
            } catch {
                await route.abort().catch(() => undefined)
            }
        })
    }

    if (typeof entry.now === "string") {
        await context.clock.setFixedTime(new Date(entry.now))
    }
}
