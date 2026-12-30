// The gate of publish.yml's publish job (contexts/harness/publish/order.yaml): which due packages publish now, and in what order, and whether the CLI may follow.
// Reads PLAN (`release publish --json`), EVERY (`release affected --json` with no base: every package with its build order),
// TARBALLS (optional: the folder of tarballs the package jobs packed), JOBS (the jobs of the ci run being published, one `{name, conclusion}` per line) and TESTED (that run's plan: `affected` packages,
// the `matrix` of those that got a job, the `parts` jobs of their further spec parts, the `reused` ones a green record of the trusted base proves, whether the `harness` job was wanted). A due package publishes when
// every `gate (repo)` job is green and the `package` job, with every further `parts` one the plan names, of each folder of its build order (itself and the siblings it needs)
// that the change affects is green, or the plan names it as reused; one with neither, whatever the reason, holds the package. A sibling the change does not affect is as it was at a green base.
// Every other due package is held. Writes `publish` (folders, a dependency before its dependent), `build` (their build orders), `held` and `cli` (every `gate (` job green and the `harness` job green, or skipped because the plan did not want it: the CLI may be published) to GITHUB_OUTPUT.
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

interface PlanRow {
    action: string
    reason?: string
    dir: string
    package: string
    version: string
}
interface EveryPackage {
    dir: string
    name: string
    build?: string[]
}
interface JobRow {
    name: string
    conclusion: string
}

const read = (variable: string): string => readFileSync(process.env[variable]!, "utf8")
// Parsed input boundary: the three JSON documents the job writes to files, trusted at the fields read below.
const rows = (JSON.parse(read("PLAN")) as { data: { rows: PlanRow[] } }).data.rows
const every = (JSON.parse(read("EVERY")) as { data: { packages: EveryPackage[] } }).data.packages
const jobs = read("JOBS").split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as JobRow)
interface Tested {
    affected: string[]
    parts: { include: { package: string; part: string }[] }
    reused: { packages: string[]; harness: boolean }
    harness: boolean
}
const { affected, parts, reused, harness: harnessWanted } = JSON.parse(process.env.TESTED!) as Tested
const unproven = new Set(affected.filter((dir) => !reused.packages.includes(dir)))
for (const dir of reused.packages) console.log(`${dir}: proven by a record of the trusted base`)

// The whole run must be green (including Sonar): publish.yml only starts on a successful ci, and this repeats it for a
// re-run or a manual dispatch, so one red job of the run holds every package and the CLI.
const notGreen = jobs.filter((job) => job.conclusion !== "success" && job.conclusion !== "skipped")
for (const job of notGreen) console.log(`::warning::${job.name} is ${job.conclusion}: nothing publishes`)
const runGreen = jobs.length > 0 && notGreen.length === 0

const repoGates = jobs.filter((job) => job.name.startsWith("gate (repo) "))
const gatesGreen = repoGates.length > 0 && repoGates.every((job) => job.conclusion === "success")
for (const job of repoGates) console.log(`${job.name}: ${job.conclusion}`)

const buildOf = (dir: string): string[] => every.find((pkg) => pkg.dir === dir)?.build ?? [dir]
const nameOf = (dir: string): string => every.find((pkg) => pkg.dir === dir)?.name ?? rows.find((row) => row.dir === dir)?.package ?? dir
/** The jobs that judge a folder: its own, and those of its further spec parts. */
const jobsOf = (dir: string): string[] => [`package (${nameOf(dir)})`, ...parts.include.filter((leg) => leg.package === dir).map((leg) => `package (${nameOf(dir)}, ${leg.part})`)]
/** The jobs of a folder the change affects and no record proves that did not pass (failed, cancelled, skipped or missing). */
const redOf = (dir: string): string[] => (unproven.has(dir) ? jobsOf(dir).filter((name) => jobs.find((job) => job.name === name)?.conclusion !== "success") : [])

const due = rows.filter((row) => row.action === "publish" && row.dir !== "cli")
const reasonOf = (row: PlanRow): string | undefined => {
    if (!runGreen) return "the ci run is not green"
    if (!gatesGreen) return "a gate (repo) job is not green"
    const failed = buildOf(row.dir).flatMap(redOf)
    return failed.length > 0 ? `not green: ${failed.join(", ")}` : undefined
}
const held: string[] = []
const ready = new Set<string>()
for (const row of due) {
    const reason = reasonOf(row)
    if (reason === undefined) ready.add(row.dir)
    else {
        held.push(row.dir)
        console.log(`::warning::${row.package}@${row.version} is held: ${reason}`)
    }
}

const order: string[] = []
const build: string[] = []
// A package whose tarball its `package` job packed after the tests (the artifact `tarball-*` of the ci run) is published as it is and
// needs no install or build here; any other ready package (untested in the run, its folder unchanged since a green base) is built.
const TARBALLS = process.env.TARBALLS
const packed = (row: PlanRow): boolean => TARBALLS !== undefined && existsSync(join(TARBALLS, `${row.package.replace(/^@/u, "").replaceAll("/", "-")}-${row.version}.tgz`))
for (const row of due.filter((candidate) => ready.has(candidate.dir))) {
    for (const dir of buildOf(row.dir)) {
        if (ready.has(dir) && !order.includes(dir)) order.push(dir)
        if (!packed(row) && !build.includes(dir)) build.push(dir)
    }
    console.log(`${row.package}@${row.version}: ${packed(row) ? "tested tarball" : "packed here"}`)
}
for (const row of rows) console.log(`${row.package}@${row.version}: ${ready.has(row.dir) ? "publish" : held.includes(row.dir) ? "held" : row.action}${row.reason === undefined || row.action === "published" ? "" : ` (${row.reason})`}`)

// The CLI's phase follows the packages' (publish.yml): it waits for every gate of either scope, and for the harness job unless the plan did not want it: a skipped job the plan wanted proves nothing.
const gates = jobs.filter((job) => job.name.startsWith("gate ("))
const everyGateGreen = gates.length > 0 && gates.every((job) => job.conclusion === "success")
const harness = jobs.find((job) => job.name === "harness")?.conclusion
const cli = runGreen && everyGateGreen && (harness === "success" || (harness === "skipped" && !harnessWanted))
console.log(`cli: ${cli ? "ready" : `held (gates ${everyGateGreen ? "green" : "not green"}, harness ${harness ?? "missing"})`}`)
appendFileSync(process.env.GITHUB_OUTPUT!, `publish=${order.join(" ")}\nbuild=${build.join(" ")}\nheld=${held.join(" ")}\ncli=${String(cli)}\n`)
