import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { JOBS_ERROR_CODES, JobsError } from "../src/errors.ts"
import { assertJobsSchema, JobsSchemaCheck } from "../src/schema-version.ts"
import { migrationsFor, startWorld } from "./world.ts"
import type { ProofWorld } from "./world.ts"

const refusalOf = async (attempt: Promise<void>): Promise<JobsError> => {
    const cause: unknown = await attempt.then(() => undefined, (error: unknown) => error)
    assert.ok(cause instanceof JobsError, "the start was not refused")
    return cause
}

const sentenceOf = (error: JobsError): string => (error.cause instanceof Error ? error.cause.message : "")

void describe("the schema version on a real Postgres", () => {
    let world: ProofWorld
    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })

    void it("accepts a database with the migrations, as the role of the app", async () => {
        const { manager, schema } = await world.store()
        await assertJobsSchema(manager, schema)
    })

    void it("refuses to start on a database without them, and names the file to add", async () => {
        const store = await world.store({ migrated: false })
        const logged: unknown[] = []
        const check = new JobsSchemaCheck([store], { logger: { info: () => undefined, warn: () => undefined, error: (event, cause) => logged.push([event, cause]) } })
        const error = await refusalOf(check.onModuleInit())
        assert.equal(error.code, JOBS_ERROR_CODES.SchemaOutdated)
        assert.deepEqual(error.params, { schema: "app_jobs", found: 0, needed: 1, migration: "node_modules/@starci/jobs/migrations/0001_jobs.sql" })
        assert.match(sentenceOf(error), /the database has none this role can call\. Copy into the migrations of this database, in this order: node_modules\/@starci\/jobs\/migrations\/0001_jobs\.sql/u)
        assert.deepEqual(logged, [["jobs.schema.refused", error.cause]])
    })

    void it("refuses a database whose copy of the migration lacks a function", async () => {
        const store = await world.store()
        await store.admin("drop function app_jobs.job_heartbeat(uuid, bigint, timestamptz)")
        const error = await refusalOf(assertJobsSchema(store.manager, store.schema))
        assert.equal(error.code, JOBS_ERROR_CODES.SchemaOutdated)
        assert.match(sentenceOf(error), /its role cannot call "app_jobs"\."job_heartbeat"\(uuid, bigint, timestamptz\): the migration was copied in part/u)
    })

    void it("runs on a newer database whose migration keeps older versions, and refuses one that shut them out", async () => {
        const store = await world.store()
        await store.admin("create or replace function app_jobs.jobs_schema_version() returns table (version integer, runs_from integer) language sql immutable as 'select 2, 1'")
        await assertJobsSchema(store.manager, store.schema)
        await store.admin("create or replace function app_jobs.jobs_schema_version() returns table (version integer, runs_from integer) language sql immutable as 'select 2, 2'")
        const error = await refusalOf(assertJobsSchema(store.manager, store.schema))
        assert.equal(error.code, JOBS_ERROR_CODES.SchemaTooNew)
        assert.match(sentenceOf(error), /Raise @starci\/jobs/u)
    })

    void it("keeps a hook the app wrote when the functions are written again", async () => {
        const store = await world.store()
        await store.admin("create or replace function app_jobs.job_workspace_inert(p_workspace_id uuid) returns boolean language sql stable as 'select true'")
        const functions = (await migrationsFor("app_jobs", "jobs_app")).split("-- == part 2: functions ==")[1] ?? ""
        await store.admin(functions)
        assert.deepEqual(await store.admin("select app_jobs.job_workspace_inert(gen_random_uuid()) as inert"), [{ inert: true }])
    })
})
