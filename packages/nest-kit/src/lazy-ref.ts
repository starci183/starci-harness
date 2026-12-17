import { Inject, Scope } from "@nestjs/common"
import type { FactoryProvider, InjectionToken, OnModuleInit } from "@nestjs/common"
import { ModuleRef } from "@nestjs/core"

/** Why a `LazyRef` refused to resolve. */
export type LazyRefRefusal = "too-early" | "scoped" | "missing"

/** The refusal of a `LazyRef`: `too-early` (asked while the container is still constructing), `scoped` (a transient or request-scoped token), `missing` (nothing provides it). */
export class LazyRefError extends Error {
    /** The refusal, for a caller or a spec to branch on. */
    readonly code: LazyRefRefusal

    /**
     * @param code - The refusal.
     * @param token - The token that was asked for, named in the message.
     */
    constructor(code: LazyRefRefusal, token: InjectionToken) {
        super(`LazyRef(${nameOf(token)}): ${MESSAGES[code]}`)
        this.name = "LazyRefError"
        this.code = code
    }
}

const MESSAGES: Readonly<Record<LazyRefRefusal, string>> = {
    "too-early": "asked during construction; ask from a method or onApplicationBootstrap, after the container is built",
    scoped: "the token is transient or request-scoped; a lazy reference holds one singleton",
    missing: "no provider of the app resolves the token",
}

/** A readable name of a token for a message. */
const nameOf = (token: InjectionToken): string => (typeof token === "function" ? token.name : String(token))

/**
 * A lazy handle on a singleton provider, the one legal way to break a constructor cycle: the service takes `LazyRef<T>` in its constructor
 * (`@InjectLazy(Token)`) and calls `get()` from a method, so neither side waits for the other while the container is built. The first `get()`
 * resolves the token through the app's own `ModuleRef` (`{ strict: false }`) and caches the instance on this handle (never in a static), so two
 * apps built in one process each resolve their own instance.
 */
export class LazyRef<T> implements OnModuleInit {
    #ready = false
    #resolved = false
    #value: T | undefined
    readonly #moduleRef: ModuleRef
    readonly #token: InjectionToken

    /**
     * @param moduleRef - The `ModuleRef` of the app the handle belongs to.
     * @param token - The token of the singleton to resolve.
     */
    constructor(moduleRef: ModuleRef, token: InjectionToken) {
        this.#moduleRef = moduleRef
        this.#token = token
    }

    /** Marks the container as built: from here on `get()` resolves. */
    onModuleInit(): void {
        this.#ready = true
    }

    /**
     * The singleton behind the token, resolved on the first call and cached on this handle.
     *
     * @returns The instance.
     * @throws {LazyRefError} `too-early` during construction, `scoped` for a transient or request-scoped token, `missing` when nothing provides it.
     */
    get(): T {
        if (this.#resolved) return this.#value as T
        if (!this.#ready) throw new LazyRefError("too-early", this.#token)
        let scope: Scope
        try {
            scope = this.#moduleRef.introspect(this.#token as string | symbol).scope
        } catch {
            throw new LazyRefError("missing", this.#token)
        }
        if (scope !== Scope.DEFAULT) throw new LazyRefError("scoped", this.#token)
        this.#value = this.#moduleRef.get<T>(this.#token, { strict: false })
        this.#resolved = true
        return this.#value
    }
}

/** The provider token of the lazy handle on a class token; a string or symbol token maps through the global symbol registry. */
const LAZY_CLASS_TOKENS = new WeakMap<object, symbol>()

/**
 * The provider token under which the `LazyRef` of `token` is provided: one per token, the same for `@InjectLazy` and `lazyProvider`. It holds
 * identities only (a token to its symbol), never an instance, so apps built side by side share nothing.
 *
 * @param token - The token of the singleton.
 * @returns The token of its lazy handle.
 */
export const lazyTokenOf = (token: InjectionToken): symbol => {
    if (typeof token === "string") return Symbol.for(`starci.lazy:${token}`)
    if (typeof token === "symbol") return Symbol.for(`starci.lazy:${Symbol.keyFor(token) ?? token.description ?? "symbol"}`)
    const known = LAZY_CLASS_TOKENS.get(token)
    if (known !== undefined) return known
    const made = Symbol(`starci.lazy:${token.name}`)
    LAZY_CLASS_TOKENS.set(token, made)
    return made
}

/**
 * The provider of the lazy handle on `token`: list it in the providers of the module whose service injects it with `@InjectLazy(token)`.
 *
 * @param token - The token of the singleton.
 * @returns A factory provider of `LazyRef<T>` over the app's `ModuleRef`.
 */
export const lazyProvider = <T>(token: InjectionToken): FactoryProvider<LazyRef<T>> => ({
    provide: lazyTokenOf(token),
    useFactory: (moduleRef: ModuleRef): LazyRef<T> => new LazyRef<T>(moduleRef, token),
    inject: [ModuleRef],
})

/**
 * Injects the `LazyRef<T>` of `token` (provided by `lazyProvider(token)`): `constructor(@InjectLazy(Rooms) private readonly rooms: LazyRef<Rooms>)`,
 * then `this.rooms.get().posted(...)` from a method.
 *
 * @param token - The token of the singleton.
 * @returns The parameter decorator.
 */
export const InjectLazy = (token: InjectionToken): PropertyDecorator & ParameterDecorator => Inject(lazyTokenOf(token))
