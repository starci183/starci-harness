import { Field, ID, InputType } from "@nestjs/graphql"
import { Transform } from "class-transformer"
import { IsNotEmpty, IsString, IsUUID, MaxLength } from "class-validator"
import { TASK_TITLE_MAX_LENGTH } from "@modules/domain/tasks"
import { trimString } from "@modules/platform/graphql"

@InputType()
/** Carries the same id on a retry so it cannot create a second task. */
export class CreateTaskInput {
    /** UUID chosen once for this task by the client. */
    @Field(() => ID)
    @IsUUID()
    @MaxLength(36)
    id!: string

    /** Validate the text that will be saved, excluding whitespace at the edges. */
    @Field(() => String)
    @Transform(trimString, { toClassOnly: true })
    @IsString()
    @IsNotEmpty()
    @MaxLength(TASK_TITLE_MAX_LENGTH)
    title!: string
}
