import { Module } from "@nestjs/common"
import { JobProgressController } from "./job-progress.controller"
import { ConfigurableModuleClass } from "./job-progress-sse.module-definition"

@Module({ controllers: [JobProgressController] })
/** The server-sent transport of the job-progress channel: the one door through which every job is followed. */
export class JobProgressSseModule extends ConfigurableModuleClass {}
