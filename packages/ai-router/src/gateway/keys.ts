import { DomainError } from "@starci/common"
import { createHash, randomBytes } from "node:crypto"
import type { MaybePromise, RouterCatalog } from "../types.ts"

/** The limits of one virtual key; an absent field is no limit. Days and months are UTC. */
export interface KeyQuota {
    readonly requestsPerMinute?: number
    /** Prompt plus completion tokens the provider reported. */
    readonly tokensPerDay?: number
    /** Estimated cost, from usage and the model's configured cost; a model without a cost counts 0. */
    readonly costPerDay?: number
    readonly costPerMonth?: number
}

/** A virtual key as every surface shows it: its bindings and state, never its secret or hash. */
export interface VirtualKey {
    /** The public id admin operations name it by (`key_<hex>`). */
    readonly id: string
    readonly label: string
    readonly owner: string | null
    /** The key's prefix and last four characters, enough to recognise it: `sk-starci-<label>-...abcd`. */
    readonly hint: string
    /** Profile names the key may call, or `*` for every profile. */
    readonly profiles: readonly string[]
    /** Model ids or aliases the key may call directly, or `*` for every model. */
    readonly models: readonly string[]
    /** False pins every call to the profile's or the named model; no fallback model is tried. */
    readonly allowFallback: boolean
    readonly quota: KeyQuota
    readonly enabled: boolean
    /** Epoch milliseconds. */
    readonly createdAt: number
    readonly rotatedAt: number | null
    readonly revokedAt: number | null
    /** True for a key mounted from a secret the app holds (`GatewayOptions.mountedKeys`): read only, never in the store. Absent otherwise. */
    readonly mounted?: true
}

/** A virtual key as a store holds it: the public record plus the SHA-256 of its secret. */
export interface StoredKey extends VirtualKey {
    readonly hash: string
}

/** What a new key is bound to. */
export interface KeySpec {
    /** Lowercase letters, digits and underscores, 1 to 32 characters; it becomes part of the secret. */
    readonly label: string
    readonly owner?: string
    readonly profiles?: readonly string[]
    readonly models?: readonly string[]
    /** Default true. */
    readonly allowFallback?: boolean
    readonly quota?: KeyQuota
    /** Default true. */
    readonly enabled?: boolean
}

/**
 * A key mounted from a secret the app already holds: the gateway keeps its hash and bindings in memory and never
 * writes it to the store. The secret is `sk-starci-<label>-` and at least 32 more letters, digits, `_` or `-`; the key
 * changes by changing the secret (or the bindings) and redeploying.
 */
export interface MountedKeySpec extends Omit<KeySpec, "profiles" | "models"> {
    /** The secret, or a function read once at startup; only its SHA-256 is kept. */
    readonly secret: string | (() => string)
    /**
     * The profiles the key may call. A function is read at each request and each listing, and its names are not checked
     * against the pool; one that throws, or answers anything but a list of names, binds the key to nothing that time.
     */
    readonly profiles?: MountedNames
    /** The models the key may call directly, as `profiles`. */
    readonly models?: MountedNames
}

/** The names a mounted key is bound to: a list, or a function that answers the list of the moment. */
export type MountedNames = readonly string[] | (() => readonly string[])

/** The bindings of a key an update may change; the label and the secret stay. */
export type KeyPatch = Omit<KeySpec, "label">

/** One settled request of a key: how it ended and what it consumed. No prompt, no end-user identifier. */
export interface UsageDelta {
    /** `success`, `error:<class>` for a pool failure, `rejected:<reason>` for a request the gateway refused. */
    readonly outcome: string
    readonly promptTokens: number
    readonly completionTokens: number
    readonly cost: number
    readonly latencyMs: number
}

/** A key's usage over one UTC day. */
export interface UsageRow {
    readonly keyId: string
    /** `YYYY-MM-DD`. */
    readonly day: string
    readonly requests: number
    readonly succeeded: number
    readonly failed: number
    readonly promptTokens: number
    readonly completionTokens: number
    readonly cost: number
    /** The sum of every request's latency; divide by `requests` for the mean. */
    readonly latencyMs: number
    readonly outcomes: Readonly<Record<string, number>>
}

/**
 * Where virtual keys and their usage live. The in-memory store is the default; `openSqliteKeyStore` is the durable
 * one, and an adapter over another database implements the same methods (the SQLite schema is its reference).
 */
export interface KeyStore {
    /** Inserts or replaces a key by id. */
    put(key: StoredKey): MaybePromise<void>
    get(id: string): MaybePromise<StoredKey | undefined>
    byHash(hash: string): MaybePromise<StoredKey | undefined>
    list(): MaybePromise<readonly StoredKey[]>
    /** Counts one request in the key's minute (epoch minutes) and returns the minute's count; a new minute starts at 1. Atomic. */
    hit(id: string, minute: number): MaybePromise<number>
    /** Adds one settled request to the key's day. Atomic. */
    record(id: string, day: string, delta: UsageDelta): MaybePromise<void>
    /** The key's days from `from` to `to`, both inclusive, oldest first. */
    usage(id: string, from: string, to: string): MaybePromise<readonly UsageRow[]>
    close?(): MaybePromise<void>
}

/** Adds a request to a day row; the stores share it so a row means the same everywhere. */
export function addToRow(row: UsageRow | undefined, keyId: string, day: string, delta: UsageDelta): UsageRow {
    const success = delta.outcome === "success"
    return {
        keyId,
        day,
        requests: (row?.requests ?? 0) + 1,
        succeeded: (row?.succeeded ?? 0) + (success ? 1 : 0),
        failed: (row?.failed ?? 0) + (success ? 0 : 1),
        promptTokens: (row?.promptTokens ?? 0) + delta.promptTokens,
        completionTokens: (row?.completionTokens ?? 0) + delta.completionTokens,
        cost: (row?.cost ?? 0) + delta.cost,
        latencyMs: (row?.latencyMs ?? 0) + delta.latencyMs,
        outcomes: { ...row?.outcomes, [delta.outcome]: (row?.outcomes[delta.outcome] ?? 0) + 1 },
    }
}

/** The default key store: one process's memory, lost on restart. */
export class MemoryKeyStore implements KeyStore {
    readonly #keys = new Map<string, StoredKey>()
    readonly #rate = new Map<string, { minute: number; count: number }>()
    readonly #usage = new Map<string, UsageRow>()

    /** Inserts or replaces a key. */
    put(key: StoredKey): void {
        this.#keys.set(key.id, key)
    }

    /** Reads a key by id. */
    get(id: string): StoredKey | undefined {
        return this.#keys.get(id)
    }

    /** Reads a key by the hash of its secret. */
    byHash(hash: string): StoredKey | undefined {
        for (const key of this.#keys.values()) if (key.hash === hash) return key
        return undefined
    }

    /** Lists every key. */
    list(): readonly StoredKey[] {
        return [...this.#keys.values()]
    }

    /** Counts a request in the key's minute. */
    hit(id: string, minute: number): number {
        const held = this.#rate.get(id)
        const count = held?.minute === minute ? held.count + 1 : 1
        this.#rate.set(id, { minute, count })
        return count
    }

    /** Adds a settled request to the key's day. */
    record(id: string, day: string, delta: UsageDelta): void {
        const name = `${id}/${day}`
        this.#usage.set(name, addToRow(this.#usage.get(name), id, day, delta))
    }

    /** The key's day rows in a range. */
    usage(id: string, from: string, to: string): readonly UsageRow[] {
        return [...this.#usage.values()].filter((row) => row.keyId === id && row.day >= from && row.day <= to).sort((a, b) => a.day.localeCompare(b.day))
    }
}

/** Why an admin operation was refused: an unknown id, an invalid spec, a change to a revoked key, or a change to a mounted key. */
export class KeyAdminError extends DomainError<"not_found" | "invalid" | "revoked" | "mounted"> {
    /** Builds the error. */
    constructor(code: KeyAdminError["code"], message: string) {
        super({ code })
        this.message = message
        this.name = "KeyAdminError"
    }
}

/**
 * Why the gateway refused to start over its mounted keys: an invalid key, a label given twice, or a secret or id a
 * stored key already holds. It names the label and the key id, never the secret.
 */
export class MountedKeyError extends DomainError<"invalid" | "duplicate_label" | "collision"> {
    /** The label of the mounted key refused. */
    readonly label: string

    /** Builds the error. */
    constructor(code: MountedKeyError["code"], label: string, message: string) {
        super({ code })
        this.message = message
        this.name = "MountedKeyError"
        this.label = label
    }
}

/** A newly issued or rotated key: the record, and the secret shown this once. */
export interface IssuedKey {
    readonly key: VirtualKey
    readonly secret: string
}

/** A key's usage over a range of days, with the totals of the range. */
export interface KeyUsage {
    readonly key: VirtualKey
    readonly from: string
    readonly to: string
    readonly rows: readonly UsageRow[]
    readonly totals: Omit<UsageRow, "keyId" | "day">
}

const LABEL = /^[a-z0-9_]{1,32}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The SHA-256 hex of a secret: what a store keeps instead of it. Keys are 192 random bits, so a fast hash is enough. */
export function hashSecret(secret: string): string {
    return createHash("sha256").update(secret, "utf8").digest("hex")
}

/** The UTC day of an epoch time, `YYYY-MM-DD`. */
export function dayOf(time: number): string {
    return new Date(time).toISOString().slice(0, 10)
}

/** The id of a mounted key: stable per label, so its quota and usage carry over secret changes and deploys. */
export function mountedKeyId(label: string): string {
    return `key_${hashSecret(`mounted:${label}`).slice(0, 16)}`
}

/** The public view of a stored key. */
export function publicKey(key: StoredKey): VirtualKey {
    return {
        ...(key.mounted === true ? { mounted: true } : {}),
        id: key.id,
        label: key.label,
        owner: key.owner,
        hint: key.hint,
        profiles: key.profiles,
        models: key.models,
        allowFallback: key.allowFallback,
        quota: key.quota,
        enabled: key.enabled,
        createdAt: key.createdAt,
        rotatedAt: key.rotatedAt,
        revokedAt: key.revokedAt,
    }
}

function invalid(message: string): KeyAdminError {
    return new KeyAdminError("invalid", message)
}

function names(value: readonly string[] | undefined, field: string, known: ReadonlySet<string> | null): readonly string[] {
    // A spec arrives as JSON from the admin API, so its types are checked, not trusted.
    const raw: unknown = value ?? []
    if (!Array.isArray(raw)) throw invalid(`${field} must be a list of names`)
    const list = raw.filter((name): name is string => typeof name === "string" && name !== "")
    if (list.length !== raw.length) throw invalid(`${field} must be a list of names`)
    for (const name of list) {
        if (name !== "*" && known !== null && !known.has(name)) throw invalid(`${field} names "${name}", which the pool does not serve`)
    }
    return [...new Set(list)]
}

function quotaOf(value: KeyQuota | undefined): KeyQuota {
    const quota = value ?? {}
    const out: Record<string, number> = {}
    for (const [field, integer] of [
        ["requestsPerMinute", true],
        ["tokensPerDay", true],
        ["costPerDay", false],
        ["costPerMonth", false],
    ] as const) {
        const limit = quota[field]
        if (limit === undefined) continue
        if (typeof limit !== "number" || !Number.isFinite(limit) || limit <= 0 || (integer && !Number.isInteger(limit))) {
            throw invalid(`quota.${field} must be a positive ${integer ? "integer" : "number"}`)
        }
        out[field] = limit
    }
    const unknown = Object.keys(quota).filter((field) => !(field in out) && quota[field as keyof KeyQuota] !== undefined)
    if (unknown.length > 0) throw invalid(`quota has unknown fields: ${unknown.join(", ")}`)
    return out
}

function bool(value: boolean | undefined, field: string, fallback: boolean): boolean {
    if (value === undefined) return fallback
    if (typeof value !== "boolean") throw invalid(`${field} must be true or false`)
    return value
}

/** What a `KeyAdmin` is built with. */
export interface KeyAdminOptions {
    /**
     * With a catalog, a key may only name the pool's profiles and models. A function is the catalog of a pool that
     * changes: a created or updated key is checked against it then, a mounted key not at all.
     */
    readonly catalog?: RouterCatalog | (() => RouterCatalog)
    readonly clock?: () => number
    /** Keys mounted from secrets the app holds, resolved in memory and never written to the store. */
    readonly mounted?: readonly MountedKeySpec[]
    /** Told when a mounted key's `profiles` or `models` function throws or answers no list of names. */
    readonly onError?: (error: unknown) => void
}

/** What a mounted key's names are read from at each use; absent: the list given at the start. */
interface Followed {
    readonly profiles?: () => readonly string[]
    readonly models?: () => readonly string[]
}

/** Reads a mounted key's secret once and checks its shape; a refusal names the label, never the value. */
function mountedSecret(spec: MountedKeySpec, label: string): string {
    let secret: unknown
    try {
        secret = typeof spec.secret === "function" ? spec.secret() : spec.secret
    } catch {
        // The reader's own failure may quote what it read, so it is not carried.
        throw new MountedKeyError("invalid", label, `the secret of mounted key "${label}" could not be read`)
    }
    const prefix = `sk-starci-${label}-`
    if (typeof secret !== "string" || !secret.startsWith(prefix)) throw new MountedKeyError("invalid", label, `the secret of mounted key "${label}" must start with ${prefix}`)
    if (!/^[A-Za-z0-9_-]{32,}$/.test(secret.slice(prefix.length))) {
        throw new MountedKeyError("invalid", label, `the secret of mounted key "${label}" needs at least 32 letters, digits, "_" or "-" after ${prefix}`)
    }
    return secret
}

/** Issues, lists, revokes, rotates and updates virtual keys over a store, and reports their usage; mounted keys are listed and read only. */
export class KeyAdmin {
    readonly store: KeyStore
    readonly #clock: () => number
    readonly #catalog: KeyAdminOptions["catalog"]
    /** The mounted keys by the hash of their secret, and by id; the secret itself is not kept. */
    readonly #mountedByHash = new Map<string, StoredKey>()
    readonly #mountedById = new Map<string, StoredKey>()
    /** The mounted keys, by id, whose names are functions, and the keys handed out bound to nothing because one failed. */
    readonly #followed = new Map<string, Followed>()
    readonly #unbound = new WeakSet<StoredKey>()
    readonly #onError: KeyAdminOptions["onError"]

    /** Binds the admin to a store and resolves the mounted keys; an invalid or duplicated mounted key throws a `MountedKeyError`. */
    constructor(store: KeyStore, options: KeyAdminOptions = {}) {
        this.store = store
        this.#clock = options.clock ?? Date.now
        this.#catalog = options.catalog
        this.#onError = options.onError
        // A pool that changes may not hold today what a mounted key names.
        const atStart = typeof options.catalog === "function" ? undefined : options.catalog
        const now = this.#clock()
        for (const spec of options.mounted ?? []) {
            // Mounted keys may arrive from config, so their types are checked, not trusted.
            const label: unknown = spec.label
            if (typeof label !== "string" || !LABEL.test(label)) throw new MountedKeyError("invalid", String(label), "a mounted key's label must be 1 to 32 lowercase letters, digits or underscores")
            const id = mountedKeyId(label)
            if (this.#mountedById.has(id)) throw new MountedKeyError("duplicate_label", label, `the mounted key label "${label}" is given twice`)
            const secret = mountedSecret(spec, label)
            let bindings: Pick<VirtualKey, "owner" | "profiles" | "models" | "allowFallback" | "quota" | "enabled">
            try {
                const { profiles, models, ...rest } = spec
                const followed: Followed = { ...(typeof profiles === "function" ? { profiles } : {}), ...(typeof models === "function" ? { models } : {}) }
                if (followed.profiles !== undefined || followed.models !== undefined) this.#followed.set(id, followed)
                bindings = this.#bindings({ ...rest, ...(typeof profiles === "function" || profiles === undefined ? {} : { profiles }), ...(typeof models === "function" || models === undefined ? {} : { models }) }, null, atStart, this.#followed.has(id))
            } catch (error) {
                throw new MountedKeyError("invalid", label, `mounted key "${label}": ${error instanceof Error ? error.message : "invalid bindings"}`)
            }
            const key: StoredKey = {
                id,
                label,
                hint: `sk-starci-${label}-...${secret.slice(-4)}`,
                ...bindings,
                createdAt: now,
                rotatedAt: null,
                revokedAt: null,
                mounted: true,
                hash: hashSecret(secret),
            }
            this.#mountedByHash.set(key.hash, key)
            this.#mountedById.set(id, key)
        }
    }

    /** Refuses a mounted key whose secret or id a stored key already holds; the gateway awaits it before it serves. */
    async checkMounted(): Promise<void> {
        for (const key of this.#mountedById.values()) {
            const byHash = await this.store.byHash(key.hash)
            if (byHash !== undefined) throw new MountedKeyError("collision", key.label, `the secret of mounted key "${key.label}" (${key.id}) is also the secret of stored key ${byHash.id}`)
            if ((await this.store.get(key.id)) !== undefined) throw new MountedKeyError("collision", key.label, `mounted key "${key.label}" has id ${key.id}, which a stored key already holds`)
        }
    }

    #issue(label: string): { secret: string; hash: string; hint: string } {
        const secret = `sk-starci-${label}-${randomBytes(24).toString("hex")}`
        return { secret, hash: hashSecret(secret), hint: `sk-starci-${label}-...${secret.slice(-4)}` }
    }

    #now(): RouterCatalog | undefined {
        return typeof this.#catalog === "function" ? this.#catalog() : this.#catalog
    }

    /** The key with the names of the moment; one whose function fails is bound to nothing, never to what it was before. */
    #current(key: StoredKey): StoredKey {
        const followed = this.#followed.get(key.id)
        if (followed === undefined || key.mounted !== true) return key
        const answer = (read: (() => readonly string[]) | undefined, listed: readonly string[], field: string): readonly string[] => {
            if (read === undefined) return listed
            const value: unknown = read()
            if (Array.isArray(value)) return names(value as string[], field, null)
            // An async function is no list either; its own failure must not go unhandled.
            if (value instanceof Promise) value.catch(() => undefined)
            throw invalid(`${field} must be a list of names`)
        }
        try {
            return { ...key, profiles: answer(followed.profiles, key.profiles, "profiles"), models: answer(followed.models, key.models, "models") }
        } catch {
            // The function's own failure may quote what it read, so it is not carried.
            this.#onError?.(new KeyAdminError("invalid", `mounted key "${key.label}": its profiles or models function failed or answered no list of names`))
            const bound: StoredKey = { ...key, profiles: [], models: [] }
            this.#unbound.add(bound)
            return bound
        }
    }

    /** True for a key `authenticate` answered bound to nothing because its `profiles` or `models` function failed. */
    bindingFailed(key: StoredKey): boolean {
        return this.#unbound.has(key)
    }

    #bindings(spec: KeyPatch, base: VirtualKey | null, catalog: RouterCatalog | undefined, followed = false): Pick<VirtualKey, "owner" | "profiles" | "models" | "allowFallback" | "quota" | "enabled"> {
        const knownProfiles = catalog === undefined ? null : new Set(catalog.profiles.map((profile) => profile.name))
        const knownModels = catalog === undefined ? null : new Set(catalog.models.flatMap((model) => [model.id, ...model.aliases]))
        const owner = spec.owner ?? base?.owner ?? null
        if (owner !== null && (typeof owner !== "string" || owner.length > 200)) throw invalid("owner must be a string of at most 200 characters")
        const profiles = spec.profiles === undefined && base !== null ? base.profiles : names(spec.profiles, "profiles", knownProfiles)
        const models = spec.models === undefined && base !== null ? base.models : names(spec.models, "models", knownModels)
        // Names that follow the app may be none at the start.
        if (!followed && profiles.length === 0 && models.length === 0) throw invalid("a key needs at least one profile or model it may call")
        return {
            owner,
            profiles,
            models,
            allowFallback: bool(spec.allowFallback, "allowFallback", base?.allowFallback ?? true),
            quota: spec.quota === undefined && base !== null ? base.quota : quotaOf(spec.quota),
            enabled: bool(spec.enabled, "enabled", base?.enabled ?? true),
        }
    }

    async #find(id: string): Promise<StoredKey> {
        const key = this.#mountedById.get(id) ?? (await this.store.get(id))
        if (key === undefined) throw new KeyAdminError("not_found", `no key has id "${id}"`)
        return key
    }

    /** A key an admin change may touch: a mounted key is refused. */
    async #changeable(id: string): Promise<StoredKey> {
        const key = await this.#find(id)
        if (key.mounted === true) throw new KeyAdminError("mounted", `key "${id}" is mounted from a secret the app holds: it changes by changing that secret and redeploying`)
        return key
    }

    /** Issues a key; the secret is returned now and never again. */
    async create(spec: KeySpec): Promise<IssuedKey> {
        if (typeof spec.label !== "string" || !LABEL.test(spec.label)) throw invalid("label must be 1 to 32 lowercase letters, digits or underscores")
        const issued = this.#issue(spec.label)
        const key: StoredKey = {
            id: `key_${randomBytes(8).toString("hex")}`,
            label: spec.label,
            hint: issued.hint,
            ...this.#bindings(spec, null, this.#now()),
            createdAt: this.#clock(),
            rotatedAt: null,
            revokedAt: null,
            hash: issued.hash,
        }
        await this.store.put(key)
        return { key: publicKey(key), secret: issued.secret }
    }

    /** Lists every key, mounted and stored, oldest first. */
    async list(): Promise<VirtualKey[]> {
        return [...[...this.#mountedById.values()].map((key) => this.#current(key)), ...(await this.store.list())].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).map(publicKey)
    }

    /** Reads one key. */
    async get(id: string): Promise<VirtualKey> {
        return publicKey(this.#current(await this.#find(id)))
    }

    /** Revokes a key for good: its secret answers 401 from now on. Revoking twice is a no-op. */
    async revoke(id: string): Promise<VirtualKey> {
        const key = await this.#changeable(id)
        if (key.revokedAt !== null) return publicKey(key)
        const revoked: StoredKey = { ...key, enabled: false, revokedAt: this.#clock() }
        await this.store.put(revoked)
        return publicKey(revoked)
    }

    /** Replaces a key's secret, keeping its id, bindings and usage; the old secret answers 401 from now on. */
    async rotate(id: string): Promise<IssuedKey> {
        const key = await this.#changeable(id)
        if (key.revokedAt !== null) throw new KeyAdminError("revoked", `key "${id}" is revoked`)
        const issued = this.#issue(key.label)
        const rotated: StoredKey = { ...key, hash: issued.hash, hint: issued.hint, rotatedAt: this.#clock() }
        await this.store.put(rotated)
        return { key: publicKey(rotated), secret: issued.secret }
    }

    /** Changes a key's bindings; a field left out keeps its value. */
    async update(id: string, patch: KeyPatch): Promise<VirtualKey> {
        const key = await this.#changeable(id)
        if (key.revokedAt !== null) throw new KeyAdminError("revoked", `key "${id}" is revoked`)
        const updated: StoredKey = { ...key, ...this.#bindings(patch, key, this.#now()) }
        await this.store.put(updated)
        return publicKey(updated)
    }

    /** A key's usage per UTC day from `from` to `to` (default: the current month), with the totals. */
    async usage(id: string, range: { readonly from?: string; readonly to?: string } = {}): Promise<KeyUsage> {
        const key = await this.#find(id)
        const today = dayOf(this.#clock())
        const from = range.from ?? `${today.slice(0, 8)}01`
        const to = range.to ?? today
        if (!DAY.test(from) || !DAY.test(to)) throw invalid("from and to must be days, YYYY-MM-DD")
        const rows = await this.store.usage(id, from, to)
        const outcomes: Record<string, number> = {}
        const totals = { requests: 0, succeeded: 0, failed: 0, promptTokens: 0, completionTokens: 0, cost: 0, latencyMs: 0 }
        for (const row of rows) {
            totals.requests += row.requests
            totals.succeeded += row.succeeded
            totals.failed += row.failed
            totals.promptTokens += row.promptTokens
            totals.completionTokens += row.completionTokens
            totals.cost += row.cost
            totals.latencyMs += row.latencyMs
            for (const [outcome, count] of Object.entries(row.outcomes)) outcomes[outcome] = (outcomes[outcome] ?? 0) + count
        }
        return { key: publicKey(this.#current(key)), from, to, rows, totals: { ...totals, outcomes } }
    }

    /** The mounted or stored key a secret names, or undefined; the caller decides what a revoked or disabled key means. */
    async authenticate(secret: string): Promise<StoredKey | undefined> {
        if (!secret.startsWith("sk-starci-")) return undefined
        const hash = hashSecret(secret)
        const mounted = this.#mountedByHash.get(hash)
        return mounted === undefined ? this.store.byHash(hash) : this.#current(mounted)
    }
}
