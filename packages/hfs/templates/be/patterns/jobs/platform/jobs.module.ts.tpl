import { JobsModule as PackageJobsModule, type JobsHostTokens } from "@starci/jobs"
import { Module, type DynamicModule } from "@nestjs/common"
import { CLOCK } from "@modules/platform/clock"
import { CORRELATION_RUNNER, LOGGER } from "@modules/platform/logging"
import { JOB_RETENTION } from "./jobs.config"
import { ConfigurableModuleClass, OPTIONS_TYPE } from "./jobs.module-definition"

/** The app's own providers the package works with; it has its own timer, and measures nothing until the app names its metrics. */
const HOST: JobsHostTokens = { logger: LOGGER, clock: CLOCK, correlation: CORRELATION_RUNNER }

@Module({})
/** Composes `@starci/jobs` with the app's logger, clock and correlation. The jobs themselves are the app's: `modules/queues/` declares them, `features/jobs/` runs them. */
export class JobsModule extends ConfigurableModuleClass {
    /** Registers the capability once per app. */
    static register(options: typeof OPTIONS_TYPE): DynamicModule {
        const { isGlobal, ...settings } = options
        const base = super.register(options)
        const jobs = PackageJobsModule.register({ ...settings, host: HOST, retention: JOB_RETENTION, isGlobal: false })
        return {
            ...base,
            imports: [...(base.imports ?? []), jobs],
            exports: [...(base.exports ?? []), jobs],
            global: isGlobal === true,
        }
    }
}
