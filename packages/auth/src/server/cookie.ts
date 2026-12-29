import { refreshCookieName } from "../contracts/index.ts"
import type { HttpRequest, HttpResponse } from "./http.ts"
import type { RefreshCookieOptions } from "./options.ts"
import type { DeviceMeta, RefreshedTokens } from "./ports.ts"
import { cookieValue } from "./primitives.ts"

const MAX_AGENT_LENGTH = 512
const MILLISECONDS = 1000

/**
 * The refresh cookie: httpOnly and Secure on every write and clear, SameSite lax (or strict), on the domain the request host falls
 * under (one of `domains`, else `domain`, else host-only) so the web app and the API both see it. The token only ever leaves the back
 * end through this cookie, never in a body or a URL.
 */
export class RefreshCookie {
    readonly #options: RefreshCookieOptions
    /** The name every read, write and clear uses. */
    readonly #name: string

    constructor(options: RefreshCookieOptions) {
        this.#options = options
        this.#name = options.portOf === undefined ? options.name : refreshCookieName(options.name, options.portOf)
    }

    /** The refresh token the browser sent (empty text when there is none). */
    read(request: HttpRequest): string {
        const header = request.headers.cookie
        return cookieValue(Array.isArray(header) ? header.join("; ") : (header ?? ""), this.#name)
    }

    /** The device a request comes from: its user agent (bounded) and caller address. */
    deviceOf(request: HttpRequest): DeviceMeta {
        const agent = request.headers["user-agent"]
        const text = Array.isArray(agent) ? agent[0] : agent
        return { userAgent: text?.slice(0, MAX_AGENT_LENGTH) ?? null, ip: request.ip ?? null }
    }

    /**
     * Sets the cookie to the refresh token of a session, first clearing every other copy of the same name the browser may still keep for
     * this host: the paths older sessions used and the other domains (host-only, the configured one, every listed one the host falls
     * under). A browser sends every copy and the first one in its header is read, so a stale copy left from an earlier deployment would
     * shadow the session just started. Tokens with `cookieToken: null` write nothing.
     */
    issue(response: HttpResponse, tokens: RefreshedTokens, request: HttpRequest): void {
        if (tokens.cookieToken === null) return
        const domain = this.#domainOf(request)
        for (const variant of this.#variants(request)) {
            if (variant.domain === domain && variant.path === this.#path()) continue
            response.clearCookie(this.#name, this.#flags(variant.path, variant.domain))
        }
        response.cookie(this.#name, tokens.cookieToken, {
            ...this.#flags(this.#path(), domain),
            maxAge: tokens.refreshMaxAgeSeconds * MILLISECONDS,
        })
    }

    /** Clears every copy of the cookie this host may hold: its path and the legacy paths, on each domain the cookie was or is set on. */
    clear(response: HttpResponse, request: HttpRequest): void {
        for (const variant of this.#variants(request)) response.clearCookie(this.#name, this.#flags(variant.path, variant.domain))
    }

    /**
     * Every (domain, path) the cookie may live under for a request: the live domain first, then host-only, the configured domain and each
     * listed domain the host falls under; each on the live path and the legacy paths.
     */
    #variants(request: HttpRequest): readonly { readonly domain: string | undefined; readonly path: string }[] {
        const host = this.#hostOf(request)
        const domains: (string | undefined)[] = [this.#domainOf(request), undefined, this.#options.domain]
        for (const listed of this.#options.domains ?? []) if (host === listed || host.endsWith(`.${listed}`)) domains.push(listed)
        const unique = domains.filter((domain, index) => domains.indexOf(domain) === index)
        const paths = [this.#path(), ...this.#legacyPaths()]
        return unique.flatMap((domain) => paths.map((path) => ({ domain, path })))
    }

    #hostOf(request: HttpRequest): string {
        const header = request.headers.host
        return (Array.isArray(header) ? header[0] : header)?.replace(/:\d+$/u, "").toLowerCase() ?? ""
    }

    /** The `Domain` for a request: the longest listed domain its host (without the port) equals or ends under, else the configured one. */
    #domainOf(request: HttpRequest): string | undefined {
        const host = this.#hostOf(request)
        const fits = (this.#options.domains ?? []).filter((domain) => host === domain || host.endsWith(`.${domain}`))
        return fits.sort((a, b) => b.length - a.length)[0] ?? this.#options.domain
    }

    #path(): string {
        return this.#options.path ?? "/"
    }

    #legacyPaths(): readonly string[] {
        return (this.#options.legacyPaths ?? ["/auth"]).filter((path) => path !== this.#path())
    }

    #flags(path: string, domain: string | undefined): {
        readonly httpOnly: true
        readonly secure: true
        readonly sameSite: "lax" | "strict"
        readonly path: string
        readonly domain?: string
    } {
        return {
            httpOnly: true,
            secure: true,
            sameSite: this.#options.sameSite ?? "lax",
            path,
            ...(domain === undefined ? {} : { domain }),
        }
    }
}
