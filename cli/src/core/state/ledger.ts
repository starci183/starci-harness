import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { Refusal } from "../../shared/errors.js"
import { captureGitSync } from "../../shared/git.js"

/** The ledger schema version this build writes. */
export const LEDGER_VERSION = 9

/** Schema of the host metadata registry, independent of scheduler state. */
export const MACHINE_VERSION = 3

/**
 * How long an open of a ledger waits on another process's write lock before SQLite answers "database is locked": every
 * coordinator, worker verb and governor shares these files, and a host at full CPU stretches each write past seconds.
 */
export const LEDGER_BUSY_MS = 30_000
const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL,
  subject TEXT, data_json TEXT NOT NULL);
`

export const LOCAL_ROOT_ENV = "STARCI_LOCAL_ROOT"

/** Replaces only the projects directory of the state base, the one holding `<ledger_id>/runtime.sqlite`. */
export const PROJECTS_ROOT_ENV = "STARCI_PROJECTS_ROOT"

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")

/** The runtime root, found like ops/: the harness checkout holding cli/ and ops/, else the installed package carrying ops/ itself. */
export const runtimeRoot = (): string => {
    const checkout = resolve(packageRoot, "..")
    return existsSync(join(checkout, "ops", "checks.yaml")) && existsSync(join(checkout, "cli")) ? checkout : resolve(packageRoot)
}

/** The host's harness state, outside every product repository: STARCI_LOCAL_ROOT, else `<runtime root>/.runtime` (git-ignored). */
export const stateBase = (): string => {
    const local = process.env[LOCAL_ROOT_ENV]
    return local === undefined || local === "" ? join(runtimeRoot(), ".runtime") : resolve(local)
}

/** The folder holding every project's state folder (`<ledger_id>/`): STARCI_PROJECTS_ROOT, else `<state base>/projects`. */
export const projectsRoot = (): string => {
    const projects = process.env[PROJECTS_ROOT_ENV]
    return projects === undefined || projects === "" ? join(stateBase(), "projects") : resolve(projects)
}

/** The per-user state folder of the host every CLI copy reaches whatever its checkout or install: `%LOCALAPPDATA%/starci` on Windows, `~/.local/state/starci` elsewhere. */
export const userStateDir = (): string =>
    join(process.platform === "win32" ? (process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local")) : join(homedir(), ".local", "state"), "starci")

/** The host's pointer to its one machine store: a file in `userStateDir` whose one line is the store's absolute path (`machinePath`). */
export const machinePointerPath = (): string => join(userStateDir(), "harness-store")

const readPointer = (): string | undefined => {
    try {
        const pointer = machinePointerPath()
        const named = readFileSync(existsSync(pointer) ? pointer : join(userStateDir(), "machine-store"), "utf8").trim()
        return named === "" ? undefined : resolve(named)
    } catch {
        return undefined
    }
}

const writePointer = (store: string): void => {
    try {
        mkdirSync(userStateDir(), { recursive: true })
        writeFileSync(machinePointerPath(), `${store}\n`)
    } catch {
        // The pointer is how an installed CLI finds the store; a harness checkout resolves it without one, so a failed write is no error here.
    }
}

let machineResolved: string | undefined

/** What decides the host store: the facts `machinePath` reads, handed in so the rule is one pure function. */
export interface MachineFacts {
    /** STARCI_LOCAL_ROOT, when set. */
    readonly localRoot: string | undefined
    /** Running under `node --test` (NODE_TEST_CONTEXT). */
    readonly testing: boolean
    /** The checkout's own state base (`stateBase`). */
    readonly stateBase: string
    /** The path the host pointer names, when the pointer exists, and whether that file exists. */
    readonly pointed: string | undefined
    readonly pointedExists: boolean
    /** The main checkout of the harness this CLI runs from (a worktree's main), undefined for a CLI installed in node_modules. */
    readonly checkout: string | undefined
    /** `userStateDir`. */
    readonly userState: string
}

/**
 * The host store, ONE file per host that every CLI copy and every working folder resolves alike (the lane slots, the heavy governor, the ledger registry),
 * and whether the pointer is to be written. Pure:
 * - `STARCI_LOCAL_ROOT/harness.sqlite` when that is set (specs and probes);
 * - under `node --test` without it, the checkout's own `<state base>/harness.sqlite`, so a spec never writes the host's live store;
 * - else the store the host pointer names (`machinePointerPath`) when that file exists;
 * - else, for a CLI running from a harness checkout or any of its worktrees, `<main checkout>/.runtime/harness.sqlite`, recorded in the pointer, so a
 *   CLI installed in an app's node_modules (no checkout of its own) reaches the same file;
 * - else (an installed CLI on a host whose harness checkout never ran) `<user state>/harness/harness.sqlite`.
 */
export const machineStoreOf = (facts: MachineFacts): { readonly store: string; readonly writePointer: boolean } => {
    if (facts.localRoot !== undefined && facts.localRoot !== "") return { store: join(resolve(facts.localRoot), "harness.sqlite"), writePointer: false }
    if (facts.testing) return { store: join(facts.stateBase, "harness.sqlite"), writePointer: false }
    if (facts.pointed !== undefined && facts.pointedExists) return { store: join(dirname(facts.pointed), "harness.sqlite"), writePointer: false }
    if (facts.checkout !== undefined) return { store: join(facts.checkout, ".runtime", "harness.sqlite"), writePointer: true }
    return { store: join(facts.userState, "harness", "harness.sqlite"), writePointer: false }
}

/** The host store (`machineStoreOf` over this process's facts), resolved once per process. */
export const machinePath = (): string => {
    const local = process.env[LOCAL_ROOT_ENV]
    const testing = (process.env.NODE_TEST_CONTEXT ?? "") !== ""
    if ((local !== undefined && local !== "") || testing) return machineStoreOf({ localRoot: local, testing, stateBase: stateBase(), pointed: undefined, pointedExists: false, checkout: undefined, userState: userStateDir() }).store
    if (machineResolved !== undefined) return machineResolved
    const pointed = readPointer()
    const root = runtimeRoot()
    const resolved = machineStoreOf({
        localRoot: undefined,
        testing: false,
        stateBase: stateBase(),
        pointed,
        pointedExists: pointed !== undefined && (existsSync(pointed) || existsSync(join(dirname(pointed), "core.sqlite"))),
        checkout: existsSync(join(root, ".git")) ? mainCheckoutOf(root) : undefined,
        userState: userStateDir(),
    })
    if (resolved.writePointer || (pointed !== undefined && !existsSync(machinePointerPath()) && existsSync(pointed))) writePointer(resolved.store)
    machineResolved = resolved.store
    return resolved.store
}

/**
 * The main checkout of the harness at `root`: a linked worktree's `.git` is a file naming `<main>/.git/worktrees/<name>`; a main
 * checkout (a `.git` folder) or an installed package is its own.
 */
export const mainCheckoutOf = (root: string): string => {
    const dotGit = join(root, ".git")
    if (!existsSync(dotGit) || statSync(dotGit).isDirectory()) return root
    const gitdir = /^gitdir:\s*(\S.*)$/m.exec(readFileSync(dotGit, "utf8"))?.[1]?.trim().replaceAll("\\", "/")
    const main = gitdir === undefined ? undefined : /^(.*)\/\.git\/worktrees\/[^/]+$/.exec(gitdir)?.[1]
    return main !== undefined && existsSync(join(main, "cli")) ? main : root
}

/** The state base every checkout of this machine shares: STARCI_LOCAL_ROOT, else the main checkout's `.runtime` (a worktree's CLI reaches the same one). */
export const sharedStateBase = (): string => ((process.env[LOCAL_ROOT_ENV] ?? "") === "" ? join(mainCheckoutOf(runtimeRoot()), ".runtime") : stateBase())

/**
 * The store older CLI copies (before the slots moved into the host store) kept the heavy governor in (`userStateDir/governor.sqlite`); undefined when it is the host store itself
 * (a spec's STARCI_LOCAL_ROOT). The governor now lives in core.sqlite; this one is only read, so the units a running older copy holds still count
 * (core/resources/heavy.ts `legacyHeavyRows`) until its commands end.
 */
export const legacyGovernorPath = (): string | undefined => {
    if ((process.env[LOCAL_ROOT_ENV] ?? "") !== "" || (process.env.NODE_TEST_CONTEXT ?? "") !== "") return undefined
    return join(userStateDir(), "governor.sqlite")
}

/** A launcher of a host service's schedule (`starci host install`): `<state base>/host/<service>.cmd`, and the `.vbs` that runs it hidden. */
export const hostLauncherPath = (service: string, extension: "cmd" | "vbs"): string => join(stateBase(), "host", `${service}.${extension}`)

/** The output of one workspace dependency's build, kept by its content key (core/check/workspace-deps.ts): `<state base>/cache/workspace-builds/<key>`. */
export const workspaceBuildCachePath = (key: string): string => join(stateBase(), "cache", "workspace-builds", key)

/** The incremental build info of one tsc program, kept by the program's folder and tsconfig (core/check/scope.ts): `<state base>/cache/tsbuildinfo/<key>.tsbuildinfo`. Host state, never a result: tsc re-reads every file it is stale for. */
export const tsBuildInfoCachePath = (key: string): string => join(stateBase(), "cache", "tsbuildinfo", `${key}.tsbuildinfo`)

/** One shared npm install, kept by its key (lockfile, Node and npm versions; core/dependencies/install-cache.ts): `<state base>/cache/installs/<key>`. */
export const installCachePath = (key: string): string => join(stateBase(), "cache", "installs", key)

/**
 * The folder every clean-verify and wave checkout is made in: `<state base>/checkouts`, outside every product repository, the
 * system temp folder and the project folders whose `worktrees/` the collector judges (core/worktree/worktree-gc.ts).
 */
export const cleanCheckoutsPath = (): string => join(stateBase(), "checkouts")

const MACHINE_SCHEMA = `
CREATE TABLE IF NOT EXISTS machine_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO machine_meta (key, value) VALUES ('version', '${String(MACHINE_VERSION)}')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value;
CREATE TABLE IF NOT EXISTS ledgers (
  ledger_id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, repo_common_dir TEXT NOT NULL UNIQUE, repo_root TEXT NOT NULL,
  file TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'idle', 'retired')),
  schema_version INTEGER, registered_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS package_handoffs (
  branch TEXT NOT NULL, head TEXT NOT NULL, harness TEXT NOT NULL, worktree TEXT NOT NULL, app TEXT NOT NULL, packages TEXT NOT NULL,
  urgent INTEGER NOT NULL, note TEXT, by_role TEXT, at TEXT NOT NULL, PRIMARY KEY (branch, head));

CREATE TABLE IF NOT EXISTS telegram_channel (
  id INTEGER PRIMARY KEY CHECK (id = 1), chat_id TEXT, chat_name TEXT, connected_at TEXT, update_offset INTEGER NOT NULL DEFAULT 0,
  bridge_pid INTEGER, bridge_beat TEXT);
CREATE TABLE IF NOT EXISTS telegram_notices (
  key TEXT PRIMARY KEY, kind TEXT NOT NULL, project TEXT NOT NULL, project_root TEXT NOT NULL, workflow_id TEXT, subject TEXT NOT NULL,
  text TEXT NOT NULL, status TEXT NOT NULL, tries INTEGER NOT NULL, chat_id TEXT, message_id INTEGER, at TEXT NOT NULL, sent_at TEXT, error TEXT);
`

/** Import only durable registry, package and release records. Never adopt old process IDs or locks. */
const importHostRecords = (db: DatabaseSync, file: string): void => {
    if (basename(file) !== "harness.sqlite") return
    const legacy = join(dirname(file), "machine.sqlite")
    if (!existsSync(legacy)) return
    if (db.prepare("SELECT 1 FROM machine_meta WHERE key='registry-import'").get() !== undefined) return
    const source = connect(legacy, true)
    try {
        inTransaction(db, () => {
            if (db.prepare("INSERT OR IGNORE INTO machine_meta VALUES ('registry-import', '1')").run().changes === 0) return
            const tables = [
                ["ledgers", "ledger_id,name,repo_common_dir,repo_root,file,state,schema_version,registered_at"],
                ["package_handoffs", "branch,head,harness,worktree,app,packages,urgent,note,by_role,at"],
                ["telegram_channel", "id,chat_id,chat_name,connected_at,update_offset"],
                ["telegram_notices", "key,kind,project,project_root,workflow_id,subject,text,status,tries,chat_id,message_id,at,sent_at,error"],
            ] as const
            for (const [table, fields] of tables) {
                if (source.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table) === undefined) continue
                const names = fields.split(",")
                const insert = db.prepare(`INSERT OR IGNORE INTO ${table} (${fields}) VALUES (${names.map(() => "?").join(",")})`)
                const filter = table === "telegram_notices" ? " WHERE kind='release'" : ""
                for (const row of source.prepare(`SELECT ${fields} FROM ${table}${filter}`).iterate()) insert.run(...names.map((key) => row[key] ?? null))
            }
        })
    } finally {
        source.close()
    }
}

const applyMachineSchema = (db: DatabaseSync, file: string): void => {
    db.exec(MACHINE_SCHEMA)
    importHostRecords(db, file)
}

interface Project {
    readonly root: string
    readonly key: string
}

const projects = new Map<string, Project>()

// One spelling per directory, so the registry matches it however git or the caller wrote the path.
const pathKey = (path: string): string => {
    let real = resolve(path)
    try {
        real = realpathSync.native(real)
    } catch {
        // A path that does not resolve keeps its resolved spelling.
    }
    const slashed = real.replaceAll("\\", "/")
    return process.platform === "win32" ? slashed.toLowerCase() : slashed
}

// A project is its git common dir, so every linked worktree of a repository is the same project with the same ledger.
// A folder outside git is a project of its own, keyed by its path.
const projectOf = (root: string): Project => {
    const at = resolve(root)
    const known = projects.get(at)
    if (known !== undefined) return known
    let project: Project = { root: at, key: pathKey(at) }
    const dirs = captureGitSync(["rev-parse", "--path-format=absolute", "--git-common-dir"], at)
    const commonDir = dirs.stdout.trim()
    if (dirs.exitCode === 0 && commonDir !== "") {
        // The first entry of the worktree list is the main checkout (the repository itself when it is bare).
        const main = /^worktree (.+)$/m.exec(captureGitSync(["worktree", "list", "--porcelain"], at).stdout)?.[1]
        project = { root: main === undefined ? dirname(resolve(commonDir)) : resolve(main.trim()), key: pathKey(commonDir) }
    }
    projects.set(at, project)
    return project
}

// SQLite's result codes for a file that is no database or a damaged one (SQLITE_NOTADB, SQLITE_CORRUPT).
const DAMAGED = new Set([26, 11])

/**
 * LEDGER_CORRUPT for an error SQLite raised because `file` is no readable database, naming the file and its recovery; any other
 * error as it was. The file is never written or replaced: it stays as it is for the Debug role.
 */
const damaged = (file: string, error: unknown): unknown => {
    const code = typeof error === "object" && error !== null && "errcode" in error ? error.errcode : undefined
    if (typeof code !== "number" || !DAMAGED.has(code)) return error
    const why = error instanceof Error ? error.message : String(error)
    const after =
        file === machinePath()
            ? "the host store starts empty and each project's ledger is registered again, under the same id, by its next writing verb"
            : "the project starts a new empty ledger, and its history stays readable only in the moved file"
    return new Refusal("LEDGER_CORRUPT", `${file} is not a readable SQLite database (${why}); it is kept as it is. To recover, move it aside (rename it to ${basename(file)}.corrupt) and run the verb again: ${after}`)
}

/**
 * Opens a host or project store and reads its header, so a damaged file is refused LEDGER_CORRUPT at the open (damaged); a
 * writable open switches to WAL with foreign keys on. Every store of the harness is opened here.
 */
export const connect = (file: string, readOnly = false): DatabaseSync => {
    // The busy timeout must hold before the WAL switch, or a concurrent open fails with "database is locked".
    const db = new DatabaseSync(file, { readOnly, timeout: LEDGER_BUSY_MS })
    try {
        if (readOnly) db.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get()
        else db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
    } catch (error: unknown) {
        db.close()
        throw damaged(file, error)
    }
    return db
}

const registered = (db: DatabaseSync, project: Project): string | undefined => {
    const row = db.prepare("SELECT ledger_id FROM ledgers WHERE repo_common_dir = ?").get(project.key)
    return row === undefined ? undefined : String(row.ledger_id)
}

// The main checkout's folder name, readable in listings; the id adds a hash of the common dir so it is stable and unique.
// Drops leading dashes and dots and trailing dashes by scanning, which a backtracking regex would do in super-linear time.
const trimDashes = (text: string): string => {
    let start = 0
    let end = text.length
    while (start < end && (text[start] === "-" || text[start] === ".")) start += 1
    while (end > start && text[end - 1] === "-") end -= 1
    return text.slice(start, end)
}

const nameOf = (project: Project): string => trimDashes(basename(project.root).replaceAll(/[^\w.-]+/g, "-")) || "project"

const mintLedgerId = (project: Project): string => `${nameOf(project)}-${createHash("sha256").update(project.key).digest("hex").slice(0, 10)}`

const ledgerFile = (id: string): string => join(projectsRoot(), id, "runtime.sqlite")

/** Opens (creating it) the host store (or the store at `file`, the governor's) with its base tables, for modules that add host-wide tables of their own; the caller closes it. */
export const openMachine = (file: string = machinePath()): DatabaseSync => {
    mkdirSync(dirname(file), { recursive: true })
    const db = connect(file)
    try {
        applyMachineSchema(db, file)
    } catch (error: unknown) {
        db.close()
        throw error
    }
    return db
}

/** How many project ledgers the host registry lists, read-only; undefined when there is no harness.sqlite (or no registry) yet. */
export const ledgerCount = (): number | undefined => {
    const file = machinePath()
    if (!existsSync(file)) return undefined
    const db = connect(file, true)
    try {
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ledgers'").get() === undefined) return undefined
        return Number(db.prepare("SELECT COUNT(*) AS n FROM ledgers").get()?.n ?? 0)
    } finally {
        db.close()
    }
}

/** The ledger id the host registry holds for a repository, without creating anything; undefined when it has none. */
export const findLedgerId = (root: string): string | undefined => {
    const file = machinePath()
    if (!existsSync(file) && !existsSync(join(dirname(file), "machine.sqlite"))) return undefined
    const db = openMachine(file)
    try {
        return registered(db, projectOf(root))
    } finally {
        db.close()
    }
}

/** The registry row of a project read without any lock or write: its id and the schema version it records; undefined when not registered. */
const lookUp = (project: Project): { readonly id: string; readonly version: number } | undefined => {
    const file = machinePath()
    if (!existsSync(file)) return undefined
    const db = connect(file, true)
    try {
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ledgers'").get() === undefined) return undefined
        const row = db.prepare("SELECT ledger_id, schema_version FROM ledgers WHERE repo_common_dir = ?").get(project.key)
        return row === undefined ? undefined : { id: String(row.ledger_id), version: Number(row.schema_version ?? 0) }
    } finally {
        db.close()
    }
}

/**
 * The repository's ledger id, registered in the host registry on first use; this module is the one writer of `harness.sqlite`.
 * A registered project at this build's version (or newer) is read without a write lock, so opening a ledger never queues on
 * the host store; only a first registration or a version raise takes BEGIN IMMEDIATE, and a version is never lowered.
 */
export const ensureLedgerId = (root: string): string => {
    const project = projectOf(root)
    const known = lookUp(project)
    if (known !== undefined && known.version >= LEDGER_VERSION) return known.id
    mkdirSync(stateBase(), { recursive: true })
    const file = machinePath()
    const db = connect(file)
    try {
        applyMachineSchema(db, file)
        db.exec("BEGIN IMMEDIATE")
        try {
            let id = registered(db, project)
            if (id === undefined) {
                id = mintLedgerId(project)
                // Two repositories may share a folder name; the second is listed under its id instead.
                const taken = db.prepare("SELECT 1 FROM ledgers WHERE name = ?").get(nameOf(project)) !== undefined
                db.prepare("INSERT INTO ledgers (ledger_id, name, repo_common_dir, repo_root, file, schema_version, registered_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
                    id,
                    taken ? id : nameOf(project),
                    project.key,
                    project.root,
                    ledgerFile(id),
                    LEDGER_VERSION,
                    now(),
                )
            } else {
                db.prepare("UPDATE ledgers SET schema_version = ? WHERE ledger_id = ? AND (schema_version IS NULL OR schema_version < ?)").run(LEDGER_VERSION, id, LEDGER_VERSION)
            }
            db.exec("COMMIT")
            return id
        } catch (error: unknown) {
            db.exec("ROLLBACK")
            throw error
        }
    } finally {
        db.close()
    }
}

/** A project's state folder under the state base: its ledger plus briefs/, contracts/, preserved/, prior/ and outputs/. Created on first use. */
export const projectDir = (root: string): string => {
    const dir = dirname(ledgerFile(ensureLedgerId(root)))
    mkdirSync(dir, { recursive: true })
    return dir
}

/**
 * The project's prior-work store, `prior/<sha256>.patch` of its state folder: the one patch a key keeps for its next attempt
 * (a KEEP or a REPAIR settle, harness/prior.ts), named by the sha256 of its bytes and indexed in the ledger's prior_work table;
 * the settle of that attempt deletes it.
/** The project's ledger file when the host registry knows it and it exists, else undefined; creates nothing. */
export const ledgerPath = (root: string): string | undefined => {
    const id = findLedgerId(root)
    const file = id === undefined ? undefined : ledgerFile(id)
    return file !== undefined && existsSync(file) ? file : undefined
}

/** The version a ledger's meta records; 0 for a new file (no meta table or no row yet). */
const metaVersion = (db: DatabaseSync): number => {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get() === undefined) return 0
    return Number(db.prepare("SELECT value FROM meta WHERE key = 'version'").get()?.value ?? 0)
}

/**
 * Opens (and creates or migrates) the project's ledger, `<state base>/projects/<ledger_id>/runtime.sqlite`, shared by every
 * linked worktree of the repository; with WAL and a busy timeout for concurrent seats.
 */
export const openLedger = (root: string): DatabaseSync => {
    const dir = projectDir(root)
    const id = basename(dir)
    const file = join(dir, "runtime.sqlite")
    const db = connect(file)
    try {
        const recorded = metaVersion(db)
        if (recorded > LEDGER_VERSION) {
            throw new Refusal("LEDGER_NEWER", `${file} is ledger version ${String(recorded)}, newer than this build's ${String(LEDGER_VERSION)}; update the harness (cd cli && npm run build) before using it`)
        }
        db.exec(SCHEMA)
        // Written only when it rises, so an older build never lowers it and a current one writes nothing.
        if (recorded < LEDGER_VERSION) db.prepare("INSERT INTO meta (key, value) VALUES ('version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE CAST(meta.value AS INTEGER) < CAST(excluded.value AS INTEGER)").run(String(LEDGER_VERSION))
        db.prepare("INSERT INTO meta (key, value) VALUES ('ledger_id', ?) ON CONFLICT(key) DO NOTHING").run(id)
        const own = db.prepare("SELECT value FROM meta WHERE key = 'ledger_id'").get()?.value
        if (own !== id) throw new Refusal("LEDGER_MISMATCH", `${file} carries ledger id ${String(own)}, not ${id}; keep the file and fix the registry`)
    } catch (error: unknown) {
        db.close()
        throw error
    }
    return db
}

/**
 * Opens the project's ledger only when it exists, for reads that must leave no ledger behind. An existing ledger is brought to
 * this build's schema first (the same additive tables and columns openLedger adds), so a read never meets a column a newer
 * build expects; a ledger newer than the build is refused.
 */
export const openExistingLedger = (root: string): DatabaseSync | undefined => {
    const file = ledgerPath(root)
    if (file === undefined) return undefined
    const db = connect(file)
    try {
        const recorded = metaVersion(db)
        if (recorded > LEDGER_VERSION) {
            throw new Refusal("LEDGER_NEWER", `${file} is ledger version ${String(recorded)}, newer than this build's ${String(LEDGER_VERSION)}; update the harness (cd cli && npm run build) before using it`)
        }
        db.exec(SCHEMA)
    } catch (error: unknown) {
        db.close()
        throw error
    }
    return db
}

/** The current time as the ledger stores it. */
export const now = (): string => new Date().toISOString()

/**
 * Runs `work` atomically. Outside a transaction it takes the write lock up front (BEGIN IMMEDIATE), so a read
 * followed by a write cannot lose a race to another seat; inside one it nests as a savepoint.
 */
export const inTransaction = <T>(db: DatabaseSync, work: () => T): T => {
    const nested = db.isTransaction
    db.exec(nested ? "SAVEPOINT starci_tx" : "BEGIN IMMEDIATE")
    try {
        const value = work()
        db.exec(nested ? "RELEASE starci_tx" : "COMMIT")
        return value
    } catch (error: unknown) {
        db.exec(nested ? "ROLLBACK TO starci_tx; RELEASE starci_tx" : "ROLLBACK")
        throw error
    }
}
