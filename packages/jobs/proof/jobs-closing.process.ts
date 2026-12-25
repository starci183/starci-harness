import { once } from "node:events"
import { DataSource } from "typeorm"
import { definitionOf } from "./jobs-declarations.ts"
import { JobsApp } from "./jobs-app.ts"

/** An app in a process of its own that has worked a job, or is in the middle of one that never ends, ends at once when it is let go of or a second after it, closes at the end of its input as a command of a cli does, and has to end without being told to. */
const [settings = "{}"] = process.argv.slice(2)
const { url, schema, host, port, prefix, work } = JSON.parse(settings) as {
    readonly url: string
    readonly schema: string
    readonly host: string
    readonly port: number
    readonly prefix: string
    readonly work: "done" | "endless" | "obeying" | "late"
}

const source = new DataSource({ type: "postgres", url, entities: [] })
await source.initialize()
const app = new JobsApp({ manager: source.manager, schema, redis: { host, port }, prefix })
const WORK: Readonly<Record<typeof work, (signal: AbortSignal) => Promise<void>>> = {
    done: () => Promise.resolve(),
    endless: () => new Promise(() => undefined),
    obeying: (signal) => new Promise((resolve) => { signal.addEventListener("abort", () => { resolve() }) }),
    late: (signal) => new Promise((resolve) => { signal.addEventListener("abort", () => { setTimeout(resolve, 1000) }) }),
}
const worked = new Promise<void>((resolve) => { app.runs(definitionOf("mail"), (_job, signal) => { resolve(); return WORK[work](signal) }) })
await app.start()
await app.write("mail", {})
await worked
process.stdin.resume()
process.stdout.write("up\n")
await once(process.stdin, "end")
await app.stop()
await source.destroy()
