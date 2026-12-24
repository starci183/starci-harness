import { LoggingLogEvent } from "./logging.log-events"
import type { Logger } from "./logging.port"

/** Receives the failure of a command. */
export type CommandFailureHandler = (error: Error) => void

/**
 * What the command line does with a command that failed: it logs the failure and sets a non-zero exit code. Without it the
 * command runner prints the error and exits 0, so a scheduled job or an operator's script takes the failure for success. The
 * process still ends by itself, after its connections are closed.
 */
export const createCommandFailureHandler =
    (logger: Logger): CommandFailureHandler =>
    (error) => {
        logger.error(LoggingLogEvent.CommandFailed, error, { service: "cli" })
        process.exitCode = 1
    }
