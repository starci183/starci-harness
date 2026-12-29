/** A sign-out the server has not heard yet, remembered in this browser until it is finished. */
export interface PendingSignOut {
    /** Whether one is waiting. */
    isSet(): boolean
    set(): void
    clear(): void
    /** Calls `onChange` when another tab set or cleared it. */
    watch(onChange: () => void): void
}

/** The storage key, one per API origin. */
const STORAGE_KEY = "starci-auth-signout"

/** The cookie of the page's own origin that lets its server know: only a flag, no secret. */
const COOKIE_NAME = "starci_signout"

/** 400 days, the longest a browser keeps a cookie. */
const COOKIE_MAX_AGE_SECONDS = 34_560_000

/** Whether the `Cookie` header of a request says that this browser is waiting to finish a sign-out. */
export const saysSignOutPending = (cookie: string): boolean => cookie.split(";").some((part) => part.trim() === `${COOKIE_NAME}=1`)

/** The part of the browser used here; a server has none of it. */
interface BrowserGlobals {
    readonly localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
    readonly document?: { cookie: string }
    readonly addEventListener?: (type: string, listener: (event: { readonly key?: string | null }) => void) => void
}

const browser = (): BrowserGlobals => globalThis

export const createPendingSignOut = (origin: () => string): PendingSignOut => {
    const key = (): string => `${STORAGE_KEY}:${origin()}`
    // Stands in for the storage where the browser has none or refuses it; then only this tab knows.
    let held = false
    const write = (act: () => void): boolean => {
        try {
            act()
            return true
        } catch {
            return false
        }
    }
    const cookie = (maxAge: number): void => {
        const page = browser().document
        if (page !== undefined) write(() => (page.cookie = `${COOKIE_NAME}=${maxAge === 0 ? "" : "1"}; Path=/; SameSite=Lax; Max-Age=${String(maxAge)}`))
    }
    return {
        isSet: () => {
            if (held) return true
            try {
                return (browser().localStorage?.getItem(key()) ?? null) !== null
            } catch {
                return false
            }
        },
        set: () => {
            const storage = browser().localStorage
            cookie(COOKIE_MAX_AGE_SECONDS)
            held = storage === undefined || !write(() => {
                storage.setItem(key(), "1")
            })
        },
        clear: () => {
            held = false
            cookie(0)
            write(() => browser().localStorage?.removeItem(key()))
        },
        watch: (onChange) => {
            browser().addEventListener?.("storage", (event) => {
                if (event.key === key()) onChange()
            })
        },
    }
}
