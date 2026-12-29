"use client"

import { useTransition } from "react"
import { authClient } from "@/modules/auth"

/** What the retry hook answers: whether a try runs and the try itself. */
export interface RetrySession {
    readonly pending: boolean
    readonly retry: () => void
}

/** Asks the back end for the session again. The answer needs no state here: the session effect reports it. */
export const useRetrySession = (): RetrySession => {
    const [pending, startTransition] = useTransition()
    const retry = (): void =>
        startTransition(async () => {
            await authClient.refreshAccessToken()
        })
    return { pending, retry }
}
