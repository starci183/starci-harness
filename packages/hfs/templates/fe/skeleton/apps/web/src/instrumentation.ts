import { reportRequestError, startNextMonitor } from "@starci/monitor/next"
import { monitorConfig } from "@/modules/config"

/** Starts the monitor of the server, once for each process. */
export const register = (): void => startNextMonitor(monitorConfig())

/** Sends what a page, a route or an action failed with on the server. */
export const onRequestError: typeof reportRequestError = (cause, request, route) =>
    reportRequestError(cause, request, route)
