import { Inject } from "@nestjs/common"
import type { TypedParameterDecorator } from "../jobs/jobs.tokens.ts"
import type { JobFollow } from "./live.follow.ts"

/** Injection token of `JobFrames`, inside the module. */
export const JOB_FRAMES: unique symbol = Symbol.for("@starci/jobs/frames")

/** Injection token of `JobFollow`. */
export const JOB_FOLLOW: unique symbol = Symbol.for("@starci/jobs/follow")

/** Injects `JobFollow`. */
export const InjectJobFollow = (): TypedParameterDecorator<JobFollow> => Inject(JOB_FOLLOW)
