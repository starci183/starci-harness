// Session locking, liveness checks, rotated storageState persistence, grantKey carry-over, and guest bypass.
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import type { PlaywrightCookie, PlaywrightStorageState } from "./playwright-types.ts"

export const DEFAULT_REFRESH_COOKIE = "refresh_token"
const LOCK_STALE_MS = 30 * 60 * 1000
const LOCK_WAIT_MS = 30 * 60 * 1000
const LOCK_POLL_MS = 15 * 1000

export interface ActiveSession {
    readonly guest: boolean
    readonly file: string | null
    state: PlaywrightStorageState
    grant: string | undefined
    readonly unlock: () => void
}

export interface TakeSessionOptions {
    readonly refreshCookie?: string
    readonly waitMs?: number
    readonly pollMs?: number
    readonly log?: (line: string) => void
}

/** Resolves the main checkout of a git repository (a worktree shares the main checkout's `gallery/.session/`). */
export function mainCheckout(repoRoot: string): string {
    const run = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
        cwd: repoRoot,
        encoding: "utf8",
    })
    const common = typeof run.stdout === "string" ? run.stdout.trim() : ""
    return common === "" ? repoRoot : resolve(common, "..")
}

const matchesMemberSeat =
    (member: string) =>
    (fileName: string): boolean =>
        fileName === `${member}.json` ||
        (!/-\d+$/u.test(member) && fileName.startsWith(`${member}-`) && /^\d+\.json$/u.test(fileName.slice(member.length + 1)))

/** Finds all candidate session files for `member` in `repoRoot/gallery/.session/` or the main checkout's `gallery/.session/`. */
export function findSessionFiles(repoRoot: string, member: string): readonly string[] {
    const roots = [repoRoot]
    const main = mainCheckout(repoRoot)
    if (main !== repoRoot) roots.push(main)
    for (const root of roots) {
        const dir = join(root, "gallery", ".session")
        if (!existsSync(dir)) continue
        const files = readdirSync(dir).filter(matchesMemberSeat(member))
        if (files.length > 0) {
            return files.sort((a, b) => a.length - b.length || a.localeCompare(b)).map((name) => join(dir, name))
        }
    }
    throw new Error(
        `no session of ${member}: run your dev stack's gallery-session seed step to write gallery/.session/${member}.json (or set "guest": true in gallery/shoot.json for unauthenticated apps)`,
    )
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const parseCookie = (value: unknown): PlaywrightCookie | null => {
    if (!isRecord(value)) return null
    if (typeof value.name !== "string" || typeof value.value !== "string") return null
    const sameSite = value.sameSite === "Strict" || value.sameSite === "Lax" || value.sameSite === "None" ? value.sameSite : undefined
    return {
        name: value.name,
        value: value.value,
        ...(typeof value.domain === "string" ? { domain: value.domain } : {}),
        ...(typeof value.path === "string" ? { path: value.path } : {}),
        ...(typeof value.expires === "number" ? { expires: value.expires } : {}),
        ...(typeof value.httpOnly === "boolean" ? { httpOnly: value.httpOnly } : {}),
        ...(typeof value.secure === "boolean" ? { secure: value.secure } : {}),
        ...(sameSite !== undefined ? { sameSite } : {}),
    }
}

const parseStorageState = (filePath: string): PlaywrightStorageState | null => {
    try {
        const raw: unknown = JSON.parse(readFileSync(filePath, "utf8"))
        if (!isRecord(raw) || !Array.isArray(raw.cookies)) return null
        const cookies = raw.cookies.map(parseCookie).filter((item): item is PlaywrightCookie => item !== null)
        const origins = Array.isArray(raw.origins)
            ? raw.origins
                  .filter(isRecord)
                  .filter((item): item is Record<string, unknown> & { readonly origin: string } => typeof item.origin === "string")
                  .map((item) => ({
                      origin: item.origin,
                      localStorage: Array.isArray(item.localStorage)
                          ? item.localStorage
                                .filter(isRecord)
                                .filter((pair): pair is { readonly name: string; readonly value: string } => typeof pair.name === "string" && typeof pair.value === "string")
                                .map((pair) => ({ name: pair.name, value: pair.value }))
                          : [],
                  }))
            : undefined
        return origins !== undefined ? { cookies, origins } : { cookies }
    } catch {
        return null
    }
}

/** Checks whether a `.lock` file is held by a live process and not yet stale. */
export function isLockHeld(lockPath: string): boolean {
    if (!existsSync(lockPath)) return false
    if (Date.now() - statSync(lockPath).mtimeMs >= LOCK_STALE_MS) return false
    const pid = Number(readFileSync(lockPath, "utf8").trim())
    if (!Number.isInteger(pid) || pid <= 0) return true
    try {
        process.kill(pid, 0)
        return true
    } catch (error) {
        return isRecord(error) && error.code === "EPERM"
    }
}

/** Acquires an exclusive `.lock` beside `sessionFile`, returning an unlock callback or `null` if held by another process. */
export function tryLockSession(sessionFile: string): (() => void) | null {
    const lockPath = `${sessionFile}.lock`
    if (isLockHeld(lockPath)) return null
    rmSync(lockPath, { force: true })
    try {
        writeFileSync(lockPath, String(process.pid), { flag: "wx" })
    } catch {
        return null
    }
    return () => {
        if (existsSync(lockPath) && readFileSync(lockPath, "utf8").trim() === String(process.pid)) {
            rmSync(lockPath, { force: true })
        }
    }
}

/** Returns true when `state` contains a non-empty `refreshCookie`. */
export function isLiveSessionState(state: PlaywrightStorageState | null, refreshCookie: string = DEFAULT_REFRESH_COOKIE): state is PlaywrightStorageState {
    if (state === null) return false
    if (refreshCookie === "") return true
    return state.cookies.some((cookie) => cookie.name === refreshCookie && cookie.value !== "")
}

/** Creates an unauthenticated guest session that requires no session file on disk. */
export function createGuestSession(): ActiveSession {
    return {
        guest: true,
        file: null,
        state: { cookies: [] },
        grant: undefined,
        unlock: () => undefined,
    }
}

/**
 * Claims the first free, live session file for `member`, polling until one frees or `waitMs` elapses.
 */
export async function takeSession(repoRoot: string, member: string, options: TakeSessionOptions = {}): Promise<ActiveSession> {
    const refreshCookie = options.refreshCookie ?? DEFAULT_REFRESH_COOKIE
    const waitMs = options.waitMs ?? LOCK_WAIT_MS
    const pollMs = options.pollMs ?? LOCK_POLL_MS
    const log = options.log ?? ((line: string) => {
        process.stderr.write(`${line}\n`)
    })
    const started = Date.now()
    for (let told = false; ; told = true) {
        const files = findSessionFiles(repoRoot, member)
        let ended = 0
        for (const file of files) {
            const unlock = tryLockSession(file)
            if (unlock === null) continue
            const state = parseStorageState(file)
            if (!isLiveSessionState(state, refreshCookie)) {
                ended += 1
                unlock()
                continue
            }
            log(`session ${basename(file, ".json")} (${String(files.length)} of ${member})`)
            return { guest: false, file, state, grant: undefined, unlock }
        }
        if (ended === files.length) {
            throw new Error(
                `every session of ${member} (${String(files.length)}) has ended (no ${refreshCookie} cookie): re-run your gallery-session seed step`,
            )
        }
        if (Date.now() - started > waitMs) {
            throw new Error(`another shooter run holds every session of ${member} (${String(files.length)}); try again later`)
        }
        if (!told) {
            log(`another shooter run holds every session of ${member} (${String(files.length)}): waiting for one to free`)
        }
        await new Promise<void>((done) => {
            setTimeout(done, pollMs)
        })
    }
}

/** Writes rotated `storageState` back to disk when the session is non-guest and still holds a live refresh cookie. */
export function keepSession(session: ActiveSession, refreshCookie: string = DEFAULT_REFRESH_COOKIE): void {
    if (session.guest || session.file === null) return
    if (isLiveSessionState(session.state, refreshCookie)) {
        writeFileSync(session.file, JSON.stringify(session.state), "utf8")
    }
}
