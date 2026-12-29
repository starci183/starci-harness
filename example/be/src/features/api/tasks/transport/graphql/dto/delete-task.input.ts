import { Field, ID, InputType } from "@nestjs/graphql"
import { IsUUID, MaxLength } from "class-validator"

@InputType()
/** Selects one task within the signed-in account. */
export class DeleteTaskInput {
    /** Identifier of the task to remove. */
    @Field(() => ID)
    @IsUUID()
    @MaxLength(36)
    id!: string
}
