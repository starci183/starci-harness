import type { EntityManager } from "typeorm"
import { JobsError, JOBS_ERROR_CODES } from "./errors.ts"

/** The part of an entity manager a call of a database function needs. */
export type JobsQueryRunner = Pick<EntityManager, "query">

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/u

/** The quoted name of a function of the package in the schema of the app. */
export const functionName = (schema: string, name: string): string => {
    if (!IDENTIFIER.test(schema) || !IDENTIFIER.test(name)) throw new JobsError({ code: JOBS_ERROR_CODES.SchemaNameInvalid, params: { schema, name } })
    return `"${schema}"."${name}"`
}

/**
 * Calls one database function of the package: the arguments travel as parameters, never as text of the statement. `Row` is what the migration of the package declares the
 * function to return; `assertJobsSchema` has checked at start that the database has that migration.
 */
export const callFunction = async <Row extends object>(manager: JobsQueryRunner, schema: string, name: string, args: readonly unknown[]): Promise<readonly Row[]> => {
    const parameters = args.map((_, index) => `$${String(index + 1)}`).join(", ")
    return manager.query<Row[]>(`select * from ${functionName(schema, name)}(${parameters})`, [...args])
}
