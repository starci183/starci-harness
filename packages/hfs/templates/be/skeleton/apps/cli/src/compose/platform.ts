import type { DynamicModule } from "@nestjs/common"
import { MonitorModule } from "@starci/monitor"
import { ClockModule } from "@modules/platform/clock"
import { DatabaseModule } from "@modules/platform/database"
import { CORE_ENTITIES } from "@modules/platform/database/entities"
import { IdsModule } from "@modules/platform/ids"
import { HttpModule } from "@modules/platform/http"
import { currentCorrelationId, LOGGER, LoggingModule } from "@modules/platform/logging"
import type { CliAppOptions } from "../cli.options"

/** The shared clock, logger and least-privilege connection used by the operator commands. */
export const platformModules = (options: CliAppOptions): Array<DynamicModule> => [
    ClockModule.register({ isGlobal: true }),
    IdsModule.register({ isGlobal: true }),
    LoggingModule.register({ isGlobal: true, info: "stderr" }),
    MonitorModule.register({ isGlobal: true, ...options.monitor, correlationId: currentCorrelationId, logger: LOGGER }),
    HttpModule.register({ isGlobal: true }),
    DatabaseModule.register({
        isGlobal: true,
        connections: options.connections.map((connection) => ({ ...connection, entities: CORE_ENTITIES })),
    }),
]
