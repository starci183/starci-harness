import { TaskEntity } from "./tasks.entity"

export { TaskEntity }

/** The entities of the tasks capability, named in CORE_ENTITIES of platform/database/entities.ts. */
export const tasksEntities: ReadonlyArray<typeof TaskEntity> = [TaskEntity]
