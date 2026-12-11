import { OIDC_ALGORITHMS, OIDC_DEFAULT_ALGORITHMS, OIDC_ERROR_CODES } from "../contracts/oidc.ts"
import type { OidcAlgorithm } from "../contracts/oidc.ts"
import { OidcError } from "./errors.ts"
import type { OidcClock, SecretInput } from "./primitives.ts"
import { systemClock } from "./primitives.ts"

/** One outbound request of the provider protocol. */
export interface OidcHttpRequest {
    readonly method: "GET" | "POST" | "PUT" | "DELETE"
    readonly url: string
    /** The deadline of this request, in milliseconds. */
    readonly timeoutMs: number
    /** A form-encoded body (`application/x-www-form-urlencoded`) for a POST. */
    readonly form?: Readonly<Record<string, string>>
    /** A JSON body (`application/json`) for a POST, a PUT or a DELETE; use either `body` or `form`, not both. The provider's admin API takes JSON. */
    readonly body?: unknown
    /** Extra request headers (`authorization` of the admin API). */
    readonly headers?: Readonly<Record<string, string>>
}

/** The answer to an outbound request: the status and the parsed JSON body (`undefined` when the body is not JSON). */
export interface OidcHttpResponse {
    readonly status: number
    readonly body: unknown
    /** The `Location` header of the answer, when it has one and the port reads it (a created user's address); optional, nothing depends on it. */
    readonly location?: string | undefined
}

/**
 * The outbound HTTP port. An app passes its own bounded client (`platform/http`) through its glue, so the provider is spoken to
 * through the one door the app owns; a registration without it uses the platform `fetch` with the request's deadline.
 */
export interface OidcHttp {
    /** Sends one request; a transport failure rejects, any answer resolves. */
    request(request: OidcHttpRequest): Promise<OidcHttpResponse>
}

/** Which roles of a token become the principal's roles. */
export interface OidcRoleMapping {
    /** Read `realm_access.roles` (true when absent). */
    readonly realm?: boolean | undefined
    /** Read `resource_access.<client>.roles` of each of these clients. */
    readonly clients?: readonly string[] | undefined
    /** Read these flat claims, each an array of text (`groups`, `roles`). */
    readonly claims?: readonly string[] | undefined
}

/** How the JWKS is cached. */
export interface OidcJwksOptions {
    /** How long a fetched key set is used without asking again (10 minutes). */
    readonly ttlMs?: number | undefined
    /** The least time between two fetches that an unknown `kid` may cause, so a forged `kid` cannot make the provider a target (30 seconds). */
    readonly refreshCooldownMs?: number | undefined
    /** How long an expired key set is still used when the provider cannot be reached (24 hours). */
    readonly staleTtlMs?: number | undefined
    /** The most keys a set may hold (100). */
    readonly maxKeys?: number | undefined
}

/**
 * The registered client: the confidential client of the password grant and the refresh and revocation calls, and the client of the authorization
 * code flow. Absent for an API that only verifies bearer tokens.
 */
export interface OidcClientRegistration {
    /** The client id; the audience of the ID token. */
    readonly clientId: string
    /** The client secret of a confidential client, revealed only for the token request. Absent for a public client. */
    readonly clientSecret?: SecretInput | undefined
    /**
     * The exact registered redirect address of the authorization code flow. A client that uses only the password grant, a refresh or a revocation
     * leaves it out; the code flow (`authorization`, `exchange`) then throws a `ConfigurationInvalid` error naming `client.callbackUri`.
     */
    readonly callbackUri?: string | undefined
    /**
     * The exact registered address the provider returns to after logout. A client that does not build a logout address leaves it out; `logout`
     * then throws a `ConfigurationInvalid` error naming `client.postLogoutUri`.
     */
    readonly postLogoutUri?: string | undefined
    /** The requested scope (`openid`). */
    readonly scope?: string | undefined
}

/**
 * The service account of the admin API: a confidential client of its own, kept apart from the sign-in client, whose service account holds the
 * realm-management roles the calls need (`view-users`, `manage-users`, `query-users`, and `view-realm` for the role calls). It is spoken to with
 * the client credentials grant only.
 */
export interface OidcAdminRegistration {
    /** The client id of the service-account client. */
    readonly clientId: string
    /** Its secret, revealed only for the token request. */
    readonly clientSecret: SecretInput
}

/** Everything the package needs, typed and parsed by the app (the package reads no environment). */
export interface OidcOptions {
    /** The exact issuer: the `iss` claim of every token and the `issuer` of the discovery document. */
    readonly issuer: string
    /** The audience an access token must name: one of these. */
    readonly audience: string | readonly string[]
    /** The algorithms a token may be signed with (`RS256`). Asymmetric only. */
    readonly algorithms?: readonly OidcAlgorithm[] | undefined
    /** When set, an access token's `azp` claim must equal it. */
    readonly authorizedParty?: string | undefined
    /** The registered client; needed for the password grant, a refresh, a revocation, and (with its addresses) the authorization code flow. */
    readonly client?: OidcClientRegistration | undefined
    /**
     * The service account of the admin API (`OidcAdminClient`). When absent the admin API speaks as `client`'s own service account, which then needs
     * the realm-management roles; give a separate confidential client here so the sign-in client holds none.
     */
    readonly admin?: OidcAdminRegistration | undefined
    /** Which roles become the principal's roles (the realm roles). */
    readonly roles?: OidcRoleMapping | undefined
    /** The deadline of every provider request, in milliseconds (10000). */
    readonly timeoutMs?: number | undefined
    /** The clock skew a token's `exp` and `nbf` tolerate, in seconds (5). */
    readonly clockToleranceSeconds?: number | undefined
    /** How long a discovery document is used (1 hour). */
    readonly discoveryTtlMs?: number | undefined
    /** The JWKS cache. */
    readonly jwks?: OidcJwksOptions | undefined
    /**
     * Admit `http:` addresses, for a provider that is never reached over the Internet: one on a developer machine (`localhost`, `127.0.0.0/8`, `[::1]`,
     * `*.localhost`), a test double, or a cluster-internal service (`<service>.<namespace>.svc`, `*.svc.cluster.local`). Every other host is still
     * refused, whatever this says: a provider on another name is admitted only through `insecureHttpHosts`. Never for a provider on the Internet.
     */
    readonly allowInsecureHttp?: boolean | undefined
    /**
     * Host names (no scheme, no port; `keycloak`, `keycloak.auth`) that `allowInsecureHttp` admits besides the loopback and cluster names, the explicit
     * opt-in for a short in-cluster name or a compose service name. Only with `allowInsecureHttp: true`; each entry must be a bare host name.
     */
    readonly insecureHttpHosts?: readonly string[] | undefined
    /** The outbound HTTP port (the platform `fetch` when absent). */
    readonly http?: OidcHttp | undefined
    /** The clock (system time when absent). */
    readonly clock?: OidcClock | undefined
}

/** The options after validation, with every default applied. */
export interface ResolvedOidcOptions {
    readonly issuer: string
    readonly audience: readonly string[]
    readonly algorithms: readonly OidcAlgorithm[]
    readonly authorizedParty: string | undefined
    readonly client: OidcClientRegistration | undefined
    readonly admin: OidcAdminRegistration | undefined
    readonly realmRoles: boolean
    readonly roleClients: readonly string[]
    readonly roleClaims: readonly string[]
    readonly timeoutMs: number
    readonly clockToleranceSeconds: number
    readonly discoveryTtlMs: number
    readonly jwksTtlMs: number
    readonly jwksCooldownMs: number
    readonly jwksStaleMs: number
    readonly jwksMaxKeys: number
    readonly allowInsecureHttp: boolean
    readonly insecureHttpHosts: readonly string[]
    readonly http: OidcHttp
    readonly clock: OidcClock
}

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000

const invalid = (key: string): OidcError => new OidcError(OIDC_ERROR_CODES.ConfigurationInvalid, { params: { key } })

const LOOPBACK_V4 = /^127(?:\.\d{1,3}){3}$/u
const HOST_NAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/u

/** The host of a URL as a comparable name: lower case, without a trailing dot. */
const hostOf = (url: URL): string => url.hostname.toLowerCase().replace(/\.$/u, "")

/** True for a name that can only be this machine: `localhost`, a `127.x.x.x` address, `[::1]`, `*.localhost`. */
const isLoopbackHost = (host: string): boolean => host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || LOOPBACK_V4.test(host)

/** True for a cluster-internal service name: `<service>.<namespace>.svc` or anything under `.svc.cluster.local`. */
const isClusterHost = (host: string): boolean => host.endsWith(".svc") || host.endsWith(".svc.cluster.local")

/**
 * True when `http:` may be used to reach this host once the registration allows insecure http: a loopback name, a cluster-internal service
 * name, or a name the registration lists in `insecureHttpHosts`. The guard that keeps `allowInsecureHttp` from reaching the Internet.
 */
export const isInsecureHostAdmitted = (host: string, extra: readonly string[] = []): boolean => {
    const name = host.toLowerCase().replace(/\.$/u, "")
    return isLoopbackHost(name) || isClusterHost(name) || extra.includes(name)
}

/**
 * True when the address is an absolute, credential-free URL on the scheme the registration admits: https, or http only when `insecure` is set
 * and the host is one `isInsecureHostAdmitted` admits (a developer machine, a cluster-internal service, or a listed name).
 */
export const isAdmissibleUrl = (value: string, insecure: boolean, insecureHosts: readonly string[] = []): boolean => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    const scheme = url.protocol === "https:" || (insecure && url.protocol === "http:" && isInsecureHostAdmitted(hostOf(url), insecureHosts))
    return scheme && url.username === "" && url.password === "" && url.hash === ""
}

const positive = (value: number | undefined, fallback: number, key: string): number => {
    const chosen = value ?? fallback
    if (!Number.isFinite(chosen) || chosen <= 0) throw invalid(key)
    return chosen
}

const toleranceOf = (value: number | undefined): number => {
    const chosen = value ?? 5
    if (!Number.isFinite(chosen) || chosen < 0) throw invalid("clockToleranceSeconds")
    return chosen
}

const audiencesOf = (audience: string | readonly string[]): readonly string[] => {
    const list = typeof audience === "string" ? [audience] : audience
    if (list.length === 0 || list.some((entry) => entry === "")) throw invalid("audience")
    return list
}

const algorithmsOf = (algorithms: readonly OidcAlgorithm[] | undefined): readonly OidcAlgorithm[] => {
    const list = algorithms ?? OIDC_DEFAULT_ALGORITHMS
    const admitted: readonly string[] = OIDC_ALGORITHMS
    if (list.length === 0 || list.some((algorithm) => !admitted.includes(algorithm))) throw invalid("algorithms")
    return list
}

const checkClient = (client: OidcClientRegistration, insecure: boolean, hosts: readonly string[]): void => {
    if (client.clientId === "") throw invalid("client.clientId")
    for (const key of ["callbackUri", "postLogoutUri"] as const) {
        const value = client[key]
        if (value === undefined) continue
        if (!isAdmissibleUrl(value, insecure, hosts) || new URL(value).search !== "") throw invalid(`client.${key}`)
    }
}

const checkAdmin = (admin: OidcAdminRegistration): void => {
    if (admin.clientId === "") throw invalid("admin.clientId")
}

/** The listed opt-in hosts, each a bare lower-case host name; a list without `allowInsecureHttp` is a mistake, not a silent no-op. */
const insecureHostsOf = (hosts: readonly string[] | undefined, insecure: boolean): readonly string[] => {
    if (hosts === undefined || hosts.length === 0) return []
    const names = hosts.map((host) => host.toLowerCase())
    if (!insecure || names.some((host) => !HOST_NAME.test(host))) throw invalid("insecureHttpHosts")
    return names
}

/** The platform `fetch` as the outbound port: JSON answers are parsed, the request's deadline aborts it. */
export const fetchHttp: OidcHttp = {
    async request(request) {
        const response = await fetch(request.url, {
            method: request.method,
            redirect: "manual",
            signal: AbortSignal.timeout(request.timeoutMs),
            headers: {
                accept: "application/json",
                ...(request.form === undefined ? {} : { "content-type": "application/x-www-form-urlencoded" }),
                ...(request.body === undefined ? {} : { "content-type": "application/json" }),
                ...request.headers,
            },
            ...(request.form === undefined ? {} : { body: new URLSearchParams(request.form).toString() }),
            ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        })
        const body: unknown = await response.json().catch(() => undefined)
        const location = response.headers.get("location")
        return { status: response.status, body, ...(location === null ? {} : { location }) }
    },
}

/** Validates the registration and applies the defaults. A key that does not meet the contract throws a `ConfigurationInvalid` error naming it. */
export const resolveOptions = (options: OidcOptions): ResolvedOidcOptions => {
    const insecure = options.allowInsecureHttp ?? false
    const hosts = insecureHostsOf(options.insecureHttpHosts, insecure)
    if (!isAdmissibleUrl(options.issuer, insecure, hosts) || new URL(options.issuer).search !== "") throw invalid("issuer")
    if (options.client !== undefined) checkClient(options.client, insecure, hosts)
    if (options.admin !== undefined) checkAdmin(options.admin)
    const jwks = options.jwks
    return {
        issuer: options.issuer,
        audience: audiencesOf(options.audience),
        algorithms: algorithmsOf(options.algorithms),
        authorizedParty: options.authorizedParty,
        client: options.client,
        admin: options.admin,
        realmRoles: options.roles?.realm ?? true,
        roleClients: options.roles?.clients ?? [],
        roleClaims: options.roles?.claims ?? [],
        timeoutMs: positive(options.timeoutMs, 10_000, "timeoutMs"),
        clockToleranceSeconds: toleranceOf(options.clockToleranceSeconds),
        discoveryTtlMs: positive(options.discoveryTtlMs, HOUR_MS, "discoveryTtlMs"),
        jwksTtlMs: positive(jwks?.ttlMs, 10 * MINUTE_MS, "jwks.ttlMs"),
        jwksCooldownMs: positive(jwks?.refreshCooldownMs, MINUTE_MS / 2, "jwks.refreshCooldownMs"),
        jwksStaleMs: positive(jwks?.staleTtlMs, 24 * HOUR_MS, "jwks.staleTtlMs"),
        jwksMaxKeys: positive(jwks?.maxKeys, 100, "jwks.maxKeys"),
        allowInsecureHttp: insecure,
        insecureHttpHosts: hosts,
        http: options.http ?? fetchHttp,
        clock: options.clock ?? systemClock,
    }
}
