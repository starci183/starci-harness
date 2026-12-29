import { Field, ObjectType } from "@nestjs/graphql"
import { PageInfoType } from "./page-info.type"
import { TaskType } from "./task.type"

@ObjectType("TaskConnection")
/** Supplies the signed-in user's tasks and their continuation cursor. */
export class TaskConnectionType {
    /** Visible tasks in newest-first order. */
    @Field(() => [TaskType])
    nodes!: ReadonlyArray<TaskType>

    /** Continuation state for this list only. */
    @Field(() => PageInfoType)
    pageInfo!: PageInfoType
}
