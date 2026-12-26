import { SetMetadata } from "@nestjs/common"
import type { DoorDecorator } from "@modules/platform/composition"

/** The metadata key of a door that follows jobs. */
export const FOLLOWS_JOBS_KEY = "domain.job-follow.follows-jobs"

/** Marks a door that follows jobs: `JobFollowGuard` asks, before the stream begins, whether the caller may. */
export const FollowsJobs = (): DoorDecorator => SetMetadata(FOLLOWS_JOBS_KEY, true)
