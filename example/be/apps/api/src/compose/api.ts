import type { DynamicModule, Type } from "@nestjs/common"
import { AuthHttpModule } from "@features/api/auth"
import { GraphqlModule } from "@modules/platform/graphql"
import { TasksGraphqlModule } from "@features/api/tasks"

/** Serves sign-in over HTTP and authenticated tasks on the shared GraphQL endpoint. */
export const apiModules = (): Array<Type<unknown> | DynamicModule> => [
    AuthHttpModule.register({}),
    GraphqlModule.register({ isGlobal: true }),
    TasksGraphqlModule.register({}),
]
