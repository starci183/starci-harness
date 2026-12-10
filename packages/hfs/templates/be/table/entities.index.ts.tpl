import { {{Singular}}Entity } from "./{{name}}.entity"

/** The entities of the {{name}} capability, named in {{entitiesList}} of platform/database/entities.ts. */
export const {{nameCamel}}Entities: ReadonlyArray<typeof {{Singular}}Entity> = [{{Singular}}Entity]
