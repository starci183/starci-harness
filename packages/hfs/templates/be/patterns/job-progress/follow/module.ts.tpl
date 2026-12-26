import { Module, type DynamicModule } from "@nestjs/common"
import { JobFollowAccessService } from "./job-follow-access.service"
import { ConfigurableModuleClass, OPTIONS_TYPE } from "./job-follow.module-definition"

@Module({})
/** Who may follow jobs: the access the follow service of the jobs asks (`followAccess` of `JobsModule.register`). The api app registers `JobFollowGuard` as an `APP_GUARD` itself. */
export class JobFollowModule extends ConfigurableModuleClass {
    /** Registers the capability once in the api app. */
    static register(options: typeof OPTIONS_TYPE): DynamicModule {
        const base = super.register(options)
        return { ...base, providers: [...(base.providers ?? []), JobFollowAccessService], exports: [JobFollowAccessService] }
    }
}
