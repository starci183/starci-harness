import { Logger } from "@nestjs/common"

/** How long the shutdown hooks may take before the process is ended without them. */
const GRACE_MS = 10_000

/**
 * What `BusModule` does when the NATS transport is lost for good: it logs the reason and ends the process, so that the platform starts it again with new
 * subscriptions. A process that stayed up would look healthy and receive nothing. SIGTERM lets the shutdown hooks run; the exit after it is the bound.
 */
export const endProcess = (error: Error): void => {
    new Logger("BusModule").error(`the message transport is lost, the process ends: ${error.message}`, error.stack)
    process.exitCode = 1
    setTimeout(() => process.exit(1), GRACE_MS).unref()
    process.kill(process.pid, "SIGTERM")
}
