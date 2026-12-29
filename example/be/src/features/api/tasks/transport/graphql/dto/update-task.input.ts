import { Field, InputType } from "@nestjs/graphql"
import { IsBoolean } from "class-validator"
import { CreateTaskInput } from "./create-task.input"

@InputType()
/** Reuses the same id and title validation when replacing the editable fields. */
export class UpdateTaskInput extends CreateTaskInput {
    /** Desired completion state, including false when reopening a task. */
    @Field(() => Boolean)
    @IsBoolean()
    done!: boolean
}
