import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { JOBS_ERROR_CODES, JobsError } from "../src/errors.ts"
import { assertJobsSchema, JobsSchemaCheck } from "../src/schema-version.ts"
import { migrationFor, startWorld } from "./world.ts"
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
        assert.deepEqual(error.params, { schema: "app_jobs", found: 0, needed: 5, migration: "node_modules/@starci/jobs/migrations/0001_jobs.sql, node_modules/@starci/jobs/migrations/0002_retry.sql, node_modules/@starci/jobs/migrations/0003_not_now.sql, node_modules/@starci/jobs/migrations/0004_nobody.sql, node_modules/@starci/jobs/migrations/0005_receipt.sql" })
        assert.match(sentenceOf(error), /the database has none this role can call\. Copy into the migrations of this database, in this order: node_modules\/@starci\/jobs\/migrations\/0001_jobs\.sql, node_modules\/@starci\/jobs\/migrations\/0002_retry\.sql/u)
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
        await store.admin("create or replace function app_jobs.jobs_schema_version() returns table (version integer, runs_from integer) language sql immutable as 'select 6, 1'")
        await assertJobsSchema(store.manager, store.schema)
        await store.admin("create or replace function app_jobs.jobs_schema_version() returns table (version integer, runs_from integer) language sql immutable as 'select 6, 6'")
        const error = await refusalOf(assertJobsSchema(store.manager, store.schema))
        assert.equal(error.code, JOBS_ERROR_CODES.SchemaTooNew)
        assert.match(sentenceOf(error), /Raise @starci\/jobs/u)
    })

    void it("refuses a database of the version before and names the files to add; with them the jobs of before go on, and the version before runs on it too", async () => {
        const store = await world.store({ migrated: false })
        const [first = "", second = "", third = "", fourth = "", fifth = ""] = await Promise.all(["0001_jobs.sql", "0002_retry.sql", "0003_not_now.sql", "0004_nobody.sql", "0005_receipt.sql"].map((file) => migrationFor(file, "app_jobs", "jobs_app")))
        await store.admin(first)
        const error = await refusalOf(assertJobsSchema(store.manager, store.schema))
        assert.deepEqual(error.params, { schema: "app_jobs", found: 1, needed: 5, migration: "node_modules/@starci/jobs/migrations/0002_retry.sql, node_modules/@starci/jobs/migrations/0003_not_now.sql, node_modules/@starci/jobs/migrations/0004_nobody.sql, node_modules/@starci/jobs/migrations/0005_receipt.sql" })
        const claim = (key: string): Promise<{ readonly outcome: string; readonly id: string; readonly fencing_token: string }[]> =>
            store.manager.query("select * from app_jobs.job_claim('mail', 'mail', $1, 'w', now() + interval '1 minute', '{}', now(), null, null, 'r', false)", [key])
        const [row] = await store.admin<{ readonly id: string }>("insert into app_jobs.queue (queue, job, payload, created_at, correlation_id, dedupe_key, not_before) values ('mail', 'mail', '{}', now(), 'r', 'mail:1', now()) returning id")
        const [held] = await claim(row?.id ?? "")
        await store.manager.query("select * from app_jobs.job_effect_begin($1, 'send', 'person', now())", [`${held?.id ?? ""}:send:1`])
        await store.manager.query("select * from app_jobs.job_park($1, $2, 'input', 'JOBS_EFFECT_OUTCOME_UNKNOWN', 'b1', now(), 3)", [held?.id, held?.fencing_token])

        await store.admin(second)
        assert.deepEqual((await refusalOf(assertJobsSchema(store.manager, store.schema))).params, { schema: "app_jobs", found: 2, needed: 5, migration: "node_modules/@starci/jobs/migrations/0003_not_now.sql, node_modules/@starci/jobs/migrations/0004_nobody.sql, node_modules/@starci/jobs/migrations/0005_receipt.sql" })
        await store.admin(third)
        assert.deepEqual((await refusalOf(assertJobsSchema(store.manager, store.schema))).params, { schema: "app_jobs", found: 3, needed: 5, migration: "node_modules/@starci/jobs/migrations/0004_nobody.sql, node_modules/@starci/jobs/migrations/0005_receipt.sql" })
        await store.admin(fourth)
        assert.deepEqual((await refusalOf(assertJobsSchema(store.manager, store.schema))).params, { schema: "app_jobs", found: 4, needed: 5, migration: "node_modules/@starci/jobs/migrations/0005_receipt.sql" })
        await store.admin(fifth)
        await assertJobsSchema(store.manager, store.schema)
        const [before] = await store.manager.query<{ readonly state: string; readonly put_back_since: Date | null }[]>("select * from app_jobs.job_state('mail:1')")
        assert.deepEqual([before?.state, before?.put_back_since], ["parked", null], "the role of the app may still ask, and a job of before is not put back")
        const press = (outcome: string | null): Promise<{ readonly answer: string }[]> => store.manager.query("select answer from app_jobs.job_retry(null, 'mail', 'mail', 'mail:1', true, 'anna', $1, now())", [outcome])
        assert.deepEqual([await press(null), await press("notMade")], [[{ answer: "needs-outcome" }], [{ answer: "started" }]])
        const [again] = await claim(row?.id ?? "")
        assert.equal(again?.outcome, "claimed", "a worker of the version before takes it")
        assert.deepEqual(await store.manager.query("select state from app_jobs.job_effect_begin($1, 'send', 'person', now())", [`${held?.id ?? ""}:send:1`]), [{ state: "new" }])
    })

    void it("keeps a hook the app wrote when the functions are written again", async () => {
        const store = await world.store({ migrated: false })
        const first = await migrationFor("0001_jobs.sql", "app_jobs", "jobs_app")
        await store.admin(first)
        await store.admin("create or replace function app_jobs.job_workspace_inert(p_workspace_id uuid) returns boolean language sql stable as 'select true'")
        const functions = first.split("-- == part 2: functions ==")[1] ?? ""
        await store.admin(functions)
        assert.deepEqual(await store.admin("select app_jobs.job_workspace_inert(gen_random_uuid()) as inert"), [{ inert: true }])
    })
})
