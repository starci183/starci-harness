import type { OnModuleInit } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import { callFunction, functionName } from "./database.ts"
import type { JobsQueryRunner } from "./database.ts"
import { JOBS_ERROR_CODES, JobsError } from "./errors.ts"
import type { JobsHost } from "./host.ts"
import { JOBS_LOG_EVENTS } from "./jobs/jobs.log-events.ts"

/** The schema version this package needs: the number of its newest file in `migrations/`. */
export const JOBS_SCHEMA_VERSION = 5

/** The migrations of the package, by the version each brings the database to. */
export const JOBS_MIGRATIONS: readonly string[] = ["0001_jobs.sql", "0002_retry.sql", "0003_not_now.sql", "0004_nobody.sql", "0005_receipt.sql"]

/**
 * Every function the package calls, or that one of them calls, as the migrations declare it; `@@schema@@` stands for the schema, as there. The check asks the database for each, so a migration that was copied only in part, or a function with other
 * parameters under the same name, is found at start and not by the first job.
 */
export const JOBS_FUNCTIONS: readonly string[] = [
    "job_workspace_inert(uuid)",
    "job_belongs(varchar, varchar, jsonb)",
    "job_stands(@@schema@@.queue, @@schema@@.jobs)",
    "job_next_try(@@schema@@.queue, @@schema@@.jobs)",
    "job_live_of(@@schema@@.queue, @@schema@@.jobs)",
    "job_live_for(varchar, varchar[], integer)",
    "queue_write(varchar, varchar, jsonb, timestamptz, varchar, varchar, timestamptz, varchar, uuid, varchar, varchar)",
    "queue_serial_taken(uuid, varchar, varchar, bigint)",
    "queue_waiting(integer, timestamptz, integer)",
    "queue_mark_sent(uuid[], timestamptz)",
    "queue_follow(integer, timestamptz, timestamptz)",
    "queue_end(uuid, integer, timestamptz)",
    "queue_close_sent(timestamptz)",
    "job_state(varchar)",
    "job_state_by_id(uuid)",
    "jobs_state_for(varchar, varchar, text, boolean)",
    "job_claim(varchar, varchar, varchar, varchar, timestamptz, jsonb, timestamptz, uuid, integer, varchar, boolean, varchar, varchar)",
    "job_heartbeat(uuid, bigint, timestamptz)",
    "job_advance(uuid, bigint, varchar, timestamptz)",
    "job_complete(uuid, bigint, timestamptz)",
    "job_fail(uuid, bigint, text, timestamptz, timestamptz)",
    "job_let_go(uuid, bigint, timestamptz, integer)",
    "job_fence(uuid, bigint)",
    "job_progress(uuid, bigint, jsonb, timestamptz)",
    "job_park(uuid, bigint, varchar, text, varchar, timestamptz, integer)",
    "job_alerted(uuid, integer, timestamptz)",
    "job_resume(uuid, varchar, boolean, timestamptz, integer, integer)",
    "job_awaiting_fix()",
    "job_unalerted_ticks(timestamptz)",
    "job_long_alert_due(uuid, bigint)",
    "job_long_alerted(uuid, timestamptz)",
    "job_effect_begin(varchar, varchar, varchar, timestamptz)",
    "job_effect_settle(varchar, jsonb, text, timestamptz)",
    "job_effect_release(varchar)",
    "job_prune_by_kind(timestamptz, integer, jsonb)",
    "job_act_lost(uuid)",
    "job_take(varchar, varchar, varchar, varchar, timestamptz, jsonb, timestamptz, uuid, integer, varchar, boolean, varchar, varchar, integer, integer)",
    "job_retry(uuid, varchar, varchar, varchar, boolean, varchar, varchar, timestamptz)",
    "job_effect_open(varchar, varchar, varchar, bigint, timestamptz)",
    "job_effect_keep(varchar, integer, jsonb, text, timestamptz)",
    "job_effect_keep(varchar, integer, jsonb, text, timestamptz, bigint)",
    "job_effect_undo(varchar, integer)",
    "job_effect_undo(varchar, integer, bigint)",
    "job_put_back(uuid, bigint, text, timestamptz, timestamptz)",
    "job_is_put_back(@@schema@@.queue, @@schema@@.jobs)",
]

interface VersionRow {
    /** The version the database was brought to. */
    readonly version: number
    /** The oldest version a package may need and still run on this database. */
    readonly runs_from: number
}

const migrationsAfter = (version: number): string => JOBS_MIGRATIONS.slice(version).map((file) => `node_modules/@starci/jobs/migrations/${file}`).join(", ")

const refusal = (code: "JOBS_CONFIG_SCHEMA_OUTDATED" | "JOBS_CONFIG_SCHEMA_TOO_NEW", schema: string, found: number, sentence: string): JobsError =>
    new JobsError({
        code,
        params: { schema, found, needed: JOBS_SCHEMA_VERSION, migration: migrationsAfter(found) },
        cause: new Error(sentence),
    })

/** The functions this connection can call. One that exists but is not granted to its role would fail at the first job, so it counts as missing. */
const callable = async (manager: JobsQueryRunner, signatures: readonly string[]): Promise<ReadonlySet<string>> => {
    const rows = await manager.query<{ readonly signature: string }[]>(
        "select s.signature from unnest($1::text[]) as s(signature) where has_function_privilege(to_regprocedure(s.signature), 'execute')",
        [signatures],
    )
    return new Set(rows.map((row) => row.signature))
}

/** The signature as `to_regprocedure` reads it. */
const signatureIn = (schema: string, signature: string): string => {
    const [name = ""] = signature.split("(", 1)
    return `${functionName(schema, name)}${signature.slice(name.length).replaceAll("@@schema@@", `"${schema}"`)}`
}

/** The version the database says it is at; 0 when it has none of the migrations. */
const versionIn = async (manager: JobsQueryRunner, schema: string): Promise<VersionRow> => {
    const none: VersionRow = { version: 0, runs_from: 0 }
    const signature = signatureIn(schema, "jobs_schema_version()")
    if (!(await callable(manager, [signature])).has(signature)) return none
    const [row] = await callFunction<VersionRow>(manager, schema, "jobs_schema_version", [])
    return row ?? none
}

/**
 * Refuses a database this version of the package cannot run on: one that lacks a migration (`JOBS_CONFIG_SCHEMA_OUTDATED`, with the files to add in `params.migration` and in the
 * sentence of its cause), one that has the version but not every function, and one so new that its migration shut this version out (`JOBS_CONFIG_SCHEMA_TOO_NEW`).
 */
export const assertJobsSchema = async (manager: JobsQueryRunner, schema: string): Promise<void> => {
    const { version, runs_from: runsFrom } = await versionIn(manager, schema)
    const needed = String(JOBS_SCHEMA_VERSION)
    if (version < JOBS_SCHEMA_VERSION) {
        throw refusal(JOBS_ERROR_CODES.SchemaOutdated, schema, version,
            `@starci/jobs needs version ${needed} of its tables and functions in the schema "${schema}", and the database has ${version === 0 ? "none this role can call" : `version ${String(version)}`}. ` +
            `Copy into the migrations of this database, in this order: ${migrationsAfter(version)}. Replace @@schema@@ by ${schema} and @@appRole@@ by the role the app connects as, migrate, and start again.`)
    }
    if (JOBS_SCHEMA_VERSION < runsFrom) {
        throw refusal(JOBS_ERROR_CODES.SchemaTooNew, schema, version,
            `The schema "${schema}" is at version ${String(version)} of @starci/jobs, which only a package that needs version ${String(runsFrom)} or later runs on; this one needs ${needed}. Raise @starci/jobs.`)
    }
    const signatures = JOBS_FUNCTIONS.map((signature) => signatureIn(schema, signature))
    const present = await callable(manager, signatures)
    const missing = signatures.filter((signature) => !present.has(signature))
    if (missing.length > 0) {
        throw refusal(JOBS_ERROR_CODES.SchemaOutdated, schema, version,
            `The schema "${schema}" says it is at version ${String(version)} of @starci/jobs but its role cannot call ${missing.join(", ")}: the migration was copied in part or changed, or @@appRole@@ in it is another role than the one the app connects as. ` +
            `Compare it with node_modules/@starci/jobs/migrations and add what is missing.`)
    }
}

/** One database the package works on. */
export interface JobsStore {
    /** The entity manager of its connection. */
    readonly manager: EntityManager
    /** The schema that holds the tables and functions of the package. */
    readonly schema: string
}

/** Checks each store before the app starts anything: Nest runs `onModuleInit` before every `onApplicationBootstrap`, in which the relay and the workers start. */
export class JobsSchemaCheck implements OnModuleInit {
    readonly #stores: readonly JobsStore[]
    readonly #host: Pick<JobsHost, "logger">

    constructor(stores: readonly JobsStore[], host: Pick<JobsHost, "logger">) {
        this.#stores = stores
        this.#host = host
    }

    /** Refuses the start when one store lacks what the package needs. */
    async onModuleInit(): Promise<void> {
        for (const store of this.#stores) {
            try {
                await assertJobsSchema(store.manager, store.schema)
            } catch (cause) {
                this.#host.logger.error(JOBS_LOG_EVENTS.SchemaRefused, cause instanceof JobsError ? cause.cause : cause, { schema: store.schema })
                throw cause
            }
        }
    }
}
