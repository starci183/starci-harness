import { DataSource } from "typeorm"
import { JobsApp } from "./jobs-app.ts"
import { FOLLOWED } from "./live-declarations.ts"
import { RedisHub } from "./redis-hub.ts"

/** A worker in a process of its own. It does one job, and is gone in the instant between the commit of its end and the frame that says so. */
const [settings = "{}"] = process.argv.slice(2)
const { url, schema, host, port, prefix } = JSON.parse(settings) as { readonly url: string; readonly schema: string; readonly host: string; readonly port: number; readonly prefix: string }

const source = new DataSource({ type: "postgres", url, entities: [] })
await source.initialize()
const hub = new RedisHub({ host, port })
hub.before = (frame) => {
    if (frame.state === "done") process.kill(process.pid, "SIGKILL")
    return Promise.resolve()
}
const app = new JobsApp({ manager: source.manager, schema, redis: { host, port }, prefix, hub })
await app.runs(FOLLOWED, () => Promise.resolve()).start()
