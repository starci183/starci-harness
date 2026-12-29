import { Field, InputType, Int } from "@nestjs/graphql"
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator"
import { MAX_CURSOR_LENGTH, MAX_PAGE_SIZE } from "@modules/platform/pagination"

@InputType("PageArgs")
/** Limits each read and resumes from the previous page when a cursor is present. */
export class PageArgsInput {
    /** Number of visible tasks to request. */
    @Field(() => Int)
    @IsInt()
    @Min(1)
    @Max(MAX_PAGE_SIZE)
    first!: number

    /** Omit this value to start with the most recent tasks. */
    @Field(() => String, { nullable: true })
    @IsOptional()
    @IsString()
    @MaxLength(MAX_CURSOR_LENGTH)
    after?: string | null
}
