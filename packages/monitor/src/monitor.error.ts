import { DomainError } from "@starci/common"
import type { ErrorKind } from "@starci/common"

/** The codes of the package. Each one is a fault of the wiring and shows when the process starts. */
export const MONITOR_ERROR_CODES = {
    /** A setting is malformed or contradicts another. */
    ConfigInvalid: "MONITOR_CONFIG_INVALID",
    /** A metric breaks the law of names and labels. */
    MetricInvalid: "MONITOR_METRIC_INVALID",
} as const

/** One code of `MONITOR_ERROR_CODES`. */
export type MonitorErrorCode = (typeof MONITOR_ERROR_CODES)[keyof typeof MONITOR_ERROR_CODES]

/** How each code travels. */
export const MONITOR_ERROR_KINDS: Readonly<Record<MonitorErrorCode, ErrorKind>> = {
    [MONITOR_ERROR_CODES.ConfigInvalid]: "internal",
    [MONITOR_ERROR_CODES.MetricInvalid]: "internal",
}

/** A coded error of the package. The message says what is wrong, for it is read where the start of a process failed. */
export class MonitorError extends DomainError<MonitorErrorCode> {
    constructor(code: MonitorErrorCode, params: Readonly<Record<string, string>>) {
        super({ code, params })
        this.message = `${code}: ${Object.values(params).join(": ")}`
    }
}
