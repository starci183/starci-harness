import { setTimeout as sleep } from "node:timers/promises"
import { DataSource } from "typeorm"
import { actOf, outsideCall } from "../src/index.ts"
import { definitionOf } from "./jobs-declarations.ts"
import { JobsApp } from "./jobs-app.ts"

/** A worker in a process of its own, which its proof kills in the middle of a job: it acts (one row in `acts`), and never comes to write the result. */
const [settings = "{}"] = process.argv.slice(2)
const { url, schema, host, port, prefix, settle } = JSON.parse(settings) as {
    readonly url: string
    readonly schema: string
    readonly host: string
    readonly port: number
    readonly prefix: string
    readonly settle: "repeatable" | "person"
}

const source = new DataSource({ type: "postgres", url, entities: [] })
await source.initialize()
const definition = definitionOf("mail", { effects: [{ name: "send", settle }] })
const app = new JobsApp({ manager: source.manager, schema, redis: { host, port }, prefix, worker: { leaseMs: 3000 } })
await app
    .runs(definition, async (job) => {
        const act = actOf(app.claims, app.effects, job, "send", definition, "send")
        await act("1", () => outsideCall(async () => {
            await source.query(`insert into ${schema}.acts (job_id, worker) values ($1, 'killed')`, [job.jobId])
            await sleep(600_000)
        }))
    })
    .start()
