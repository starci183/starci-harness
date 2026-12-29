import { Field, ObjectType } from "@nestjs/graphql"

@ObjectType("PageInfo")
/** Describes how to continue reading without counting or skipping rows. */
export class PageInfoType {
    /** Opaque position of the last task, absent for an empty page. */
    @Field(() => String, { nullable: true })
    endCursor!: string | null

    /** Whether more tasks exist after this page. */
    @Field(() => Boolean)
    hasNextPage!: boolean
}
