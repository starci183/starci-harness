import { Field, ID, ObjectType } from "@nestjs/graphql"

@ObjectType("Task")
/** Public fields of an owned task, shared by reads and writes. */
export class TaskType {
    /** Identifier retained across edits. */
    @Field(() => ID)
    id!: string

    /** Title as saved after normalization. */
    @Field(() => String)
    title!: string

    /** True after the owner marks this task complete. */
    @Field(() => Boolean)
    done!: boolean
}
