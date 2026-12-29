"use client"

import { useEffect } from "react"
import { useTaskEditor } from "@/hooks/zustand/taskEditor"
import { authClient } from "@/modules/auth"
import { reachChanged, sessionChanged, sessionLate, useAppDispatch } from "@/redux"

/** How long the first answer may take before the sign-in form stops waiting for it. */
const LATE_AFTER_MS = 1000

/**
 * Keeps the redux session slice equal to modules/auth by subscribing to its session events: the subscription reports the
 * session the reader has now, then every change, and whether the back end could be reached. A first answer that is late is
 * said so, and the sign-in form stands without it. The unsubscribes and the cleared timer end it.
 */
export const useAuthSessionEffect = (): void => {
    const dispatch = useAppDispatch()
    useEffect(() => {
        let viewerId: string | undefined
        const late = setTimeout(() => dispatch(sessionLate()), LATE_AFTER_MS)
        const stopSession = authClient.onChange((session) => {
            clearTimeout(late)
            if (viewerId !== session?.userId) useTaskEditor.getState().close()
            viewerId = session?.userId
            dispatch(sessionChanged(session))
        })
        const stopReach = authClient.onUnreachable((unreachable) => dispatch(reachChanged(unreachable)))
        return () => {
            clearTimeout(late)
            stopSession()
            stopReach()
        }
    }, [dispatch])
}
