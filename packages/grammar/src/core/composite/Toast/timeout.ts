import type { ToastOptions } from "./index.js"

// How long a toast stays: plain values, which a server component can read too.

/** How long a toast that carries no decision stays. */
export const DEFAULT_TOAST_TIMEOUT = 5000

/** Resolve the effective auto-dismiss delay; `0` means the toast persists. */
export const toastTimeoutFor = (toast: ToastOptions): number => {
    if (toast.timeout !== undefined) return Math.max(0, toast.timeout)
    if (toast.action !== undefined || toast.tone === "negative" || toast.tone === "pending") return 0
    return DEFAULT_TOAST_TIMEOUT
}
