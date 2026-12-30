import { UuidAbstractEntity } from "@modules/platform/database"
import { Column, Entity } from "typeorm"

@Entity({ schema: "{{schema}}", name: "{{table}}" })
/** One row of {{schema}}.{{table}}, mapped from its creating migration in db/migrations; edit it beside every migration that changes the table. Its id, created_at and updated_at come from UuidAbstractEntity. */
export class {{Singular}}Entity extends UuidAbstractEntity {
    /** The owning user (auth.users.id), the foreign key `owner_user_id` (`<role>_<referenced table singular>_id`, `db-primary-key-shape`). */
    @Column({ name: "owner_user_id", type: "uuid" })
    ownerId!: string
}
