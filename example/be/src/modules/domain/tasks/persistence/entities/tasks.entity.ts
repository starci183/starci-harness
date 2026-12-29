import { UuidAbstractEntity } from "@modules/platform/database"
import { Column, Entity } from "typeorm"

@Entity({ schema: "public", name: "tasks" })
/** One private task in public.tasks, including the id and timestamps set by PostgreSQL. */
export class TaskEntity extends UuidAbstractEntity {
    /** The authenticated user who created the task and may change it. */
    @Column({ name: "owner_user_id", type: "uuid", update: false })
    ownerUserId!: string

    /** The owner's trimmed description, limited to 120 characters. */
    @Column({ name: "title", type: "text" })
    title!: string

    /** Whether the owner has marked the task complete. */
    @Column({ name: "done", type: "boolean", default: false })
    done!: boolean
}
