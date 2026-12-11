import { OIDC_ERROR_CODES } from "../contracts/oidc.ts"
import type { OidcDiscovery } from "./discovery.ts"
import { OidcError } from "./errors.ts"
import type { OidcHttpResponse, ResolvedOidcOptions } from "./options.ts"
import { isRecord, revealed } from "./primitives.ts"
import { send } from "./transport.ts"

/** The attributes of an account: each name holds a list of text values, as the provider stores them. */
export type OidcUserAttributes = Readonly<Record<string, readonly string[]>>

/** The account a sign-up or an administrator creates. */
export interface OidcNewUser {
    readonly username: string
    /** The email address; an API-only account (staff signed in by username) has none. */
    readonly email?: string | undefined
    /** The display name, kept in the provider's `firstName`. */
    readonly name?: string | undefined
    /** The first password; it is set permanent (not temporary) and is sent once. Absent: the account has no credential until one is set. */
    readonly password?: string | undefined
    /** Attributes the account starts with. */
    readonly attributes?: OidcUserAttributes | undefined
    /** False creates a locked account (true). */
    readonly enabled?: boolean | undefined
}

/** The account a sign-up created. */
export interface OidcCreatedUser {
    /** The provider's id of the account: the `sub` of its tokens. */
    readonly subject: string
}

/** The account an email belongs to. */
export interface OidcFoundUser {
    readonly subject: string
    readonly username: string
}

/** An account as the admin API answers it, trimmed to what an app reads. */
export interface OidcAdminUser {
    /** The provider's id of the account: the `sub` of its tokens. */
    readonly subject: string
    readonly username: string
    readonly email?: string
    /** The display name (`firstName`), when the account has one. */
    readonly name?: string
    /** False for a locked account. */
    readonly enabled: boolean
    readonly attributes: OidcUserAttributes
    /** The actions the provider asks of the account at its next sign-in (`UPDATE_PASSWORD` after a temporary password). */
    readonly requiredActions: readonly string[]
    readonly createdAt?: Date
}

/** The window of a list: the offset and the most accounts one call answers. */
export interface OidcUserPage {
    /** The offset of the first account (0). */
    readonly first?: number | undefined
    /** The most accounts to answer (100, at most 1000). */
    readonly max?: number | undefined
}

/** The attributes `setAttributes` changes: a list or one text sets the name, `null` removes it; the other names stay. */
export type OidcAttributeChanges = Readonly<Record<string, string | readonly string[] | null>>

interface HeldToken {
    readonly token: string
    readonly expiresAt: number
}

/** One realm role as the provider represents it; the id is what a role mapping needs. */
interface RoleMapping {
    readonly id: string
    readonly name: string
}

/** A service-account token is renewed this long before it expires, so a request never carries one that dies in flight. */
const TOKEN_MARGIN_MS = 10_000
const SECOND_MS = 1000

const rejected = (): OidcError => new OidcError(OIDC_ERROR_CODES.Rejected)
const notFound = (): OidcError => new OidcError(OIDC_ERROR_CODES.NotFound)

const PAGE_DEFAULT = 100
const PAGE_MAX = 1000

/** A text list, or undefined when the value is not one. */
const textsOf = (value: unknown): string[] | undefined => (Array.isArray(value) ? (value as unknown[]).filter((entry): entry is string => typeof entry === "string") : undefined)

/** The attributes of an answer: the names that hold a list of text. */
const attributesOf = (raw: Readonly<Record<string, unknown>>): OidcUserAttributes =>
    Object.fromEntries(
        Object.entries(raw).flatMap(([name, value]): [string, string[]][] => {
            const texts = textsOf(value)
            return texts === undefined ? [] : [[name, texts]]
        }),
    )

/** An account of the admin API; undefined for anything without an id and a username. */
const userOf = (entry: unknown): OidcAdminUser | undefined => {
    if (!isRecord(entry) || typeof entry.id !== "string" || entry.id === "" || typeof entry.username !== "string") return undefined
    const name = typeof entry.firstName === "string" ? entry.firstName.trim() : ""
    const attributes = isRecord(entry.attributes) ? attributesOf(entry.attributes) : {}
    return {
        subject: entry.id,
        username: entry.username,
        ...(typeof entry.email === "string" ? { email: entry.email } : {}),
        ...(name === "" ? {} : { name }),
        enabled: entry.enabled === true,
        attributes,
        requiredActions: textsOf(entry.requiredActions) ?? [],
        ...(typeof entry.createdTimestamp === "number" ? { createdAt: new Date(entry.createdTimestamp) } : {}),
    }
}

/** The role mappings of an answer: entries with an id and a name. */
const mappingsOf = (body: unknown): RoleMapping[] =>
    Array.isArray(body) ? (body as unknown[]).flatMap((entry): RoleMapping[] => (isRecord(entry) && typeof entry.id === "string" && typeof entry.name === "string" ? [{ id: entry.id, name: entry.name }] : [])) : []

/** The window of a list as query parameters. */
const pageQuery = (page: OidcUserPage): Record<string, string> => ({
    first: String(Math.max(0, Math.trunc(page.first ?? 0))),
    max: String(Math.min(PAGE_MAX, Math.max(1, Math.trunc(page.max ?? PAGE_DEFAULT)))),
})

/** True when an answer's error text speaks of the password (the provider's policy refusing it), not of another field. */
const speaksOfPassword = (body: unknown): boolean => {
    if (!isRecord(body)) return false
    return [body.error, body.errorMessage, body.error_description].some((field) => typeof field === "string" && /password/iu.test(field))
}

/** The last path segment of a `Location` address: the id the provider gave a created account. */
const idOfLocation = (location: string | undefined): string | undefined => {
    if (location === undefined || !URL.canParse(location)) return undefined
    const segment = new URL(location).pathname
        .split("/")
        .filter((part) => part !== "")
        .pop()
    return segment === undefined ? undefined : decodeURIComponent(segment)
}

/** The realm admin base, `<origin>/admin/realms/<realm>`, derived from a Keycloak issuer `<origin>[/<prefix>]/realms/<realm>`. */
export const adminBaseOf = (issuer: string): string => {
    const url = new URL(issuer)
    const path = url.pathname.replace(/\/$/u, "")
    const at = path.lastIndexOf("/realms/")
    const realm = at < 0 ? "" : path.slice(at + "/realms/".length)
    if (realm === "" || realm.includes("/")) throw new OidcError(OIDC_ERROR_CODES.ConfigurationInvalid, { params: { key: "issuer" } })
    return `${url.origin}${path.slice(0, at)}/admin/realms/${realm}`
}

/**
 * The provider's admin API as a service account (the client credentials grant, the token cached until it is about to expire). The service
 * account is the `admin` registration's confidential client, kept apart from the sign-in client, else the sign-in client's own. The realm
 * admin base is derived from the issuer. It creates, lists and finds accounts (by email, username or realm role), reads and changes their realm
 * roles, locks and unlocks them, sets their attributes and passwords (permanent or temporary) and ends their sessions. The service account needs
 * the realm-management roles for what it calls (`view-users`, `query-users`, `manage-users`; `view-realm` for the role calls); a request it cannot
 * make is `Rejected`, an account or a role that does not exist is `NotFound`. Nothing here logs a password or a token.
 */
export class OidcAdminClient {
    readonly #options: ResolvedOidcOptions
    readonly #discovery: OidcDiscovery
    #held: HeldToken | undefined
    #pending: Promise<string> | undefined

    constructor(options: ResolvedOidcOptions, discovery: OidcDiscovery) {
        this.#options = options
        this.#discovery = discovery
    }

    /**
     * Creates an account (enabled unless `enabled` says false) with a permanent password when one is given, and answers its subject. A taken email or
     * username throws `EmailRegistered`; a password the realm's policy refuses throws `PasswordInvalid`. An account needs no email.
     */
    async createUser(input: OidcNewUser): Promise<OidcCreatedUser> {
        const response = await this.#call("POST", "/users", {
            username: input.username,
            ...(input.email === undefined ? {} : { email: input.email }),
            ...(input.name === undefined ? {} : { firstName: input.name }),
            ...(input.attributes === undefined ? {} : { attributes: input.attributes }),
            enabled: input.enabled ?? true,
            emailVerified: false,
            ...(input.password === undefined ? {} : { credentials: [{ type: "password", value: input.password, temporary: false }] }),
        })
        if (response.status === 409) throw new OidcError(OIDC_ERROR_CODES.EmailRegistered)
        if (response.status === 400 && speaksOfPassword(response.body)) throw new OidcError(OIDC_ERROR_CODES.PasswordInvalid)
        if (response.status !== 201) throw rejected()
        const subject = idOfLocation(response.location) ?? (await this.#byUsername(input.username))
        if (subject === undefined) throw rejected()
        return { subject }
    }

    /** The accounts of the realm, a window at a time; `search` matches the username, email and names as the provider's search does. */
    async listUsers(page: OidcUserPage & { readonly search?: string | undefined } = {}): Promise<readonly OidcAdminUser[]> {
        return this.#search({ ...pageQuery(page), ...(page.search === undefined ? {} : { search: page.search }) })
    }

    /** The account whose username is exactly this one (case-insensitive), or null. */
    async findUserByUsername(username: string): Promise<OidcAdminUser | null> {
        const users = await this.#search({ username, exact: "true" })
        return users.find((user) => user.username.toLowerCase() === username.toLowerCase()) ?? null
    }

    /** One account by its subject, or null when the realm has none. */
    async getUser(subject: string): Promise<OidcAdminUser | null> {
        const response = await this.#call("GET", `/users/${encodeURIComponent(subject)}`)
        if (response.status === 404) return null
        return this.#userOfAnswer(response)
    }

    /** The accounts that hold a realm role directly, a window at a time. A role the realm does not have throws `NotFound`. */
    async findUsersByRealmRole(role: string, page: OidcUserPage = {}): Promise<readonly OidcAdminUser[]> {
        const query = new URLSearchParams({ ...pageQuery(page), briefRepresentation: "false" })
        const response = await this.#call("GET", `/roles/${encodeURIComponent(role)}/users?${query.toString()}`)
        if (response.status === 404) throw notFound()
        return this.#usersOfAnswer(response)
    }

    /** The names of the realm roles an account holds directly. An unknown account throws `NotFound`. */
    async realmRolesOf(subject: string): Promise<readonly string[]> {
        return (await this.#heldRoles(subject)).map((role) => role.name)
    }

    /** Gives an account realm roles (the ones it already holds are left as they are). An unknown account or role throws `NotFound`. */
    async addRealmRoles(subject: string, roles: readonly string[]): Promise<void> {
        const held = new Set((await this.#heldRoles(subject)).map((role) => role.name))
        const wanted = [...new Set(roles)].filter((role) => !held.has(role))
        const mappings: unknown[] = []
        for (const role of wanted) {
            const response = await this.#call("GET", `/roles/${encodeURIComponent(role)}`)
            if (response.status === 404) throw notFound()
            if (response.status !== 200 || !isRecord(response.body)) throw rejected()
            mappings.push(response.body)
        }
        if (mappings.length === 0) return
        this.#expect(await this.#call("POST", `/users/${encodeURIComponent(subject)}/role-mappings/realm`, mappings), [204, 200])
    }

    /** Takes realm roles away from an account (the ones it does not hold are ignored). An unknown account throws `NotFound`. */
    async removeRealmRoles(subject: string, roles: readonly string[]): Promise<void> {
        const dropped = new Set(roles)
        const mappings = (await this.#heldRoles(subject)).filter((role) => dropped.has(role.name))
        if (mappings.length === 0) return
        this.#expect(await this.#call("DELETE", `/users/${encodeURIComponent(subject)}/role-mappings/realm`, mappings), [204, 200])
    }

    /** Locks (false) or unlocks (true) an account; a locked account's sign-in and refresh are refused. An unknown account throws `NotFound`. */
    async setEnabled(subject: string, enabled: boolean): Promise<void> {
        await this.#update(subject, (current) => ({ ...current, enabled }))
    }

    /**
     * Sets attributes on an account and leaves its other attributes as they are: the provider's update replaces them whole, so the account is read
     * and written back with the changes. A `null` removes the attribute. An unknown account throws `NotFound`.
     */
    async setAttributes(subject: string, changes: OidcAttributeChanges): Promise<void> {
        await this.#update(subject, (current) => {
            const held: Record<string, unknown> = isRecord(current.attributes) ? current.attributes : {}
            const kept = Object.entries(held).filter(([name]) => changes[name] !== null)
            const set = Object.entries(changes).flatMap(([name, value]): [string, string[]][] => (value === null ? [] : [[name, typeof value === "string" ? [value] : [...value]]]))
            return { ...current, attributes: Object.fromEntries([...kept, ...set]) }
        })
    }

    /**
     * Sets a temporary password: the provider asks the account to replace it at its next interactive sign-in (the `UPDATE_PASSWORD` required action).
     * An app that signs people in with the password grant alone cannot satisfy that action (the provider refuses the grant until it is done), so it
     * keeps its own must-change state in an attribute and sets a permanent password instead. A password the policy refuses throws `PasswordInvalid`.
     */
    async setTemporaryPassword(subject: string, password: string): Promise<void> {
        await this.#setPassword(subject, password, true)
    }

    /** The account whose email is exactly this one (case-insensitive), or null. */
    async findUserByEmail(email: string): Promise<OidcFoundUser | null> {
        const users = await this.#search({ email, exact: "true" })
        const wanted = email.toLowerCase()
        const found = users.find((user) => user.email?.toLowerCase() === wanted)
        return found === undefined ? null : { subject: found.subject, username: found.username }
    }

    /** Sets a permanent password. A password the policy refuses throws `PasswordInvalid`; an unknown account throws `NotFound`. */
    async resetPassword(subject: string, password: string): Promise<void> {
        await this.#setPassword(subject, password, false)
    }

    /** Ends every session of the account at the provider, which also ends their refresh tokens. An unknown account throws `NotFound`. */
    async logoutAll(subject: string): Promise<void> {
        this.#expect(await this.#call("POST", `/users/${encodeURIComponent(subject)}/logout`), [204, 200])
    }

    async #setPassword(subject: string, password: string, temporary: boolean): Promise<void> {
        const response = await this.#call("PUT", `/users/${encodeURIComponent(subject)}/reset-password`, { type: "password", value: password, temporary })
        if (response.status === 400) throw new OidcError(OIDC_ERROR_CODES.PasswordInvalid)
        this.#expect(response, [204, 200])
    }

    async #byUsername(username: string): Promise<string | undefined> {
        return (await this.findUserByUsername(username))?.subject
    }

    async #search(query: Readonly<Record<string, string>>): Promise<readonly OidcAdminUser[]> {
        return this.#usersOfAnswer(await this.#call("GET", `/users?${new URLSearchParams(query).toString()}`))
    }

    #usersOfAnswer(response: OidcHttpResponse): readonly OidcAdminUser[] {
        if (response.status !== 200 || !Array.isArray(response.body)) throw rejected()
        return (response.body as unknown[]).flatMap((entry): OidcAdminUser[] => {
            const user = userOf(entry)
            return user === undefined ? [] : [user]
        })
    }

    #userOfAnswer(response: OidcHttpResponse): OidcAdminUser {
        const user = response.status === 200 ? userOf(response.body) : undefined
        if (user === undefined) throw rejected()
        return user
    }

    async #heldRoles(subject: string): Promise<readonly RoleMapping[]> {
        const response = await this.#call("GET", `/users/${encodeURIComponent(subject)}/role-mappings/realm`)
        if (response.status === 404) throw notFound()
        if (response.status !== 200) throw rejected()
        return mappingsOf(response.body)
    }

    /** Reads the whole representation and writes it back changed: the provider's update replaces what it is not given. */
    async #update(subject: string, change: (current: Record<string, unknown>) => Record<string, unknown>): Promise<void> {
        const path = `/users/${encodeURIComponent(subject)}`
        const current = await this.#call("GET", path)
        if (current.status === 404) throw notFound()
        if (current.status !== 200 || !isRecord(current.body)) throw rejected()
        this.#expect(await this.#call("PUT", path, change({ ...current.body })), [204, 200])
    }

    /** A 404 is `NotFound`; any status outside the list is `Rejected`. */
    #expect(response: OidcHttpResponse, statuses: readonly number[]): void {
        if (response.status === 404) throw notFound()
        if (!statuses.includes(response.status)) throw rejected()
    }

    /** One admin request with the service-account token; a 401 means the token died early, so it is renewed and the request is repeated once. */
    async #call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<OidcHttpResponse> {
        const url = `${adminBaseOf(this.#options.issuer)}${path}`
        const attempt = async (renew: boolean): Promise<OidcHttpResponse> =>
            send(this.#options, { method, url, headers: { authorization: `Bearer ${await this.#token(renew)}` }, ...(body === undefined ? {} : { body }) })
        const first = await attempt(false)
        return first.status === 401 ? attempt(true) : first
    }

    #token(renew: boolean): Promise<string> {
        const now = this.#options.clock.now().getTime()
        if (!renew && this.#held !== undefined && this.#held.expiresAt - TOKEN_MARGIN_MS > now) return Promise.resolve(this.#held.token)
        this.#pending ??= this.#fetch().finally(() => {
            this.#pending = undefined
        })
        return this.#pending
    }

    async #fetch(): Promise<string> {
        const registration = this.#options.admin ?? this.#options.client
        if (registration?.clientSecret === undefined) {
            throw new OidcError(OIDC_ERROR_CODES.ConfigurationInvalid, { params: { key: this.#options.admin === undefined ? "client.clientSecret" : "admin.clientSecret" } })
        }
        const { tokenEndpoint } = await this.#discovery.get()
        const response = await send(this.#options, {
            method: "POST",
            url: tokenEndpoint,
            form: { grant_type: "client_credentials", client_id: registration.clientId, client_secret: revealed(registration.clientSecret) },
        })
        const answer = response.body
        if (response.status !== 200 || !isRecord(answer) || typeof answer.access_token !== "string" || typeof answer.expires_in !== "number" || !(answer.expires_in > 0)) throw rejected()
        this.#held = { token: answer.access_token, expiresAt: this.#options.clock.now().getTime() + answer.expires_in * SECOND_MS }
        return answer.access_token
    }
}
