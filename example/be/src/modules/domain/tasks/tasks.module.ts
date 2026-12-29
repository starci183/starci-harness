import { Module, type DynamicModule } from "@nestjs/common"
import { ConfigurableModuleClass, OPTIONS_TYPE } from "./tasks.module-definition"
import { TasksService } from "./tasks.service"

@Module({})
/** Gives the application's handlers one service for all task operations. */
export class TasksModule extends ConfigurableModuleClass {
    /** Registers the service once at the application root. */
    static register(options: typeof OPTIONS_TYPE): DynamicModule {
        const base = super.register(options)
        return { ...base, providers: [...(base.providers ?? []), TasksService], exports: [TasksService] }
    }
}
