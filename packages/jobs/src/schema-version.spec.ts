import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import type { EntityManager } from "typeorm"
import { RecordingHost } from "../test/queue-doubles.ts"
import { functionName } from "./database.ts"
import { JOBS_ERROR_CODES, JobsError } from "./errors.ts"
import { assertJobsSchema, JOBS_FUNCTIONS, JOBS_MIGRATIONS, JOBS_SCHEMA_VERSION, JobsSchemaCheck } from "./schema-version.ts"

const MIGRATIONS = join(import.meta.dirname, "..", "migrations")

/** A database at a version, which lacks the functions `without` names. */
const databaseAt = (version: { readonly version: number; readonly runs_from: number } | undefined, without: readonly string[] = []): EntityManager => {
    const query = (sql: string, [signatures]: readonly unknown[] = []): Promise<unknown[]> => {
        if (sql.includes("jobs_schema_version")) return Promise.resolve(version === undefined ? [] : [version])
        const asked = signatures as string[]
        return Promise.resolve(asked.filter((signature) => version !== undefined && !without.some((name) => signature.includes(`"${name}"`))).map((signature) => ({ signature })))
    }
    return { query } as unknown as EntityManager
}

const refusalOf = async (manager: EntityManager): Promise<JobsError> => {
    const cause: unknown = await assertJobsSchema(manager, "app_jobs").then(() => undefined, (error: unknown) => error)
    assert.ok(cause instanceof JobsError)
    return cause
}
const sentenceOf = (error: JobsError): string => (error.cause instanceof Error ? error.cause.message : "")

test("the version is the number of the newest migration, and every function the package calls is made by one", () => {
    const files = readdirSync(MIGRATIONS).sort()
    assert.deepEqual(JOBS_MIGRATIONS, files)
    assert.equal(Number(files.at(-1)?.slice(0, 4)), JOBS_SCHEMA_VERSION)
    const sql = files.map((file) => readFileSync(join(MIGRATIONS, file), "utf8")).join("\n")
    // the parameters too: a function asked for as it was before refuses every start
    const granted = [...sql.matchAll(/^grant execute on function @@schema@@\.(\w+\([^)]*\)) to @@appRole@@;$/gmu)].map(([, signature]) => signature)
    // one that a later migration makes again is granted again
    assert.deepEqual([...JOBS_FUNCTIONS, "jobs_schema_version()"].sort(), [...new Set(granted)].sort())
})

test("a database at the version the package needs, or ahead of it, is accepted", async () => {
    await assertJobsSchema(databaseAt({ version: JOBS_SCHEMA_VERSION, runs_from: 1 }), "app_jobs")
    await assertJobsSchema(databaseAt({ version: JOBS_SCHEMA_VERSION + 3, runs_from: 1 }), "app_jobs")
})

test("a database without the migration is refused with the file to add, the schema and what to replace in it", async () => {
    const error = await refusalOf(databaseAt(undefined))
    assert.equal(error.code, JOBS_ERROR_CODES.SchemaOutdated)
    assert.match(sentenceOf(error), /"app_jobs", and the database has none this role can call\. .*0001_jobs\.sql, \S*0002_retry\.sql, \S*0003_not_now\.sql, \S*0004_nobody\.sql, \S*0005_receipt\.sql\. Replace @@schema@@ by app_jobs and @@appRole@@/u)
    assert.match(sentenceOf(await refusalOf(databaseAt({ version: 0, runs_from: 0 }))), /none/u)
    const before = await refusalOf(databaseAt({ version: 4, runs_from: 1 }))
    assert.equal(before.params.migration, "node_modules/@starci/jobs/migrations/0005_receipt.sql", "only what is missing")
})

test("a database that says it has the version but lacks a function is refused with the name of the function", async () => {
    const error = await refusalOf(databaseAt({ version: JOBS_SCHEMA_VERSION, runs_from: 1 }, ["job_alerted"]))
    assert.equal(error.code, JOBS_ERROR_CODES.SchemaOutdated)
    assert.match(sentenceOf(error), /cannot call "app_jobs"\."job_alerted"\(uuid, integer, timestamptz\)/u)
})

test("a database that shut this version of the package out is refused with the version it wants", async () => {
    const error = await refusalOf(databaseAt({ version: 9, runs_from: 8 }))
    assert.equal(error.code, JOBS_ERROR_CODES.SchemaTooNew)
    assert.match(sentenceOf(error), /Raise @starci\/jobs/u)
})

test("the check names the store it refuses, and passes on what it cannot judge", async () => {
    const host = new RecordingHost()
    await assert.rejects(new JobsSchemaCheck([{ manager: databaseAt(undefined), schema: "app_jobs" }], host).onModuleInit(), JobsError)
    assert.deepEqual(host.lines.map(({ fields }) => fields), [{ schema: "app_jobs" }])
    const away = { query: () => Promise.reject(new Error("away")) } as unknown as EntityManager
    await assert.rejects(new JobsSchemaCheck([{ manager: away, schema: "app_jobs" }], host).onModuleInit(), /away/u)
    await new JobsSchemaCheck([{ manager: databaseAt({ version: JOBS_SCHEMA_VERSION, runs_from: 1 }), schema: "app_jobs" }], host).onModuleInit()
})

test("a name that is no plain identifier never reaches a statement", () => {
    assert.throws(() => functionName('a"; drop', "job_claim"), (cause: unknown) => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.SchemaNameInvalid)
})
