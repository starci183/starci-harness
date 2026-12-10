/** Fixture stand-in for the one injector of a named database. */
import { getEntityManagerToken } from "@nestjs/typeorm"
import type { EntityManager } from "typeorm"
import { injector, type TypedParameterDecorator } from "@modules/platform/composition/injector"

/** Injects the shared EntityManager of the named database. Parameter type: EntityManager. */
export const InjectEntityManagerOf = (name: string): TypedParameterDecorator<EntityManager> => injector(getEntityManagerToken(name))
