// backup.pull against a registry of made-up files on 127.0.0.1: a verified copy is kept under its dump's time, the newest `keep` stay, and a pull that
// failed, was refused or did not match its digest removes nothing; one app's failure leaves the other's copy; the warning comes after ten days; the
// job runs this Node and main.js by full paths, never from a lane; a role taken away removes the job and leaves the copies.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { backupSettings, backupStatus, credentialKey, runPull, startWatching, statusLines, WARNING_FILE } from "./backup-pull.js"
import type { BackupSettings } from "./backup-pull.js"
import { planUp, removeStep, runUpPlan } from "../infra/host-machine.js"
import type { MachineScope } from "../infra/host-machine.js"
import { applyRoles, loadHostRoles, machineServices, placementOf, serviceSettings } from "../infra/host-roles.js"
import { jobOf, planTimer, requireRoad, scheduleNames } from "./host-schedule.js"
import { planSchedule } from "./host.js"

const catalog = loadHostRoles(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra"))
const PASSWORD = "made-up-password"
const DAY = 86_400_000
const byCodeUnit = (left: string, right: string): number => Number(left > right) - Number(left < right)

const sha = (data: Buffer | string): string => `sha256:${createHash("sha256").update(data).digest("hex")}`
const sealedDump = (text: string): Buffer => Buffer.from(`age-encryption.org/v1\n${text}`)

/** A registry that holds dumps per repository; `spoil` changes what it serves. */
interface Fake {
    readonly host: string
    readonly dumps: Map<string, Map<string, Buffer>>
    spoil: "nothing" | "file" | "manifest" | "down"
}

const registry = async (t: TestContext): Promise<Fake> => {
    const dumps = new Map<string, Map<string, Buffer>>()
    const fake = { host: "", dumps, spoil: "nothing" as Fake["spoil"] }
    const server = createServer((request, response) => {
        const send = (status: number, body: Buffer | string = "", headers: Record<string, string> = {}): void => {
            response.writeHead(status, headers).end(body)
        }
        const match = /^\/v2\/(.+)\/(tags\/list|manifests\/[^/]+|blobs\/[^/]+)$/.exec(request.url ?? "")
        const held = dumps.get(match?.[1] ?? "")
        const [kind, what = ""] = (match?.[2] ?? "").split("/")
        if (fake.spoil === "down") { send(503); return }
        const user = (match?.[1] ?? "").split("/")[0] ?? ""
        if (request.headers.authorization !== `Basic ${Buffer.from(`${user}-backup-read:${PASSWORD}`).toString("base64")}`) { send(401); return }
        if (held === undefined) { send(404); return }
        if (kind === "tags") { send(200, JSON.stringify({ tags: ["latest", ...held.keys()] })); return }
        const file = kind === "manifests" ? held.get(what) : [...held.values()].find((one) => sha(one) === what)
        if (file === undefined) { send(404); return }
        if (kind === "blobs") { send(200, fake.spoil === "file" ? Buffer.concat([file.subarray(0, -1), Buffer.from("!")]) : file); return }
        const manifest = JSON.stringify({ schemaVersion: 2, artifactType: "application/vnd.starci.db-backup", layers: [{ mediaType: "application/age", digest: sha(file), size: file.length }] })
        send(200, manifest, { "docker-content-digest": fake.spoil === "manifest" ? sha("another") : sha(manifest) })
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    t.after(() => server.close())
    fake.host = `127.0.0.1:${String((server.address() as AddressInfo).port)}`
    return fake
}

const folder = (t: TestContext): string => {
    const dir = mkdtempSync(join(tmpdir(), "starci-backup-"))
    t.after(() => { rmSync(dir, { recursive: true, force: true }) })
    return dir
}

const settingsFor = (fake: Fake, to: string, from: string[], keep = 8): BackupSettings => backupSettings({ from, to, keep, registry: fake.host, login: "{app}-backup-read" })
const put = (fake: Fake, app: string, tag: string, data: Buffer = sealedDump(tag)): void => {
    const repository = `${app}/db-backup`
    fake.dumps.set(repository, (fake.dumps.get(repository) ?? new Map<string, Buffer>()).set(tag, data))
}
const pull = (settings: BackupSettings, now: Date, dueOnly = false, notified: string[] = []): ReturnType<typeof runPull> =>
    runPull(settings, { dueOnly, now }, { password: () => Promise.resolve(PASSWORD), notify: (warning) => { notified.push(warning); return Promise.resolve() } })
const tagOf = (at: Date): string => at.toISOString().replaceAll(/[-:]/g, "").replace(/\.\d+/, "")
const copies = (to: string, app: string): string[] => (existsSync(join(to, app)) ? readdirSync(join(to, app)).sort(byCodeUnit) : [])
const logOf = (to: string): string[] => readFileSync(join(to, "pull.log"), "utf8").trimEnd().split("\n")
const SUNDAY = new Date(2026, 11, 27, 10)

void test("the newest dump is copied under its time, whole and still encrypted; the newest `keep` stay and no other file is touched", async (t) => {
    const [fake, to] = [await registry(t), folder(t)]
    const settings = settingsFor(fake, to, ["shop"], 2)
    mkdirSync(join(to, "shop"))
    writeFileSync(join(to, "shop", "notes.txt"), "mine")
    for (const [index, tag] of ["20261201T183000Z", "20261208T183000Z", "20261215T183000Z"].entries()) {
        put(fake, "shop", tag)
        const done = await pull(settings, new Date(SUNDAY.getTime() + index * 7 * DAY))
        assert.equal(done.outcomes[0]?.ok, true, done.outcomes[0]?.detail)
    }
    assert.deepEqual(copies(to, "shop"), ["20261208T183000Z.tar.age", "20261215T183000Z.tar.age", "notes.txt"])
    assert.deepEqual(readFileSync(join(to, "shop", "20261215T183000Z.tar.age")), sealedDump("20261215T183000Z"))
    assert.equal(logOf(to).length, 3, "one line per run")
    assert.match(logOf(to)[2] ?? "", /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d OK shop 20261215T183000Z \d+ bytes sha256:[0-9a-f]{64}, removed 20261201T183000Z$/u)
})

void test("a failed pull, a wrong file digest, a wrong manifest digest and a dump that is not encrypted keep every older copy, over `keep` or not", async (t) => {
    const [fake, to] = [await registry(t), folder(t)]
    mkdirSync(join(to, "shop"))
    const old = ["20261101T183000Z", "20261108T183000Z", "20261115T183000Z"].map((tag) => `${tag}.tar.age`)
    for (const name of old) writeFileSync(join(to, "shop", name), sealedDump(name))
    put(fake, "shop", "20261226T183000Z")
    const settings = settingsFor(fake, to, ["shop"], 1)
    const tries: [Fake["spoil"], RegExp][] = [["down", /answered 503/u], ["file", /does not match its digest/u], ["manifest", /manifest of 20261226T183000Z does not match/u]]
    for (const [spoil, reason] of tries) {
        fake.spoil = spoil
        const [outcome] = (await pull(settings, SUNDAY)).outcomes
        assert.equal(outcome?.ok, false)
        assert.match(outcome.detail, reason)
        assert.deepEqual(copies(to, "shop"), old, `${spoil}: nothing removed, nothing half written`)
    }
    fake.spoil = "nothing"
    put(fake, "shop", "20261227T010000Z", Buffer.from("a plain dump, which must never be kept"))
    assert.match((await pull(settings, SUNDAY)).outcomes[0]?.detail ?? "", /not age-encrypted/u)
    assert.deepEqual(copies(to, "shop"), old)
    fake.dumps.clear()
    put(fake, "shop", "20261115T183000Z", sealedDump("the registry's other content"))
    assert.match((await pull(settings, SUNDAY)).outcomes[0]?.detail ?? "", /differs from the registry's; neither is replaced/u)
    assert.deepEqual(copies(to, "shop"), old)
    assert.equal(logOf(to).length, 5)
})

void test("a missing or refused password fails that app alone, and no password reaches the log, the record or the outcome", async (t) => {
    const [fake, to] = [await registry(t), folder(t)]
    put(fake, "shop", "20261226T183000Z")
    put(fake, "desk", "20261226T190000Z")
    const settings = settingsFor(fake, to, ["shop", "desk"])
    const missing = await runPull(settings, { dueOnly: false, now: SUNDAY }, { password: (app) => (app === "shop" ? Promise.reject(new Error("no registry password is sealed for shop")) : Promise.resolve(PASSWORD)), notify: () => Promise.resolve() })
    assert.deepEqual(missing.outcomes.map((one) => [one.app, one.ok]), [["shop", false], ["desk", true]])
    assert.deepEqual(copies(to, "shop"), [])
    assert.deepEqual(copies(to, "desk"), ["20261226T190000Z.tar.age"])
    const refused = await runPull(settings, { dueOnly: false, now: SUNDAY }, { password: () => Promise.resolve("wrong-secret-value"), notify: () => Promise.resolve() })
    assert.match(refused.outcomes[0]?.detail ?? "", /refused the login shop-backup-read \(401\)/u)
    const written = `${logOf(to).join("\n")}${readFileSync(join(to, "state.json"), "utf8")}${JSON.stringify([missing, refused])}`
    for (const secret of [PASSWORD, "wrong-secret-value", Buffer.from(`shop-backup-read:wrong-secret-value`).toString("base64")]) assert.ok(!written.includes(secret))
    assert.equal(credentialKey("my-shop"), "BACKUP_PULL_MY_SHOP")
})

void test("the schedule pulls once a week from Sunday on, catches a missed Sunday up, and tries a failure again after some hours", async (t) => {
    const [fake, to] = [await registry(t), folder(t)]
    const settings = settingsFor(fake, to, ["shop"])
    put(fake, "shop", "20261226T183000Z")
    const at = (days: number, hours = 0): Date => new Date(SUNDAY.getTime() + days * DAY + hours * 3_600_000)
    assert.equal((await pull(settings, at(0), true)).outcomes.length, 1)
    assert.equal((await pull(settings, at(0, 1), true)).outcomes.length, 0)
    assert.equal((await pull(settings, at(6), true)).outcomes.length, 0, "Saturday: this week has its copy")
    fake.spoil = "down"
    assert.equal((await pull(settings, at(9), true)).outcomes[0]?.ok, false, "Tuesday, the PC was off on Sunday")
    fake.spoil = "nothing"
    assert.equal((await pull(settings, at(9, 1), true)).outcomes.length, 0)
    assert.equal((await pull(settings, at(9, 7), true)).outcomes[0]?.ok, true)
    assert.equal(logOf(to).length, 3, "a run with nothing due writes no line")
})

void test("ten days without a good pull, or a newest dump ten days old, warn once a day until a good copy clears it", async (t) => {
    const [fake, to] = [await registry(t), folder(t)]
    const settings = settingsFor(fake, to, ["shop"])
    const notified: string[] = []
    const day = (days: number): Date => new Date(SUNDAY.getTime() + days * DAY)
    startWatching(settings, day(0))
    fake.spoil = "down"
    assert.deepEqual((await pull(settings, day(9), true, notified)).warnings, [])
    assert.deepEqual((await pull(settings, day(10), true, notified)).warnings, ["no copy of the shop database has been pulled for 10 days"])
    await pull(settings, new Date(day(10).getTime() + 3_600_000), true, notified)
    assert.equal(notified.length, 1, "shown once a day, not every hour")
    await pull(settings, day(11), true, notified)
    assert.equal(notified.length, 2)
    assert.match(readFileSync(join(to, WARNING_FILE), "utf8"), /no copy of the shop database/u)
    assert.match(statusLines(backupStatus(settings, day(11))).join("\n"), /no good copy yet; last try failed .*; WARNING: no copy/u)
    fake.spoil = "nothing"
    put(fake, "shop", tagOf(day(12)))
    assert.deepEqual((await pull(settings, day(12), true, notified)).warnings, [])
    assert.equal(existsSync(join(to, WARNING_FILE)), false)
    assert.match(statusLines(backupStatus(settings, day(12)))[0] ?? "", /^shop: last good copy 2027-01-08 \d\d:\d\d UTC \(pulled 2027-01-08\), 1 held$/u)
    const stale = await pull(settings, day(22), false, notified)
    assert.equal(stale.outcomes[0]?.ok, true, "the registry answers, with the same dump as before")
    assert.match(stale.warnings[0] ?? "", /its server has stopped making them/u)
    // A run of one app leaves another's warning standing.
    const both = settingsFor(fake, to, ["shop", "desk"])
    put(fake, "desk", tagOf(day(22)))
    const one = await runPull(both, { dueOnly: false, only: "desk", now: day(22) }, { password: () => Promise.resolve(PASSWORD), notify: () => Promise.resolve() })
    assert.deepEqual(one.outcomes.map((outcome) => [outcome.app, outcome.ok]), [["desk", true]])
    assert.equal(existsSync(join(to, WARNING_FILE)), true)
})

void test("the settings name apps by name or by repository; a wrong one is refused", () => {
    const base = { to: tmpdir(), keep: 8, registry: "registry.example.org", login: "{app}-backup-read" }
    assert.deepEqual(backupSettings({ ...base, from: ["shop", "desk=other.example.org/a/dumps"] }).apps, [
        { name: "shop", registry: "registry.example.org", repository: "shop/db-backup", login: "shop-backup-read" },
        { name: "desk", registry: "other.example.org", repository: "a/dumps", login: "desk-backup-read" },
    ])
    for (const wrong of [{ from: [] }, { from: ["shop"], to: "relative" }, { from: ["shop"], keep: 0 }, { from: ["../shop"] }, { from: ["shop", "shop"] }]) assert.throws(() => backupSettings({ ...base, ...wrong }), { code: "BACKUP_SETTINGS_INVALID" })
})

void test("the job runs this Node and main.js by full path, carries no password, and is refused where the road is missing or a lane", (t) => {
    const placement = placementOf(catalog, "backup.pull", "local")
    assert.ok(placement?.via === "host-schedule")
    const job = jobOf("backup.pull", placement)
    const batch = planSchedule(job).launchers[0]?.content ?? ""
    const units = planTimer(job, "/units", "/usr/bin").map((unit) => unit.content)
    for (const text of [batch, units[0] ?? ""]) {
        assert.match(text, /main\.js" "host" "backup" "run" "--due" "--execute"/u)
        assert.doesNotMatch(text, /starci\.cmd|\.starci[\\/]bin|password/iu)
    }
    assert.match(units[1] ?? "", /OnCalendar=hourly\nPersistent=true/u)
    assert.deepEqual(scheduleNames(catalog), ["StarCi Backup Pull"])
    const main = folder(t)
    const lane = folder(t)
    mkdirSync(join(main, "cli"))
    mkdirSync(join(main, ".git", "worktrees", "x"), { recursive: true })
    writeFileSync(join(lane, ".git"), `gitdir: ${main.replaceAll("\\", "/")}/.git/worktrees/x\n`)
    requireRoad(process.execPath, fileURLToPath(import.meta.url), main)
    assert.throws(() => { requireRoad(process.execPath, join(main, "main.js"), main) }, { code: "HOST_JOB_NO_ROAD" })
    assert.throws(() => { requireRoad(process.execPath, fileURLToPath(import.meta.url), lane) }, /is a lane/u)
})

void test("the role turns the job on, a second app is one more name, and the role taken away plans the job's removal, never the copies'", async () => {
    const on = applyRoles(catalog, { roles: ["starci", "dev"], services: {} }, "+backup")
    assert.ok(machineServices(catalog, on).includes("backup.pull"))
    assert.deepEqual(serviceSettings(catalog, { settings: { "backup.pull": { from: ["shop", "desk"], to: "/copies" } } }, "backup.pull"), { from: ["shop", "desk"], to: "/copies", keep: 8, registry: "registry.starci.org", login: "{app}-backup-read" })
    const scopeOf = (roles: readonly string[]): MachineScope => {
        const machine = { roles: [...roles], services: {}, settings: {}, adopted: {} }
        return { name: "local", machine, site: "local", catalog, infraDir: "", services: machineServices(catalog, machine), read: { file: "", exists: false, doc: { schema: "starci/machines", machines: {} } }, machines: { local: machine } }
    }
    const missing = { id: "backup.pull", summary: "", state: "missing", evidence: "", kind: "host-schedule", via: "host-schedule", found: [], drift: [], configDrift: [], images: [], endpoint: null } as const
    assert.equal(planUp(scopeOf(["backup"]), [missing])[0]?.action, "deploy")
    assert.equal(planUp(scopeOf(["backup"]), [{ ...missing, state: "running", configDrift: ["the launcher"] }])[0]?.action, "update")
    const off = scopeOf(["dev"])
    assert.equal(off.services.includes("backup.pull"), false)
    const step = removeStep(off, "backup.pull")
    assert.match(step.detail, /StarCi Backup Pull removed .*what it copied stays/u)
    const calls: string[] = []
    const refuse = (): Promise<never> => Promise.reject(new Error("a removal deploys nothing"))
    const done = await runUpPlan(off, [step], { deploy: refuse, awaitHealthy: refuse, rollback: (one) => { calls.push(one.id); return Promise.resolve("uninstalled") }, progress: () => undefined }, { rollback: true })
    assert.deepEqual([done[0]?.outcome, calls], ["removed", ["backup.pull"]])
})
