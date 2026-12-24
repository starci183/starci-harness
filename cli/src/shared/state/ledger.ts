import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { Refusal } from "../errors.js"
import { captureGitSync } from "../git.js"
import { isHarnessCheckout } from "../harness-checkout.js"
import { HOST_FILE, HOST_SCHEMA, PROJECT_FILE, PROJECT_SCHEMA, dropUnusedStores } from "./schema.js"

/**
 * How long an open of a ledger waits on another process's write lock before SQLite answers "database is locked": every
 * coordinator, worker verb and governor shares these files, and a host at full CPU stretches each write past seconds.
 */
export const LEDGER_BUSY_MS = 30_000
export const LOCAL_ROOT_ENV = "STARCI_LOCAL_ROOT"

/** Replaces only the projects directory of the state base, the one holding `<ledger_id>/`. */
export const PROJECTS_ROOT_ENV = "STARCI_PROJECTS_ROOT"

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")

/** The runtime root of the CLI package in `pkg`: the harness checkout holding it (isHarnessCheckout), else the installed package itself. */
export const runtimeRootOf = (pkg: string): string => {
    const checkout = resolve(pkg, "..")
    return isHarnessCheckout(checkout) ? checkout : resolve(pkg)
}

/** The runtime root of the CLI that runs. */
export const runtimeRoot = (): string => runtimeRootOf(packageRoot)

/** What to say before `<root>/.runtime` is used: undefined when `root` is a harness checkout or the folder already exists. */
export const newStateNotice = (root: string): string | undefined => {
    const folder = join(root, ".runtime")
    if (isHarnessCheckout(root) || existsSync(folder)) return undefined
    return `STATE_FOLDER_NEW: ${root} is not a harness checkout (cli/package.json, contexts/README.md, packages/), so the harness state starts empty in ${folder}. Expected: the CLI of a harness checkout, or ${LOCAL_ROOT_ENV} naming the state folder.\n`
}

let stateNoticed = false

const ownStateBase = (): string => {
    const root = runtimeRoot()
    const notice = stateNoticed ? undefined : newStateNotice(root)
    if (notice !== undefined) {
        stateNoticed = true
        process.stderr.write(notice)
    }
    return join(root, ".runtime")
}

/** The host's harness state, outside every product repository: STARCI_LOCAL_ROOT, else `<runtime root>/.runtime` (git-ignored). */
export const stateBase = (): string => {
    const local = process.env[LOCAL_ROOT_ENV]
    return local === undefined || local === "" ? ownStateBase() : resolve(local)
}

/** The folder holding every project's state folder (`<ledger_id>/`): STARCI_PROJECTS_ROOT, else `<state base>/projects`. */
export const projectsRoot = (): string => {
    const projects = process.env[PROJECTS_ROOT_ENV]
    return projects === undefined || projects === "" ? join(stateBase(), "projects") : resolve(projects)
}

/** The per-user state folder of the host every CLI copy reaches whatever its checkout or install: `%LOCALAPPDATA%/starci` on Windows, `~/.local/state/starci` elsewhere. */
export const userStateDir = (): string =>
    join(process.platform === "win32" ? (process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local")) : join(homedir(), ".local", "state"), "starci")

/** The host's pointer to the folder of its store: a file in `userStateDir` whose one line is the absolute path of a store in it (`corePath`). */
export const machinePointerPath = (): string => join(userStateDir(), "core-store")

const readPointer = (): string | undefined => {
    try {
        const pointer = machinePointerPath()
        const named = readFileSync(pointer, "utf8").trim()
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

/** What decides the host store: the facts `corePath` reads, handed in so the rule is one pure function. */
export interface MachineFacts {
    /** STARCI_LOCAL_ROOT, when set. */
    readonly localRoot: string | undefined
    /** Running under `node --test` (NODE_TEST_CONTEXT). */
    readonly testing: boolean
    /** The checkout's own state base (`stateBase`). */
    readonly stateBase: string
    /** The path the host pointer names, when the pointer exists, and whether its folder exists. */
    readonly pointed: string | undefined
    readonly pointedExists: boolean
    /** The main checkout of the harness this CLI runs from (a worktree's main), undefined for a CLI installed in node_modules. */
    readonly checkout: string | undefined
    /** `userStateDir`. */
    readonly userState: string
}

/**
 * The host store, ONE file per host that every CLI copy of the same schema and every working folder resolves alike (`HOST_FILE`), and whether the pointer is to be
 * written. Pure. Its folder is:
 * - `STARCI_LOCAL_ROOT` when that is set (specs and probes);
 * - under `node --test` without it, the checkout's own state base, so a spec never writes the host's live store;
 * - else the folder the host pointer names (`machinePointerPath`) when that exists;
 * - else, for a CLI running from a harness checkout or any of its worktrees, `<main checkout>/.runtime`, recorded in the pointer, so a CLI installed in an app's
 *   node_modules (no checkout of its own) reaches the same folder;
 * - else (an installed CLI on a host whose harness checkout never ran) `<user state>/core`.
 */
export const machineStoreOf = (facts: MachineFacts): { readonly store: string; readonly writePointer: boolean } => {
    const at = (folder: string, writePointer = false): { readonly store: string; readonly writePointer: boolean } => ({ store: join(folder, HOST_FILE), writePointer })
    if (facts.localRoot !== undefined && facts.localRoot !== "") return at(resolve(facts.localRoot))
    if (facts.testing) return at(facts.stateBase)
    if (facts.pointed !== undefined && facts.pointedExists) return at(dirname(facts.pointed))
    if (facts.checkout !== undefined) return at(join(facts.checkout, ".runtime"), true)
    return at(join(facts.userState, "core"))
}

/** The host store (`machineStoreOf` over this process's facts), resolved once per process. */
export const corePath = (): string => {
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
        pointedExists: pointed !== undefined && existsSync(dirname(pointed)),
        checkout: existsSync(join(root, ".git")) ? mainCheckoutOf(root) : undefined,
        userState: userStateDir(),
    })
    if (resolved.writePointer) writePointer(resolved.store)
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

/** A launcher of a host service's schedule (`starci host install`): `<state base>/host/<service>.cmd`, and the `.vbs` that runs it hidden. */
export const hostLauncherPath = (service: string, extension: "cmd" | "vbs"): string => join(stateBase(), "host", `${service}.${extension}`)

/** The output of one workspace dependency's build, kept by its content key (core/check/workspace-deps.ts): `<state base>/cache/workspace-builds/<key>`. */
export const workspaceBuildCachePath = (key: string): string => join(stateBase(), "cache", "workspace-builds", key)

/** The incremental build info of one tsc program, kept by the program's folder and tsconfig (core/check/scope.ts): `<state base>/cache/tsbuildinfo/<key>.tsbuildinfo`. Host state, never a result: tsc re-reads every file it is stale for. */
export const tsBuildInfoCachePath = (key: string): string => join(stateBase(), "cache", "tsbuildinfo", `${key}.tsbuildinfo`)

/** One shared npm install, kept by its key (lockfile, Node and npm versions; core/dependencies/install-cache.ts): `<state base>/cache/installs/<key>`. */
export const installCachePath = (key: string): string => join(stateBase(), "cache", "installs", key)

/**
 * The folder each clean checkout is made in: `<state base>/checkouts`, outside every product repository, the
 * system temp folder and the project folders whose `worktrees/` the collector judges (core/worktree/worktree-gc.ts).
 */
export const cleanCheckoutsPath = (): string => join(stateBase(), "checkouts")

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
        file === corePath()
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

/** Stable host identity for telemetry, even before a writing verb registers the repository. */
export const projectIdFor = (db: DatabaseSync, root: string): string => {
    const project = projectOf(root)
    return registered(db, project) ?? mintLedgerId(project)
}

const ledgerFile = (id: string): string => join(projectsRoot(), id, PROJECT_FILE)

const tidied = new Set<string>()

/** The first open of a folder's store in a process also clears the folder of stores no CLI uses any more. */
const tidyBeside = (file: string): void => {
    const folder = dirname(file)
    if (tidied.has(folder)) return
    tidied.add(folder)
    dropUnusedStores(folder, basename(file))
}

/** Opens a store with the tables of `schema` in place. */
const openWith = (file: string, schema: string): DatabaseSync => {
    mkdirSync(dirname(file), { recursive: true })
    const db = connect(file)
    try {
        db.exec(schema)
    } catch (error: unknown) {
        db.close()
        throw error
    }
    tidyBeside(file)
    return db
}

/** Opens (creating it) the host store, or the store at `file`; the caller closes it. */
export const openCore = (file: string = corePath()): DatabaseSync => openWith(file, HOST_SCHEMA)

/** How many project ledgers the host registry lists, read-only; undefined when there is no store yet. */
export const ledgerCount = (): number | undefined => {
    const file = corePath()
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
    const file = corePath()
    if (!existsSync(file)) return undefined
    const db = openCore(file)
    try {
        return registered(db, projectOf(root))
    } finally {
        db.close()
    }
}

/** The id the registry holds for a project, read without any lock or write; undefined when not registered. */
const lookUp = (project: Project): string | undefined => {
    const file = corePath()
    if (!existsSync(file)) return undefined
    const db = connect(file, true)
    try {
        return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ledgers'").get() === undefined ? undefined : registered(db, project)
    } finally {
        db.close()
    }
}

/** The repository's ledger id, registered in the host registry on first use. A registered project is read without a write lock, so opening a ledger never queues on the host store. */
export const ensureLedgerId = (root: string): string => {
    const project = projectOf(root)
    const known = lookUp(project)
    if (known !== undefined) return known
    const db = openCore()
    try {
        return inTransaction(db, () => {
            const found = registered(db, project)
            if (found !== undefined) return found
            const id = mintLedgerId(project)
            // Two repositories may share a folder name; the second is listed under its id instead.
            const taken = db.prepare("SELECT 1 FROM ledgers WHERE name = ?").get(nameOf(project)) !== undefined
            db.prepare("INSERT INTO ledgers (ledger_id, name, repo_common_dir, repo_root, registered_at) VALUES (?, ?, ?, ?, ?)").run(id, taken ? id : nameOf(project), project.key, project.root, now())
            return id
        })
    } finally {
        db.close()
    }
}

/** A project's state folder under the state base: its ledger and local cache. Created on first use. */
export const projectDir = (root: string): string => {
    const dir = dirname(ledgerFile(ensureLedgerId(root)))
    mkdirSync(dir, { recursive: true })
    return dir
}

/** The project's ledger file when the host registry knows it and it exists, else undefined; creates nothing. */
export const ledgerPath = (root: string): string | undefined => {
    const id = findLedgerId(root)
    const file = id === undefined ? undefined : ledgerFile(id)
    return file !== undefined && existsSync(file) ? file : undefined
}

/** Opens (and creates) the project's ledger, `<state base>/projects/<ledger_id>/` `PROJECT_FILE`, shared by every linked worktree of the repository; with WAL and a busy timeout for concurrent commands. */
export const openLedger = (root: string): DatabaseSync => openWith(join(projectDir(root), PROJECT_FILE), PROJECT_SCHEMA)

/** Opens the project's ledger only when it exists, for reads that must leave no ledger behind. */
export const openExistingLedger = (root: string): DatabaseSync | undefined => {
    const file = ledgerPath(root)
    return file === undefined ? undefined : openWith(file, PROJECT_SCHEMA)
}

/** The current time as the ledger stores it. */
export const now = (): string => new Date().toISOString()

/**
 * Runs `work` atomically. Outside a transaction it takes the write lock up front (BEGIN IMMEDIATE), so a read
 * followed by a write cannot lose a race to another process; inside one it nests as a savepoint.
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
