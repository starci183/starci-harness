/** Log events of the process lifecycle: the entry points log these. */
export enum LoggingLogEvent {
    /** The HTTP listener is bound and the service answers requests. */
    ServerStarted = "server.started",
    /** The service failed before it could serve; the process exits non-zero. */
    StartupFailed = "server.startup_failed",
    /** A command of the command line failed; the process exits non-zero. */
    CommandFailed = "cli.command_failed",
    /** An ordinary Nest framework lifecycle message. */
    FrameworkLog = "platform.logging.framework.log",
    /** A Nest framework warning. */
    FrameworkWarning = "platform.logging.framework.warning",
    /** A Nest framework error. */
    FrameworkError = "platform.logging.framework.error",
    /** A Nest framework debug message. */
    FrameworkDebug = "platform.logging.framework.debug",
    /** A Nest framework verbose message. */
    FrameworkVerbose = "platform.logging.framework.verbose",
    /** A fatal Nest framework failure. */
    FrameworkFatal = "platform.logging.framework.fatal",
    /** A push to Loki failed; its lines stay on stdout and stderr, and the line counts those the full buffer dropped. */
    LokiUnreachable = "platform.logging.loki.unreachable",
    /** The reader of stdout or stderr fell too far behind: lines were dropped, and this one counts them once it is back. */
    OutputLinesLost = "platform.logging.output.lost",
    /** An uncaught error or rejection: the error, unless it was logged before. */
    ProcessCrashed = "process.crashed",
    /** The process ends because of an uncaught error or rejection. */
    ProcessEnding = "process.ending",
}
