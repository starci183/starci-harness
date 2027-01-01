import { AUTH_DOORS } from "../contracts/index.ts"
import type { AccessGrant, AuthDoorName, AuthOutcome, SessionUser } from "../contracts/index.ts"
import { createDoorWait } from "./door-wait.ts"
import { authFailure, authOk, failureOfStatus, isSignedOutStatus, isTransientStatus } from "./outcome.ts"
import type { StatusCodes } from "./outcome.ts"
import { createPendingSignOut, saysSignOutPending } from "./pending-sign-out.ts"
import { createSessionStore, createSingleFlight } from "./session.ts"
import type { SessionEvent, SessionListener, SessionSnapshot } from "./session.ts"

/**
 * How long a session read (`GET /auth/session`, the server's check of a cookie) waits for its answer: the limit the OIDC half of this
 * package puts on a call to an identity provider. It rotates nothing, so a cut read is simply asked again.
 */
export const DEFAULT_SESSION_TIMEOUT_MS = 10_000

/**
 * How long a refresh waits for its answer. A refresh rotates the token, so a cut one may have succeeded on the back end without this
 * browser seeing the new cookie. It is therefore sent once more at once, while the back end still takes the spent token for a racing
 * one (its `reuseGraceMs`, 30 seconds). 20 seconds and no less, so that a back end needing 10 to 20 is not cut; the 10 left are what
 * the second send has to arrive in.
 */
export const DEFAULT_REFRESH_TIMEOUT_MS = 20_000

/** What a door answered. A refusal is an answer, not a throw: the status says what happened. */
export interface AuthDoorAnswer {
    readonly status: number
    readonly body: unknown
}

/** The event a listener hears. */
export type AuthEvent = SessionEvent

/** Called on every sign-in, sign-out and token refresh with the id of the person the session belongs to (null when signed out). */
export type AuthListener = SessionListener

/**
 * How a sign-out ended: `ended` once the server answered, `pending` while it has not. A pending one signs this browser out at once,
 * is remembered, and is finished before anything else is asked for the person.
 */
export type SignOutOutcome = "ended" | "pending"

/** What a view reads: loading until the first answer, then signed in or out. The object changes only when the session does. */
export type AuthSnapshot = SessionSnapshot<SessionUser>

/** What a door throws when the client stops waiting for it. */
class DoorTimeout extends Error {
    override readonly name = "TimeoutError"
}

/** Why a refresh is cut: something newer settles the session. */
class Overtaken extends Error {
    override readonly name = "AbortError"
}

/** The name of the browser lock over the requests that write the session cookie, in all tabs. */
const COOKIE_LOCK = "starci-auth-cookie"

/** The longest a request waits for that lock before it is sent anyway. */
const COOKIE_LOCK_WAIT_MS = 2_000

/** The longest told `Retry-After` a refresh sits out between its own tries; for a longer one it gives up, so that no request hangs on it. */
const TOLD_RETRY_MAX_MS = 3_000

/** The part of the Web Locks API used here; a browser without it has none. */
interface CookieLocks {
    request(name: string, options: { readonly mode: "shared" | "exclusive"; readonly signal: AbortSignal }, held: () => Promise<void>): Promise<unknown>
}

const locksOf = (): CookieLocks | undefined => (globalThis as { readonly navigator?: { readonly locks?: CookieLocks } }).navigator?.locks

/** The options of the client. */
export interface AuthClientOptions {
    /** The API origin the doors live on. */
    readonly apiOrigin: string | (() => string)
    /** The fetch to use (the global one when absent). */
    readonly fetch?: typeof fetch | undefined
    /** Refresh this long before the token really expires, so a request never carries a dying one (15 seconds). */
    readonly refreshAheadMs?: number | undefined
    /** Tries a refresh makes before it gives up on a busy or unreachable back end (4). */
    readonly retryAttempts?: number | undefined
    /** The base of the linear backoff between tries, in milliseconds (400), and the first pause after a door was given up; that one doubles up to 30 seconds. */
    readonly retryBaseMs?: number | undefined
    /** The longest a refresh, a sign-in, a sign-up or a sign-out waits for its answer (20 seconds). Keep it well under the back end's `reuseGraceMs`; 0 or `Infinity`: no limit. */
    readonly refreshTimeoutMs?: number | undefined
    /** The longest a session read waits for its answer (10 seconds). */
    readonly sessionTimeoutMs?: number | undefined
    /** The clock in milliseconds (`Date.now`). */
    readonly now?: (() => number) | undefined
    /** The pause between tries (a timer). */
    readonly sleep?: ((ms: number) => Promise<void>) | undefined
}

/** The front-end client of the auth doors: the access token lives in this closure's memory only, never in storage or a cookie. */
export interface AuthClient {
    /**
     * Calls a door with the credentials of the browser; a transport failure rejects, any answer resolves. `cookie` is the header a server
     * forwards. The refresh and session doors also reject, with a `TimeoutError`, when their answer is not there within its limit; a
     * `fetch` of the app's own passes `init.signal` on, or that limit cuts nothing.
     */
    door(name: AuthDoorName, body?: object, cookie?: string): Promise<AuthDoorAnswer>
    /** Signs in with email and password and keeps the grant; a refusal is an outcome. */
    signIn(body: object): Promise<AuthOutcome<SessionUser>>
    /** Calls a door that returns no grant (signup, resend, confirm, forgot, reset) and maps its answer to an outcome. */
    send(name: AuthDoorName, body: object, fallbacks?: StatusCodes): Promise<AuthOutcome<unknown>>
    /**
     * Ends the session of the cookie and forgets the token; the token is forgotten even when the door cannot be reached. Then the
     * answer is `pending`, the snapshot says `signOutPending`, and the door is asked again before any refresh or sign-in (also when the
     * browser comes back online, and after a reload) until it answers. Between two of those the client pauses (see `renew`). A call by
     * hand skips its own pause, but not a `Retry-After` the door named: then nothing is sent and the answer is `pending`.
     */
    signOut(): Promise<SignOutOutcome>
    /**
     * Refreshes through the httpOnly cookie. Overlapping calls share one refresh. `undefined` when it cannot be refreshed. It is also
     * how to try again while the snapshot says `unreachable`. After a 429, a 5xx or a lost connection the door is left alone for the
     * `Retry-After` it named (5 minutes at most), else for a pause that grows from `retryBaseMs` to 30 seconds: a call within that time
     * sends nothing and answers `undefined`.
     */
    renew(): Promise<string | undefined>
    /** The access token of the current session, refreshed when missing or about to expire; `undefined` when signed out. */
    accessToken(): Promise<string | undefined>
    /** The held access token without any request. */
    peek(): string | undefined
    /** The signed-in person (id, email and the full name when the account has one), or null when signed out or `unreachable`. */
    user(): Promise<SessionUser | null>
    /** The `Authorization` header of the current session (an empty object when signed out). */
    headers(): Promise<Record<string, string>>
    /** Keeps a grant a door answered (an OAuth landing, a sign-in the app ran itself) and announces it. */
    keep(grant: AccessGrant, event?: AuthEvent): void
    /** Forgets the token (sign-out, or a refresh the back end refused). */
    drop(): void
    /** Listens to auth events; the first answer comes from a refresh. Answers the function that stops listening. */
    subscribe(listener: AuthListener): () => void
    /** The current snapshot (stable between changes). */
    getSnapshot: () => AuthSnapshot
    /** The snapshot for server rendering: always loading. */
    getServerSnapshot: () => AuthSnapshot
    /** Calls `onChange` when the snapshot changes (the shape `useSyncExternalStore` takes). */
    watch: (onChange: () => void) => () => void
    /** Asks the back end whether the given `Cookie` header holds a live session (server side); the door does not rotate the cookie. */
    checkSession(cookie: string | null): Promise<AuthOutcome<true>>
}

const isGrant = (value: unknown): value is AccessGrant =>
    typeof value === "object" &&
    value !== null &&
    "accessToken" in value &&
    typeof value.accessToken === "string" &&
    "expiresIn" in value &&
    typeof value.expiresIn === "number"

const fieldOf = (value: unknown, key: string): unknown =>
    typeof value === "object" && value !== null ? Object.entries(value).find(([name]) => name === key)?.[1] : undefined

const claimsOf = (token: string): { readonly sub?: unknown; readonly email?: unknown; readonly name?: unknown } => {
    const payload = token.split(".")[1]
    if (payload === undefined) return {}
    try {
        const parsed: unknown = JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/")))
        return typeof parsed === "object" && parsed !== null ? parsed : {}
    } catch {
        return {}
    }
}

/** The full name of a person, when a grant or a token names one. */
const nameOf = (name: unknown): { readonly name?: string } => (typeof name === "string" ? { name } : {})

const userOf = (grant: AccessGrant): SessionUser | null => {
    if (typeof grant.user === "object" && typeof grant.user.id === "string") {
        return { id: grant.user.id, email: typeof grant.user.email === "string" ? grant.user.email : "", ...nameOf(fieldOf(grant.user, "name")) }
    }
    const { sub, email, name } = claimsOf(grant.accessToken)
    return typeof sub === "string" ? { id: sub, email: typeof email === "string" ? email : "", ...nameOf(name) } : null
}

const MILLISECONDS = 1000

/** The longest delay a timer holds; a longer one fires at once. */
const TIMER_MAX_MS = 2_147_483_647

const timerPause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        const timer = setTimeout(() => {
            clearTimeout(timer)
            resolve()
        }, ms)
    })

/** Creates the one auth client of a front end (one instance, like the event stream). */
export const createAuthClient = (options: AuthClientOptions): AuthClient => {
    const fetcher = options.fetch ?? ((input, init) => fetch(input, init))
    const refreshAheadMs = options.refreshAheadMs ?? 15_000
    const attemptsMax = options.retryAttempts ?? 4
    const retryBaseMs = options.retryBaseMs ?? 400
    const now = options.now ?? Date.now
    const pause = options.sleep ?? timerPause
    const refreshTimeoutMs = options.refreshTimeoutMs ?? DEFAULT_REFRESH_TIMEOUT_MS
    const sessionTimeoutMs = options.sessionTimeoutMs ?? DEFAULT_SESSION_TIMEOUT_MS
    const originOf = (): string => (typeof options.apiOrigin === "string" ? options.apiOrigin : options.apiOrigin())

    let token: string | undefined
    let expiresAt = 0
    let announced = false
    let user: SessionUser | null = null
    const pendingSignOut = createPendingSignOut(originOf)
    // When each of these doors may be asked again without a person asking for it; whatever settles the session ends both waits.
    const waits = { refresh: createDoorWait(now, retryBaseMs), logout: createDoorWait(now, retryBaseMs) }
    const endWaits = (): void => {
        waits.refresh.clear()
        waits.logout.clear()
    }
    // Counts what settled the session (a grant, a refusal, a sign-out), so a refresh knows whether anything did while it ran.
    let answers = 0
    // The refresh in flight is cut through this; sign-in, sign-up and sign-out take turns, and no refresh is sent meanwhile.
    let running = new AbortController()
    let turn: Promise<void> | undefined
    // The snapshot, the listeners and the watchers are the session store shared with every provider's client (./session.ts); the first
    // answer of a subscription reads this client's facts at call time.
    const store = createSessionStore<SessionUser>({
        announced: () => announced,
        announce: () => {
            announced = true
        },
        held: () => token !== undefined,
        userId: () => user?.id ?? null,
        renew: () => renew(),
        refreshing: () => flight.running(),
    })

    const keep = (grant: AccessGrant, event: AuthEvent = "TOKEN_REFRESHED"): void => {
        token = grant.accessToken
        expiresAt = now() + grant.expiresIn * MILLISECONDS
        announced = true
        answers += 1
        running.abort(new Overtaken())
        // Only a new grant reaches this while a sign-out waits: the sign-in replaced the old cookie and its session.
        pendingSignOut.clear()
        endWaits()
        user = userOf(grant)
        store.signedIn(user)
        store.emit(event, user?.id ?? null)
    }

    const drop = (): void => {
        const had = token !== undefined
        const first = !announced
        answers += 1
        running.abort(new Overtaken())
        token = undefined
        expiresAt = 0
        announced = true
        user = null
        store.signedOut(pendingSignOut.isSet())
        if (had) store.emit("SIGNED_OUT", null)
        else if (first) store.emit("INITIAL_SESSION", null)
    }

    const limitOf = (name: AuthDoorName): number | undefined => {
        if (name === "refresh" || name === "login" || name === "signup" || name === "logout") return refreshTimeoutMs
        return name === "session" ? sessionTimeoutMs : undefined
    }

    const door = async (name: AuthDoorName, body?: object, cookie?: string, overtaken?: AbortSignal): Promise<AuthDoorAnswer> => {
        const get = name === "session" || name === "jwks"
        const limit = limitOf(name)
        const cut = new AbortController()
        const give = (): void => {
            cut.abort(overtaken?.reason)
        }
        if (overtaken?.aborted === true) give()
        else overtaken?.addEventListener("abort", give, { once: true })
        // A limit no timer can hold (0, Infinity, more than the longest delay) cuts nothing.
        const timer = limit === undefined || !(limit > 0 && limit <= TIMER_MAX_MS) ? undefined : setTimeout(() => {
                      cut.abort(new DoorTimeout(`no answer from the ${name} door in ${String(limit)} ms`))
                  }, limit)
        try {
            const response = await fetcher(`${originOf()}${AUTH_DOORS[name]}`, {
                method: get ? "GET" : "POST",
                credentials: "include",
                headers: {
                    ...(get ? {} : { "content-type": "application/json" }),
                    ...(cookie === undefined ? {} : { cookie }),
                },
                ...(get ? {} : { body: JSON.stringify(body ?? {}) }),
                ...(limit === undefined && overtaken === undefined ? {} : { signal: cut.signal }),
            })
            if (name === "refresh" || name === "logout") waits[name].hear(response.status, response.headers.get("retry-after"))
            const parsed: unknown = await response.json().catch(() => {
                // A body cut halfway reads as unreadable: then it is the limit that ended it. A whole answer is kept, however late.
                cut.signal.throwIfAborted()
                return undefined
            })
            return { status: response.status, body: parsed }
        } catch (error) {
            throw cut.signal.aborted ? cut.signal.reason : error
        } finally {
            clearTimeout(timer)
        }
    }

    const refreshEvent = (): AuthEvent => {
        if (!announced) return "INITIAL_SESSION"
        return token === undefined ? "SIGNED_IN" : "TOKEN_REFRESHED"
    }

    // A sign-in, a sign-up and a sign-out write the cookie alone; refreshes share the lock among themselves. So an older answer
    // lands before a newer request leaves. A request waits a short time at most: the back end ends the session a sign-in replaces.
    const inCookieOrder = <T>(mode: "shared" | "exclusive", send: () => Promise<T>, cut?: AbortSignal): Promise<T> => {
        const locks = locksOf()
        if (locks === undefined) return send()
        return new Promise<T>((resolve, reject) => {
            let sent: Promise<T> | undefined
            const go = (): Promise<T> => {
                sent ??= send()
                resolve(sent)
                return sent
            }
            const waiting = new AbortController()
            const timer = setTimeout(() => {
                waiting.abort()
                void go().catch(reject)
            }, COOKIE_LOCK_WAIT_MS)
            locks
                .request(COOKIE_LOCK, { mode, signal: waiting.signal }, () => {
                    clearTimeout(timer)
                    const request = go()
                    return new Promise<void>((release) => {
                        const end = (): void => {
                            release()
                        }
                        request.then(end, end)
                        if (cut?.aborted === true) end()
                        else cut?.addEventListener("abort", end, { once: true })
                    })
                })
                .catch((error: unknown) => {
                    clearTimeout(timer)
                    if (!waiting.signal.aborted) reject(error instanceof Error ? error : new Error("the cookie lock failed"))
                })
        })
    }

    // A cut send is followed at once by one more, whatever `retryAttempts` says, so a rotation whose answer was lost gets its
    // successor inside the back end's grace window. `since` is `answers` when the refresh began: once it moved, or the refresh was
    // cut, neither a grant nor a refusal of this refresh counts and nothing is sent again. Once given up, the door is left alone a while.
    const requestRefresh = async (since: number, overtaken: AbortSignal, attempt = 1, isResent = false): Promise<string | undefined> => {
        const isStale = (): boolean => overtaken.aborted || answers !== since || pendingSignOut.isSet()
        const retry = async (): Promise<string | undefined> => {
            const backoffMs = retryBaseMs * attempt
            const toldMs = waits.refresh.toldMs()
            if (attempt >= attemptsMax || toldMs > Math.max(backoffMs, TOLD_RETRY_MAX_MS)) {
                waits.refresh.giveUp()
                return undefined
            }
            await pause(Math.max(backoffMs, toldMs))
            return isStale() ? undefined : requestRefresh(since, overtaken, attempt + 1, isResent)
        }
        try {
            const answer = await inCookieOrder("shared", () => door("refresh", undefined, undefined, overtaken), overtaken)
            if (isStale()) return undefined
            if (answer.status < 200 || answer.status >= 300) {
                if (isTransientStatus(answer.status)) return await retry()
                if (isSignedOutStatus(answer.status)) {
                    endWaits()
                    drop()
                }
                return undefined
            }
            if (!isGrant(answer.body)) return undefined
            keep(answer.body, refreshEvent())
            return answer.body.accessToken
        } catch (error) {
            if (isStale()) return undefined
            if (!(error instanceof DoorTimeout)) return retry()
            if (!isResent) return requestRefresh(since, overtaken, attempt, true)
            waits.refresh.giveUp()
            return undefined
        }
    }

    // Only the back end signs a person out: a refresh that brought neither a grant nor a refusal leaves the session as it was.
    // A refresh cut by a turn that then settled nothing is asked again.
    const refreshOnce = async (): Promise<string | undefined> => {
        const before = answers
        for (;;) {
            while (turn !== undefined) await turn
            // A sign-out the server has not heard comes first: no refresh is sent while one waits.
            if (pendingSignOut.isSet()) {
                await inTurn(() => finishSignOut(waits.logout.isHeld()))
                drop()
                return undefined
            }
            if (answers !== before) return token
            if (waits.refresh.isHeld()) {
                store.unreachable()
                return undefined
            }
            running = new AbortController()
            const { signal } = running
            const held = await requestRefresh(before, signal)
            if (pendingSignOut.isSet()) continue
            if (answers !== before) return token
            if (signal.aborted) continue
            if (held === undefined) store.unreachable()
            return held
        }
    }

    // The latest turn wins: the refresh in flight is cut before the request of the turn leaves.
    const inTurn = <T>(act: () => Promise<T>): Promise<T> => {
        running.abort(new Overtaken())
        const run = turn === undefined ? act() : turn.then(act)
        const done = run
            .then(
                () => undefined,
                () => undefined,
            )
            .then(() => {
                if (turn === done) turn = undefined
            })
        turn = done
        return run
    }

    // Many requests answered 401 together refresh once: the others await the one in flight.
    const flight = createSingleFlight(refreshOnce)
    const renew = (): Promise<string | undefined> => flight.run()

    const accessToken = async (): Promise<string | undefined> =>
        token !== undefined && expiresAt - refreshAheadMs > now() ? token : renew()

    const outcomeOfAnswer = (answer: AuthDoorAnswer, fallbacks?: StatusCodes): AuthOutcome<unknown> => {
        if (answer.status >= 200 && answer.status < 300) return authOk(answer.body)
        const code = fieldOf(answer.body, "code")
        return failureOfStatus(answer.status, typeof code === "string" ? code : undefined, fallbacks)
    }

    const ask: AuthClient["send"] = async (name, body, fallbacks) => {
        try {
            const writes = name === "login" || name === "signup"
            return outcomeOfAnswer(await (writes ? inCookieOrder("exclusive", () => door(name, body)) : door(name, body)), fallbacks)
        } catch {
            return authFailure("unavailable", "transport")
        }
    }

    const send: AuthClient["send"] = (name, body, fallbacks) =>
        name === "signup" ? inTurn(() => ask(name, body, fallbacks)) : ask(name, body, fallbacks)

    const enter = async (body: object): Promise<AuthOutcome<SessionUser>> => {
        if (pendingSignOut.isSet() && !(await finishSignOut(waits.logout.toldMs() > 0))) return authFailure("unavailable", "sign-out-pending")
        const outcome = await ask("login", body)
        if (!outcome.success) return outcome
        if (!isGrant(outcome.data)) return authFailure("unavailable", "grant")
        keep(outcome.data, "SIGNED_IN")
        const person = userOf(outcome.data)
        return person === null ? authFailure("unavailable", "grant") : authOk(person)
    }

    const signIn: AuthClient["signIn"] = (body) => inTurn(() => enter(body))

    // Asks the logout door while a sign-out waits; true once none does. The lock and the second look make one tab send it. `isHeld`: the
    // door is to be left alone now, so nothing is sent and the sign-out goes on waiting.
    const finishSignOut = (isHeld: boolean): Promise<boolean> => {
        if (isHeld) return Promise.resolve(false)
        return inCookieOrder("exclusive", async () => {
            if (!pendingSignOut.isSet()) return true
            const isHeard = await door("logout").then(
                ({ status }) => !isTransientStatus(status),
                () => false,
            )
            if (!isHeard) {
                waits.logout.giveUp()
                return false
            }
            pendingSignOut.clear()
            endWaits()
            return true
        })
    }

    const leave = async (): Promise<SignOutOutcome> => {
        // Remembered before the request leaves, so that a page closed meanwhile finishes it later.
        pendingSignOut.set()
        const ended = await finishSignOut(waits.logout.toldMs() > 0)
        drop()
        return ended ? "ended" : "pending"
    }

    const signOut: AuthClient["signOut"] = () => inTurn(leave)

    // The other tabs follow: signed out when one begins to sign out, the wait over when one finishes it.
    pendingSignOut.watch(() => {
        if (!pendingSignOut.isSet()) waits.logout.clear()
        if (pendingSignOut.isSet() || store.getSnapshot().signOutPending === true) drop()
    })
    ;(globalThis as { readonly addEventListener?: (type: string, listener: () => void) => void }).addEventListener?.("online", () => {
        waits.refresh.endPause()
        waits.logout.endPause()
        if (pendingSignOut.isSet()) void renew()
    })

    const checkSession: AuthClient["checkSession"] = async (cookie) => {
        if (cookie === null || cookie === "") return authFailure("refused", "no-session")
        if (saysSignOutPending(cookie)) return authFailure("refused", "sign-out-pending")
        try {
            const answer = await door("session", undefined, cookie)
            if (answer.status >= 200 && answer.status < 300) return authOk(true)
            return authFailure(isSignedOutStatus(answer.status) ? "refused" : "unavailable", String(answer.status))
        } catch {
            return authFailure("unavailable", "transport")
        }
    }

    return {
        door,
        signIn,
        send,
        signOut,
        renew,
        accessToken,
        peek: () => token,
        user: async () => ((await accessToken()) === undefined ? null : user),
        headers: async () => {
            const held = await accessToken()
            return held === undefined ? {} : { authorization: `Bearer ${held}` }
        },
        keep,
        drop,
        subscribe: store.subscribe,
        getSnapshot: store.getSnapshot,
        getServerSnapshot: store.getServerSnapshot,
        watch: store.watch,
        checkSession,
    }
}
