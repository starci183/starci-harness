import "reflect-metadata"
import { CommandFactory } from "nest-commander"
import { SystemClockService } from "@modules/platform/clock"
import { EnvSource } from "@modules/platform/config"
import { SystemIds } from "@modules/platform/ids"
import {
    createCommandFailureHandler,
    createJsonLogger,
    createNestLogger,
    drainOutputAtExit,
    LoggingLogEvent,
} from "@modules/platform/logging"
import { AppModule } from "./app.module"
import { readCliEnv } from "./cli.env"
import { createCliAppOptions } from "./cli.options"

/** The command line of the back end: reads the environment once and runs the command its arguments name (`cli migrate run`). */
const bootstrap = async (): Promise<void> => {
    const logger = createJsonLogger(new SystemClockService(), new SystemIds(), { info: "stderr" })
    drainOutputAtExit(logger)
    const env = readCliEnv(EnvSource.fromProcess())
    await CommandFactory.run(AppModule.register(createCliAppOptions(env.database, env.monitor)), {
        logger: createNestLogger(logger),
        errorHandler: (error: Error) => {
            logger.error(LoggingLogEvent.StartupFailed, error, { service: "cli" })
            process.exit(1)
        },
        serviceErrorHandler: createCommandFailureHandler(logger),
    })
}

bootstrap().catch((error: unknown) => {
    createJsonLogger(new SystemClockService(), new SystemIds(), { info: "stderr" }).error(
        LoggingLogEvent.StartupFailed,
        error,
        { service: "cli" },
    )
    process.exit(1)
})
