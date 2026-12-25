import { randomBytes } from "node:crypto"
import { docker, network, runOnce, start, until } from "./containers.ts"

/** The pins of `contexts/package/stack/pins.yaml`. */
const GLITCHTIP = "glitchtip/glitchtip:6.2.6@sha256:a3d8eb1b36c1e1603d55ab32711ea3dd8115874742a781a57391a62a16e0dff6"
const REDIS = "redis:8.8.3-alpine@sha256:cc9d0aecc235bda23e80287b5ef7c131cae443045b9a332d45932feb71a1e70e"
const POSTGRES = "postgres:17-alpine"

/** One event as the tracker stored it. */
export interface StoredEvent {
    readonly title: string
    readonly release: string | null
    readonly transaction: string | null
    readonly tags: Readonly<Record<string, string>>
    readonly data: Readonly<Record<string, unknown>>
}

/** A real GlitchTip with one project. */
export interface Tracker {
    readonly dsn: string
    readonly origin: string
    /** Every event of the project, the oldest first. */
    events(): Promise<readonly StoredEvent[]>
    /** Everything the database holds, as text: what is not in here did not arrive. */
    dump(): Promise<string>
}

const lastLine = (text: string): string => text.split("\n").at(-1) ?? ""

const PROJECT = `
from apps.organizations_ext.models import Organization
from apps.projects.models import Project, ProjectKey
org = Organization.objects.create(name="proof")
project = Project.objects.create(name="proof", organization=org)
key = ProjectKey.objects.filter(project=project).first() or ProjectKey.objects.create(project=project)
print(f"{key.public_key.hex} {project.id}")
`

const EVENTS = `
import json
from apps.issue_events.models import IssueEvent
rows = IssueEvent.objects.select_related("release").order_by("timestamp")
print(json.dumps([{"title": e.title, "release": e.release.version if e.release else None, "transaction": e.transaction, "tags": e.tags, "data": e.data} for e in rows], default=str))
`

/** Starts GlitchTip as the monitoring stack runs it: its own Postgres, its own Redis, web and worker. */
export const startTracker = async (): Promise<Tracker> => {
    const net = await network()
    const password = randomBytes(16).toString("hex")
    const postgres = await start({ image: POSTGRES, network: net, alias: "db", env: { POSTGRES_DB: "glitchtip", POSTGRES_USER: "glitchtip", POSTGRES_PASSWORD: password } })
    await start({ image: REDIS, network: net, alias: "redis", command: ["redis-server", "--save", "", "--appendonly", "no"] })
    const inDatabase = (...command: readonly string[]): Promise<string> => docker("exec", "--env", `PGPASSWORD=${password}`, postgres.id, ...command)
    await until("Postgres of GlitchTip", () => inDatabase("psql", "-h", "127.0.0.1", "-U", "glitchtip", "-c", "select 1").then(() => true, () => false))
    const env = { DATABASE_URL: `postgres://glitchtip:${password}@db:5432/glitchtip`, SECRET_KEY: randomBytes(32).toString("hex"), REDIS_URL: "redis://redis:6379/0", GLITCHTIP_DOMAIN: "http://127.0.0.1:8000" }
    await runOnce({ image: GLITCHTIP, network: net, alias: "migrate", env, command: ["./bin/run-migrate.sh"] })
    const web = await start({ image: GLITCHTIP, network: net, alias: "web", port: 8000, env: { ...env, SERVER_ROLE: "all_in_one" } })
    const origin = `http://127.0.0.1:${String(web.port)}`
    await until("GlitchTip", () => fetch(`${origin}/api/0/`).then(({ ok }) => ok, () => false), 120_000)
    const python = async (code: string): Promise<string> => lastLine(await docker("exec", web.id, "./manage.py", "shell", "--no-imports", "-c", code))
    const [key = "", project = ""] = (await python(PROJECT)).split(" ")
    return {
        dsn: `http://${key}@127.0.0.1:${String(web.port)}/${project}`,
        origin,
        events: async () => JSON.parse(await python(EVENTS)) as readonly StoredEvent[],
        dump: () => inDatabase("pg_dump", "-h", "127.0.0.1", "-U", "glitchtip", "--data-only", "glitchtip"),
    }
}
