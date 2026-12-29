import type { Server } from "node:http"
import { NestFactory } from "@nestjs/core"
import { SystemClockService } from "@modules/platform/clock"
import { EnvSource } from "@modules/platform/config"
import { applyHttpSecurity } from "@modules/platform/http-security"
import { SystemIds } from "@modules/platform/ids"
import {
    applyCorrelation,
    createJsonLogger,
    createNestLogger,
    drainOutputAtExit,
    LOGGER,
    LoggingLogEvent,
    type Logger,
} from "@modules/platform/logging"
import { AppModule } from "./app.module"
import { readApiEnv } from "./api.env"

/** Reads the environment once, composes the app from the parsed options and serves until a shutdown signal. */
const bootstrap = async (): Promise<void> => {
    const env = EnvSource.fromProcess()
    const options = readApiEnv(env)
    // The framework's boot messages are held until the container's logger (Loki too, when configured) takes them over.
    const app = await NestFactory.create(AppModule.register(options), {
        rawBody: true,
        bufferLogs: true,
        logger: createNestLogger(createJsonLogger(new SystemClockService(), new SystemIds())),
    })
    const logger = app.get<Logger>(LOGGER)
    app.useLogger(createNestLogger(logger))
    // The listener first: the close of the app reaches it only after the workers have drained.
    drainOutputAtExit(logger, () => {
        const server: Server = app.getHttpServer()
        server.close()
        return app.close()
    })
    applyCorrelation(app)
    applyHttpSecurity(app, options.httpSecurity, { trustProxy: 1 })
    app.enableShutdownHooks()
    await app.listen(options.server.port)
    logger.info(LoggingLogEvent.ServerStarted, {
        service: "api",
        port: options.server.port,
    })
}

bootstrap().catch((error: unknown) => {
    createJsonLogger(new SystemClockService(), new SystemIds()).error(LoggingLogEvent.StartupFailed, error, {
        service: "api",
    })
    process.exitCode = 1
})
