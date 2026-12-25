import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import type { EntityManager } from "typeorm"
import { RecordingHost } from "../proof/queue-doubles.ts"
import { functionName } from "./database.ts"
import { JOBS_ERROR_CODES, JobsError } from "./errors.ts"
import { JOBS_LOG_EVENTS } from "./jobs/jobs.log-events.ts"
import { assertJobsSchema, JOBS_FUNCTIONS, JOBS_MIGRATIONS, JOBS_SCHEMA_VERSION, JobsSchemaCheck } from "./schema-version.ts"

const MIGRATIONS = join(import.meta.dirname, "..", "migrations")

/** A database at a version, which lacks the functions `without` names. */
const databaseAt = (version: { readonly version: number; readonly runs_from: number } | undefined, without: readonly string[] = [], at?: Date): EntityManager => {
    const query = (sql: string, [signatures]: readonly unknown[] = []): Promise<unknown[]> => {
        if (sql.includes("clock_timestamp")) return Promise.resolve(at === undefined ? [] : [{ at }])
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
    for (const signature of JOBS_FUNCTIONS) assert.ok(sql.includes(`function @@schema@@.${signature.split("(", 1)[0] ?? ""}(`), signature)
})

test("a database at the version the package needs, or ahead of it, is accepted", async () => {
    await assertJobsSchema(databaseAt({ version: JOBS_SCHEMA_VERSION, runs_from: 1 }), "app_jobs")
    await assertJobsSchema(databaseAt({ version: JOBS_SCHEMA_VERSION + 3, runs_from: 1 }), "app_jobs")
})

test("a database without the migration is refused with the file to add, the schema and what to replace in it", async () => {
    const error = await refusalOf(databaseAt(undefined))
    assert.equal(error.code, JOBS_ERROR_CODES.SchemaOutdated)
    assert.match(sentenceOf(error), /"app_jobs", and the database has none this role can call\. .*0001_jobs\.sql\. Replace @@schema@@ by app_jobs and @@appRole@@/u)
    assert.match(sentenceOf(await refusalOf(databaseAt({ version: 0, runs_from: 0 }))), /none/u)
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
    await new JobsSchemaCheck([{ manager: databaseAt({ version: 1, runs_from: 1 }), schema: "app_jobs" }], host).onModuleInit()
})

test("a name that is no plain identifier never reaches a statement", () => {
    assert.throws(() => functionName('a"; drop', "job_claim"), (cause: unknown) => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.SchemaNameInvalid)
})

test("a clock far from that of the database is told of and stops nothing", async () => {
    const host = new RecordingHost()
    const version = { version: JOBS_SCHEMA_VERSION, runs_from: 1 }
    for (const ahead of [0, 20_000, -3_600_000]) await new JobsSchemaCheck([{ manager: databaseAt(version, [], new Date(host.at.getTime() - ahead)), schema: "app_jobs" }], host).onModuleInit()
    assert.deepEqual(host.lines, [{ level: "error", event: JOBS_LOG_EVENTS.ClockSkewed, fields: { schema: "app_jobs", skewMs: -3_600_000 } }])
})
